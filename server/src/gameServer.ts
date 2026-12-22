import { App, SSLApp, type WebSocket } from "uWebSockets.js";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Cron } from "croner";
import { randomUUID } from "crypto";
import z from "zod";
import { version } from "../../package.json";
import { normalizeAmongUsImpostorCount } from "../../shared/defs/miniGame";
import { normalizeMapSettings } from "../../shared/defs/privateLobbyMap";
import { normalizeStartingGuns } from "../../shared/defs/startingGuns";
import { GameConfig } from "../../shared/gameConfig";
import * as net from "../../shared/net/net";
import { decodePing, encodePing, NetPingKind } from "../../shared/net/netcode";
import { isBattleRoyaleMapName } from "./battleroyale/helpers";
import { Config } from "./config";
import { GameProcessManager } from "./game/gameProcessManager";
import { serializeDisconnect, updateRtt, WsConnection } from "./net/connection";
import { type JoinCheck, WebTransportGameServer } from "./net/webTransportServer";
import { GIT_VERSION } from "./utils/gitRevision";
import { ServerLogger } from "./utils/logger";
import {
    apiPrivateRouter,
    cors,
    forbidden,
    getIp,
    HTTPRateLimit,
    logErrorToWebhook,
    readPostedJSON,
    returnJson,
    WebSocketRateLimit,
} from "./utils/serverHelpers";
import {
    type FindGamePrivateBody,
    type FindGamePrivateRes,
    type GameSocketData,
    type SaveGameBody,
    zFindGamePrivateBody,
} from "./utils/types";

process.on("unhandledRejection", (err) => {
    console.error("Unhandled rejection:", err);
    void logErrorToWebhook("server", "Game server unhandled rejection:", err);
});

process.on("uncaughtException", async (err) => {
    console.error(err);

    await logErrorToWebhook("server", "Game server error:", err);

    process.exit(1);
});

class GameServer {
    readonly logger = new ServerLogger("GameServer");

    readonly region = Config.regions[Config.gameServer.thisRegion];
    readonly regionId = Config.gameServer.thisRegion;

    readonly manager = new GameProcessManager();

    async findGame(body: FindGamePrivateBody): Promise<FindGamePrivateRes> {
        const parsed = zFindGamePrivateBody.safeParse(body);
        if (!parsed.success || !parsed.data) {
            this.logger.warn("/api/find_game: Invalid body");
            return {
                error: "failed_to_parse_body",
            };
        }
        const data = parsed.data;

        if (data.version !== GameConfig.protocolVersion) {
            return {
                error: "invalid_protocol",
            };
        }

        if (data.region !== this.regionId) {
            return {
                error: "invalid_region",
            };
        }

        if (!Config.battleRoyaleMode && isBattleRoyaleMapName(data.mapName)) {
            return {
                error: "mode_disabled",
            };
        }

        const findGameRes = await this.manager.findGame({
            region: data.region,
            version: data.version,
            autoFill: data.autoFill,
            mapName: data.mapName,
            teamMode: data.teamMode,
            arenaPrivate: !!data.arenaPrivate,
            miniGame: data.miniGame,
            amongUsImpostorCount: normalizeAmongUsImpostorCount(
                data.amongUsImpostorCount,
            ),
            disableAirstrikes: !!data.disableAirstrikes,
            movingZone: !!data.movingZone,
            zoneMode: data.zoneMode || "classic",
            disablePerks: !!data.disablePerks,
            disableLooting: !!data.disableLooting,
            noLoot: !!data.noLoot,
            showEnemiesOnMap: data.showEnemiesOnMap !== false,
            deathmatchFirstTo: data.deathmatchFirstTo,
            startingGuns: normalizeStartingGuns(data.startingGuns),
            mapSettings: normalizeMapSettings(data.mapSettings),
            playerData: data.playerData,
            groupHash: data.groupHash,
            targetGameId: data.targetGameId,
        });

        const wtInfo = this.webTransport?.info;
        const advertiseWt =
            !!wtInfo && Math.random() * 100 < Config.netcode.webTransport.rolloutPercent;

        return {
            gameId: findGameRes.gameId,
            useHttps: this.region.https,
            hosts: [this.region.address],
            addrs: [this.region.address],
            forcedSpectator: findGameRes.forcedSpectator,
            webTransport: advertiseWt ? wtInfo : undefined,
        };
    }

    webTransport: WebTransportGameServer | undefined;

    /** shared by the WebSocket upgrade and the WebTransport session request */
    async checkJoin(ip: string, query: string): Promise<JoinCheck> {
        if (Config.gameOffline) {
            return { ok: false, status: 503 };
        }

        if (gameHTTPRateLimit.isRateLimited(ip) || gameWsRateLimit.isIpRateLimited(ip)) {
            return { ok: false, status: 429 };
        }

        const searchParams = new URLSearchParams(query);
        const gameId = searchParams.get("gameId");

        if (!gameId) {
            this.logger.warn("game_id_missing");
            return { ok: false, status: 403 };
        }
        const gameData = this.manager.getById(gameId);

        if (!gameData) {
            this.logger.warn("invalid_game_id");
            return { ok: false, status: 403 };
        }

        const canJoinClosedBattleRoyalePrivateGame =
            gameData.arenaPrivate && isBattleRoyaleMapName(gameData.mapName);
        if (!gameData.canJoin && !canJoinClosedBattleRoyalePrivateGame) {
            this.logger.warn("game_started");
            return { ok: false, status: 403 };
        }

        let disconnectReason = "";

        const ipData = await this.checkIp(ip);

        if (ipData?.banned) {
            disconnectReason = "ip_banned";
        } else if (ipData?.behindProxy) {
            disconnectReason = "behind_proxy";
        }

        return { ok: true, gameId, ip, disconnectReason };
    }

    async kickPlayerByIP(encodedIp: string) {
        await this.manager.kickPlayerByIP(encodedIp);
    }

    setBattleRoyaleMode(enabled: boolean) {
        Config.battleRoyaleMode = enabled;
        this.logger.info(`Battle Royale mode is now ${enabled ? "enabled" : "disabled"}`);
    }

    async sendData() {
        try {
            await apiPrivateRouter.update_region.$post({
                json: {
                    data: {
                        playerCount: this.manager.getPlayerCount(),
                    },
                    regionId: Config.gameServer.thisRegion,
                },
            });
        } catch (err) {
            this.logger.error(`Failed to update region: `, err);
        }
    }

    async checkIp(ip: string) {
        try {
            const apiRes = await apiPrivateRouter.check_ip.$post({
                json: {
                    ip,
                },
            });

            if (apiRes.ok) {
                const body = await apiRes.json();
                return body;
            }
        } catch (err) {
            this.logger.error(`Failed request API fetch_ip: `, err);
        }

        return undefined;
    }

    async tryToSaveLostGames() {
        const games: SaveGameBody["matchData"] = [];

        const dir = path.resolve("lost_game_data");

        if (!existsSync(dir)) return;

        const files = await fs.readdir(dir);

        for (const fileName of files) {
            const filePath = path.resolve(dir, fileName);
            const data = JSON.parse(await fs.readFile(filePath, "utf8"));
            games.push(...data);
        }

        if (games.length < 2) return;

        this.logger.info(`${games.length} lost games found, trying to save...`);

        let res: Response | undefined = undefined;
        try {
            res = await apiPrivateRouter.save_game.$post({
                json: {
                    matchData: games,
                },
            });
        } catch (err) {
            this.logger.error(`Failed to fetch API save game:`, err);
        }

        if (res?.ok) {
            this.logger.info(`successfully saved lost games!`);
            // if we successfully saved the games we can remove them
            for (const fileName of files) {
                const filePath = path.resolve(dir, fileName);
                await fs.rm(filePath);
            }
        }
    }
}

const server = new GameServer();

if (process.env.NODE_ENV !== "production") {
    server.manager.newGame(Config.modes[0]);
}

const app = Config.gameServer.ssl
    ? SSLApp({
          key_file_name: Config.gameServer.ssl.keyFile,
          cert_file_name: Config.gameServer.ssl.certFile,
      })
    : App();

app.get("/health", (res) => {
    res.writeStatus("200 OK");
    res.write("OK");
    res.end();
});

app.options("/api/disconnect_player", (res) => {
    cors(res);
    res.end();
});

app.options("/api/set_battle_royale_mode", (res) => {
    cors(res);
    res.end();
});

app.post("/api/set_battle_royale_mode", (res, req) => {
    res.onAborted(() => {
        res.aborted = true;
    });

    if (req.getHeader("survev-api-key") !== Config.secrets.SURVEV_API_KEY) {
        forbidden(res);
        return;
    }

    readPostedJSON(
        res,
        (body: unknown) => {
            try {
                if (res.aborted) return;
                const parsed = z
                    .object({
                        enabled: z.boolean(),
                    })
                    .safeParse(body);
                if (!parsed.success || !parsed.data) {
                    returnJson(res, { error: "failed_to_parse_body" });
                    return;
                }
                server.setBattleRoyaleMode(parsed.data.enabled);
                returnJson(res, { success: true });
            } catch (error) {
                server.logger.warn("API set_battle_royale_mode error: ", error);
            }
        },
        () => {
            server.logger.warn("/api/set_battle_royale_mode: Error retrieving body");
        },
    );
});

app.post("/api/kick_player_by_ip", (res, req) => {
    res.onAborted(() => {
        res.aborted = true;
    });

    if (req.getHeader("survev-api-key") !== Config.secrets.SURVEV_API_KEY) {
        forbidden(res);
        return;
    }

    readPostedJSON(
        res,
        (body: FindGamePrivateBody) => {
            try {
                if (res.aborted) return;
                const disconnectPlayer = z.object({
                    encodedIp: z.string(),
                });
                const parsed = disconnectPlayer.safeParse(body);
                if (!parsed.success || !parsed.data) {
                    returnJson(res, { error: "failed_to_parse_body" });
                    return;
                }
                server.kickPlayerByIP(parsed.data.encodedIp);
                returnJson(res, { success: true });
            } catch (error) {
                server.logger.warn("API find_game error: ", error);
            }
        },
        () => {
            server.logger.warn("/api/kick_player_by_ip: Error retrieving body");
        },
    );
});

app.options("/api/find_game", (res) => {
    cors(res);
    res.end();
});

app.post("/api/find_game", (res, req) => {
    res.onAborted(() => {
        res.aborted = true;
    });

    if (req.getHeader("survev-api-key") !== Config.secrets.SURVEV_API_KEY) {
        forbidden(res);
        return;
    }

    readPostedJSON(
        res,
        async (body: FindGamePrivateBody) => {
            try {
                if (res.aborted) return;

                const parsed = zFindGamePrivateBody.safeParse(body);
                if (!parsed.success || !parsed.data) {
                    returnJson(res, { error: "failed_to_parse_body" });
                    return;
                }

                returnJson(res, await server.findGame(parsed.data));
            } catch (error) {
                server.logger.warn("API find_game error: ", error);
                returnJson(res, { error: "find_game_failed" });
            }
        },
        () => {
            // readPostedJSON may invoke this via onAborted or after a forced close;
            // do not touch HttpResponse here to avoid uWS invalid-access crashes.
            server.logger.warn("/api/find_game: Error retrieving body");
        },
    );
});

const gameHTTPRateLimit = new HTTPRateLimit(5, 1000);
const gameWsRateLimit = new WebSocketRateLimit(500, 1000, 5);

app.ws<GameSocketData>("/play", {
    idleTimeout: 30,
    maxPayloadLength: 1024,
    // uWS drops messages over this; congestion handling pauses updates well before
    maxBackpressure: Config.netcode.congestion.enabled ? 1024 * 1024 : 64 * 1024,

    async upgrade(res, req, context): Promise<void> {
        res.onAborted((): void => {
            res.aborted = true;
        });
        const wskey = req.getHeader("sec-websocket-key");
        const wsProtocol = req.getHeader("sec-websocket-protocol");
        const wsExtensions = req.getHeader("sec-websocket-extensions");

        const ip = getIp(res, req, Config.gameServer.proxyIPHeader);

        if (!ip) {
            server.logger.warn(`Invalid IP Found`);
            res.end();
            return;
        }

        const check = await server.checkJoin(ip, req.getQuery() ?? "");

        if (!check.ok) {
            if (res.aborted) return;
            if (check.status === 403) {
                forbidden(res);
                return;
            }
            const statusText =
                check.status === 429
                    ? "429 Too Many Requests"
                    : "503 Service Unavailable";
            res.cork(() => {
                res.writeStatus(statusText);
                res.write(statusText);
                res.end();
            });
            return;
        }

        const { gameId, disconnectReason } = check;
        const socketId = randomUUID();

        if (res.aborted) return;
        res.cork(() => {
            if (res.aborted) return;
            res.upgrade(
                {
                    gameId,
                    id: socketId,
                    closed: false,
                    rateLimit: {},
                    ip,
                    disconnectReason,
                },
                wskey,
                wsProtocol,
                wsExtensions,
                context,
            );
        });
    },

    open(socket: WebSocket<GameSocketData>) {
        const data = socket.getUserData();
        gameWsRateLimit.ipConnected(data.ip);

        if (data.disconnectReason) {
            socket.send(serializeDisconnect(data.disconnectReason), true, false);
            socket.end();
            return;
        }

        server.manager.onOpen(
            new WsConnection(socket, Config.netcode.congestion.enabled),
        );
    },

    message(socket: WebSocket<GameSocketData>, message) {
        if (socket.getUserData().closed) return;
        if (gameWsRateLimit.isRateLimited(socket.getUserData().rateLimit)) {
            server.logger.warn("Game websocket rate limited, closing socket.");
            socket.end();
            socket.getUserData().closed = true;
            return;
        }
        if (
            message.byteLength === 6 &&
            new Uint8Array(message)[0] === net.MsgType.NetPing
        ) {
            handleWsPing(socket, new Uint8Array(message));
            return;
        }
        server.manager.onMsg(socket.getUserData().id, message);
    },

    drain(socket: WebSocket<GameSocketData>) {
        server.manager.onDrain(socket.getUserData().id);
    },

    close(socket: WebSocket<GameSocketData>) {
        const data = socket.getUserData();
        data.closed = true;
        server.manager.onClose(data.id);
        gameWsRateLimit.ipDisconnected(data.ip);
    },
});

function handleWsPing(socket: WebSocket<GameSocketData>, data: Uint8Array) {
    const ping = decodePing(data);
    if (!ping) return;
    if (ping.kind === NetPingKind.ClientRequest) {
        const conn = server.manager.sockets.get(socket.getUserData().id);
        if (conn) conn.pingCapable = true;
        socket.send(
            encodePing(net.MsgType.NetPing, NetPingKind.ServerEcho, ping.stamp),
            true,
            false,
        );
    } else if (ping.kind === NetPingKind.ClientEcho) {
        const conn = server.manager.sockets.get(socket.getUserData().id);
        if (conn && ping.stamp === conn.pingStamp) {
            updateRtt(conn, performance.now() - conn.pingSentAt);
        }
    }
}

if (Config.netcode.webTransport.enabled) {
    const wt = new WebTransportGameServer(
        Config.netcode.webTransport,
        Config.netcode.inputDatagrams,
        Config.gameServer.ssl,
        {
            checkJoin: (ip, query) => server.checkJoin(ip, query),
            isMsgRateLimited: (conn) => !!gameWsRateLimit.isRateLimited(conn.rateLimit),
            onOpen: (conn) => {
                gameWsRateLimit.ipConnected(conn.ip);
                if (conn.disconnectReason) {
                    conn.end(conn.disconnectReason);
                    return;
                }
                server.manager.onOpen(conn);
            },
            onMsg: (conn, data) => {
                if (
                    data.byteLength === 6 &&
                    new Uint8Array(data)[0] === net.MsgType.NetPing
                ) {
                    return;
                }
                server.manager.onMsg(conn.id, data);
            },
            onDatagram: (conn, data) => server.manager.onDatagram(conn.id, data),
            onDrain: (conn) => server.manager.onDrain(conn.id),
            onClose: (conn) => {
                server.manager.onClose(conn.id);
                gameWsRateLimit.ipDisconnected(conn.ip);
            },
        },
        new ServerLogger("WebTransport"),
    );
    wt.start()
        .then((started) => {
            if (started) server.webTransport = wt;
        })
        .catch((err) => {
            server.logger.error(
                "Failed to start WebTransport, staying WebSocket only",
                err,
            );
        });
}

const pingHTTPRateLimit = new HTTPRateLimit(1, 3000);
const pingWsRateLimit = new WebSocketRateLimit(50, 1000, 10);

interface pingSocketData {
    rateLimit: Record<symbol, number>;
    ip: string;
}

// ping test
app.ws<pingSocketData>("/ptc", {
    idleTimeout: 10,
    maxPayloadLength: 2,

    upgrade(res, req, context) {
        res.onAborted((): void => {});

        const ip = getIp(res, req, Config.gameServer.proxyIPHeader);

        if (!ip) {
            server.logger.warn(`Invalid IP Found`);
            res.end();
            return;
        }

        if (pingHTTPRateLimit.isRateLimited(ip) || pingWsRateLimit.isIpRateLimited(ip)) {
            res.writeStatus("429 Too Many Requests");
            res.write("429 Too Many Requests");
            res.end();
            return;
        }
        pingWsRateLimit.ipConnected(ip);

        res.upgrade(
            {
                rateLimit: {},
                ip,
            },
            req.getHeader("sec-websocket-key"),
            req.getHeader("sec-websocket-protocol"),
            req.getHeader("sec-websocket-extensions"),
            context,
        );
    },

    message(socket: WebSocket<pingSocketData>, message) {
        if (pingWsRateLimit.isRateLimited(socket.getUserData().rateLimit)) {
            server.logger.warn("Ping websocket rate limited, closing socket.");
            socket.close();
            return;
        }
        socket.send(message, true, false);
    },

    close(ws) {
        pingWsRateLimit.ipDisconnected(ws.getUserData().ip);
    },
});

server.sendData();
setInterval(() => {
    server.sendData();
}, 20 * 1000);

app.listen(Config.gameServer.host, Config.gameServer.port, () => {
    server.logger.info(`Survev Game Server v${version} - GIT ${GIT_VERSION}`);
    server.logger.info(
        `Listening on ${Config.gameServer.host}:${Config.gameServer.port}`,
    );
    server.logger.info("Press Ctrl+C to exit.");
});

// try to save lost games every hour
new Cron("0 * * * *", async () => {
    try {
        await server.tryToSaveLostGames();
    } catch (err) {
        server.logger.error("Failed to save lost games", err);
    }
});
