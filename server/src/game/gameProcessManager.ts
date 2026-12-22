import { type ChildProcess, fork } from "child_process";
import { randomUUID } from "crypto";
import { normalizeDeathmatchFirstTo } from "../../../shared/deathmatch/rounds";
import { type MapDef, MapDefs } from "../../../shared/defs/mapDefs";
import {
    type AmongUsImpostorCount,
    DefaultAmongUsImpostorCount,
    DefaultPrivateLobbyMiniGame,
    normalizeAmongUsImpostorCount,
} from "../../../shared/defs/miniGame";
import {
    defaultMapSettings,
    mapSettingsKey,
    normalizeMapSettings,
    type PrivateLobbyMapSettings,
} from "../../../shared/defs/privateLobbyMap";
import {
    emptyStartingGuns,
    normalizeStartingGuns,
    type PrivateLobbyStartingGuns,
    startingGunsKey,
} from "../../../shared/defs/startingGuns";
import type { TeamMode } from "../../../shared/gameConfig";
import * as net from "../../../shared/net/net";
import {
    DatagramType,
    encodePing,
    NetPingKind,
    type NetTransportKind,
} from "../../../shared/net/netcode";
import { util } from "../../../shared/utils/util";
import { Config } from "../config";
import type { GameConnection } from "../net/connection";
import { ServerLogger } from "../utils/logger";
import {
    type FindGamePrivateBody,
    type GameData,
    type ProcessMsg,
    ProcessMsgType,
    type ServerGameConfig,
} from "../utils/types";
import type { GameManager } from "./gameManager";

let path: string;
if (process.env.NODE_ENV === "production") {
    path = "dist/gameProcess.js";
} else {
    path = "src/game/gameProcess.ts";
}

const GameCreateTimeoutMs = 30000;

const ServerPingIntervalMs = 1000;

class GameProcess implements GameData {
    process: ChildProcess;

    canJoin = true;
    creating = false;
    teamMode: TeamMode = 1;
    mapName = "";
    arenaPrivate = false;
    miniGame: ServerGameConfig["miniGame"] = DefaultPrivateLobbyMiniGame;
    amongUsImpostorCount: AmongUsImpostorCount = DefaultAmongUsImpostorCount;
    disableAirstrikes = false;
    movingZone = false;
    zoneMode: "classic" | "rapid" | "blitz" = "classic";
    disablePerks = false;
    disableLooting = false;
    noLoot = false;
    showEnemiesOnMap = true;
    deathmatchFirstTo = 1;
    startingGuns: PrivateLobbyStartingGuns = emptyStartingGuns();
    mapSettings: PrivateLobbyMapSettings = defaultMapSettings();
    id = "";
    aliveCount = 0;
    startedTime = 0;
    stopped = true;
    created = false;

    manager: GameProcessManager;

    onCreatedCbs: Array<(_proc: typeof this) => void> = [];
    onCreateFailedCbs: Array<(err: Error) => void> = [];

    lastMsgTime = Date.now();

    stoppedTime = Date.now();

    createdTime = Date.now();

    createStartedTime = Date.now();

    avaliableSlots = 0;
    groupHash?: string;

    constructor(manager: GameProcessManager, id: string, config: ServerGameConfig) {
        this.manager = manager;
        this.process = fork(path, [], {
            serialization: "advanced",
        });

        this.process.on("message", (msg: ProcessMsg) => {
            if (msg.type) {
                this.lastMsgTime = Date.now();
            }

            switch (msg.type) {
                case ProcessMsgType.Created:
                    this.created = true;
                    this.stopped = false;
                    this.creating = false;
                    this.onCreateFailedCbs.length = 0;
                    for (const cb of this.onCreatedCbs.splice(0)) {
                        cb(this);
                    }
                    break;
                case ProcessMsgType.UpdateData:
                    this.canJoin = msg.canJoin;
                    this.teamMode = msg.teamMode;
                    this.mapName = msg.mapName;
                    this.arenaPrivate = !!msg.arenaPrivate;
                    this.miniGame = msg.miniGame ?? DefaultPrivateLobbyMiniGame;
                    this.amongUsImpostorCount = normalizeAmongUsImpostorCount(
                        msg.amongUsImpostorCount,
                    );
                    this.disableAirstrikes = !!msg.disableAirstrikes;
                    this.movingZone = !!msg.movingZone;
                    this.zoneMode = msg.zoneMode || "classic";
                    this.disablePerks = !!msg.disablePerks;
                    this.disableLooting = !!msg.disableLooting;
                    this.noLoot = !!msg.noLoot;
                    this.showEnemiesOnMap = msg.showEnemiesOnMap !== false;
                    this.deathmatchFirstTo = normalizeDeathmatchFirstTo(
                        msg.deathmatchFirstTo,
                    );
                    this.startingGuns = normalizeStartingGuns(msg.startingGuns);
                    this.mapSettings = normalizeMapSettings(msg.mapSettings);
                    if (this.id !== msg.id) {
                        this.manager.processById.delete(this.id);
                        this.id = msg.id;
                        this.manager.processById.set(this.id, this);
                    }
                    this.aliveCount = msg.aliveCount;
                    this.startedTime = msg.startedTime;
                    this.stopped = msg.stopped;
                    if (this.stopped) {
                        this.stoppedTime = Date.now();
                        this.created = false;
                    }
                    break;
                case ProcessMsgType.ServerSocketMsg:
                    for (let i = 0; i < msg.msgs.length; i++) {
                        const socketMsg = msg.msgs[i];
                        const conn = this.manager.sockets.get(socketMsg.socketId);

                        if (!conn || conn.closed) continue;
                        conn.send(socketMsg.data);
                        this.manager.checkCongestion(conn);
                    }
                    if (msg.datagrams) {
                        for (let i = 0; i < msg.datagrams.length; i++) {
                            const dgram = msg.datagrams[i];
                            const conn = this.manager.sockets.get(dgram.socketId);
                            if (!conn || conn.closed) continue;
                            conn.sendDatagram(dgram.data);
                        }
                    }
                    break;
                case ProcessMsgType.SocketClose:
                    const conn = this.manager.sockets.get(msg.socketId);
                    if (conn && !conn.closed) {
                        conn.end(msg.reason);
                    }
                    break;
            }
        });

        this.create(id, config);
    }

    send(msg: ProcessMsg) {
        if (this.process.killed || !this.process.channel) return;
        this.process.send(msg);
    }

    create(id: string, config: ServerGameConfig) {
        this.send({
            type: ProcessMsgType.Create,
            id,
            config,
        });
        this.id = id;
        this.teamMode = config.teamMode;
        this.mapName = config.mapName;
        this.arenaPrivate = !!config.arenaPrivate;
        this.miniGame = config.miniGame ?? DefaultPrivateLobbyMiniGame;
        this.amongUsImpostorCount = normalizeAmongUsImpostorCount(
            config.amongUsImpostorCount,
        );
        this.disableAirstrikes = !!config.disableAirstrikes;
        this.movingZone = !!config.movingZone;
        this.zoneMode = config.zoneMode || "classic";
        this.disablePerks = !!config.disablePerks;
        this.disableLooting = !!config.disableLooting;
        this.noLoot = !!config.noLoot;
        this.showEnemiesOnMap = config.showEnemiesOnMap !== false;
        this.deathmatchFirstTo = normalizeDeathmatchFirstTo(config.deathmatchFirstTo);
        this.startingGuns = normalizeStartingGuns(config.startingGuns);
        this.mapSettings = normalizeMapSettings(config.mapSettings);
        this.stopped = false;
        this.creating = true;
        this.createStartedTime = Date.now();
        this.groupHash = config.groupHash;

        const mapDef = MapDefs[this.mapName as keyof typeof MapDefs] as MapDef;
        this.avaliableSlots = mapDef.gameMode.maxPlayers;
    }

    addJoinTokens(
        tokens: FindGamePrivateBody["playerData"],
        autoFill: boolean,
        groupHash?: string,
    ) {
        if (groupHash && !this.groupHash) {
            this.groupHash = groupHash;
        }
        this.send({
            type: ProcessMsgType.AddJoinToken,
            autoFill,
            tokens,
        });
        const playerTokenCount = tokens.filter((token) => !token.spectator).length;
        this.avaliableSlots = Math.max(0, this.avaliableSlots - playerTokenCount);
    }

    handleSocketOpen(
        socketId: string,
        ip: string,
        transport: NetTransportKind,
        datagrams: boolean,
    ) {
        this.send({
            type: ProcessMsgType.SocketOpen,
            socketId,
            ip,
            transport,
            datagrams,
        });
    }

    private pendingDatagrams: Array<{ socketId: string; data: Uint8Array }> = [];

    /** datagrams are sent to the game process in one IPC message per event loop turn */
    handleDatagram(data: Uint8Array, socketId: string) {
        if (!this.pendingDatagrams.length) {
            setImmediate(() => {
                const datagrams = this.pendingDatagrams;
                this.pendingDatagrams = [];
                this.send({
                    type: ProcessMsgType.ClientDatagram,
                    datagrams,
                });
            });
        }
        // the transport may reuse the buffer before the flush
        this.pendingDatagrams.push({ socketId, data: data.slice() });
    }

    handleCongestion(socketId: string, congested: boolean) {
        this.send({
            type: ProcessMsgType.SocketCongestion,
            socketId,
            congested,
        });
    }

    handleMsg(data: ArrayBuffer, socketId: string) {
        this.send({
            type: ProcessMsgType.ClientSocketMsg,
            socketId,
            data,
        });
    }

    handleSocketClose(socketId: string) {
        this.send({
            type: ProcessMsgType.SocketClose,
            socketId,
        });
    }

    failPendingCreate(reason: string) {
        this.onCreatedCbs.length = 0;
        const err = new Error(reason);
        for (const cb of this.onCreateFailedCbs.splice(0)) {
            cb(err);
        }
    }
}

export class GameProcessManager implements GameManager {
    readonly sockets = new Map<string, GameConnection>();

    readonly processById = new Map<string, GameProcess>();
    readonly processes: GameProcess[] = [];
    readonly terminatingProcesses = new Set<GameProcess>();

    readonly logger = new ServerLogger("Game Process Manager");

    constructor() {
        process.on("beforeExit", () => {
            for (const gameProc of [...this.processes]) {
                gameProc.process.kill();
            }
        });

        const minIdleProcs = 3;

        setInterval(() => {
            for (const gameProc of [...this.processes]) {
                gameProc.send({
                    type: ProcessMsgType.KeepAlive,
                });

                if (Date.now() - gameProc.lastMsgTime > 60000) {
                    this.logger.warn(
                        `Process ${gameProc.process.pid} - #${gameProc.id.substring(0, 4)} did not send a message in more than 60 seconds, killing`,
                    );
                    // sigquit can dump a core of the process
                    // useful for debugging infinite loops
                    this.killProcess(gameProc, "SIGQUIT");
                    continue;
                }

                if (
                    gameProc.creating &&
                    Date.now() - gameProc.createStartedTime > GameCreateTimeoutMs
                ) {
                    this.logger.warn(
                        `Process ${gameProc.process.pid} - #${gameProc.id.substring(0, 4)} did not finish creating a game in time, killing`,
                    );
                    this.killProcess(gameProc);
                }
            }

            const idleProcs = this.processes.filter((p) => {
                return (
                    p.stopped &&
                    !this.terminatingProcesses.has(p) &&
                    Date.now() - p.stoppedTime > 60000
                );
            });

            if (idleProcs.length > minIdleProcs) {
                idleProcs.sort((a, b) => a.createdTime - b.createdTime);

                const procsToKill = idleProcs.length - minIdleProcs;
                for (let i = 0; i < procsToKill; i++) {
                    const proc = idleProcs[i];
                    this.logger.info(
                        `Process ${proc.process.pid} - #${proc.id.substring(0, 4)} killed: too many idle processes`,
                    );
                    this.killProcess(proc);
                }
            }
        }, 5000);

        if (
            Config.netcode.lagCompensation.enabled ||
            Config.netcode.webTransport.enabled
        ) {
            let statsTick = 0;
            setInterval(() => {
                this.sendServerPings();
                if (++statsTick % 2 === 0) this.sendSocketStats();
            }, ServerPingIntervalMs);
        }

        process.once("SIGINT", () => {
            this.shutdown();
        });
        process.once("SIGTERM", () => {
            this.shutdown();
        });
    }

    private shuttingDown = false;

    private shutdown(): void {
        this.shuttingDown = true;
        const childProcesses = this.processes
            .map((gameProc) => gameProc.process)
            .filter((child) => child.exitCode === null && child.signalCode === null);

        this.logger.info(`Shutting down ${childProcesses.length} game process(es)`);
        this.commitProcessGenocide();

        if (childProcesses.length === 0) {
            process.exit(0);
        }

        let remaining = childProcesses.length;
        const onExit = () => {
            remaining--;
            if (remaining === 0) {
                process.exit(0);
            }
        };

        for (const child of childProcesses) {
            child.once("exit", onExit);
        }

        setTimeout(() => {
            process.exit(0);
        }, 6000);
    }

    kickPlayerByIP(encodedIp: string) {
        for (const gameProc of this.processes) {
            if (gameProc.aliveCount > 0 && !gameProc.stopped) {
                gameProc.send({
                    type: ProcessMsgType.KickPlayerByIP,
                    encodedIp,
                });
            }
        }
    }
    getPlayerCount(): number {
        return this.processes.reduce((a, b) => {
            return a + b.aliveCount;
        }, 0);
    }

    newGame(config: ServerGameConfig): GameProcess {
        let gameProc: GameProcess | undefined;

        for (let i = 0; i < this.processes.length; i++) {
            const p = this.processes[i];
            if (p.stopped) {
                gameProc = p;
                break;
            }
        }

        const id = randomUUID();
        if (!gameProc) {
            gameProc = new GameProcess(this, id, config);

            this.processes.push(gameProc);

            gameProc.process.on("exit", () => {
                this.killProcess(gameProc!);
            });
            gameProc.process.on("close", () => {
                this.killProcess(gameProc!);
            });
            gameProc.process.on("disconnect", () => {
                this.killProcess(gameProc!);
            });
            this.logger.info("Created new process with PID", gameProc.process.pid);
        } else {
            this.processById.delete(gameProc.id);
            gameProc.create(id, config);
        }

        this.processById.set(id, gameProc);

        return gameProc;
    }

    commitProcessGenocide() {
        for (const proc of [...this.processes]) {
            this.killProcess(proc);
        }
    }

    killProcess(gameProc: GameProcess, signal: NodeJS.Signals = "SIGTERM"): void {
        const reason = this.shuttingDown
            ? "index-server-updating"
            : "index-game-server-closed";
        if (this.terminatingProcesses.has(gameProc)) return;
        this.terminatingProcesses.add(gameProc);
        gameProc.failPendingCreate("game process terminated before game was created");

        for (const [, conn] of this.sockets) {
            if (conn.closed) continue;
            if (conn.gameId !== gameProc.id) continue;
            this.logger.warn(`Closing socket for ${gameProc.id}`);
            conn.end(reason);
        }

        // send SIGTERM, if still hasn't terminated after 5 seconds, send SIGKILL >:3
        gameProc.process.kill(signal);
        setTimeout(() => {
            if (
                gameProc.process.exitCode === null &&
                gameProc.process.signalCode === null
            ) {
                gameProc.process.kill("SIGKILL");
            }
        }, 5000);

        util.removeFrom(this.processes, gameProc);
        this.processById.delete(gameProc.id);
    }

    getById(id: string): GameData | undefined {
        return this.processById.get(id);
    }

    async findGame(
        body: FindGamePrivateBody,
    ): Promise<{ gameId: string; forcedSpectator?: boolean }> {
        const requestedGroupHash = body.groupHash;
        let targetGame = body.targetGameId
            ? this.processById.get(body.targetGameId)
            : undefined;
        if (
            targetGame &&
            !body.arenaPrivate &&
            (targetGame.arenaPrivate ||
                targetGame.mapName !== body.mapName ||
                targetGame.teamMode !== body.teamMode ||
                !targetGame.canJoin ||
                targetGame.avaliableSlots <= 0)
        ) {
            targetGame = undefined;
        }
        const spectatorOnly =
            !!body.arenaPrivate &&
            body.playerData.length > 0 &&
            body.playerData.every((player) => player.spectator);
        const battleRoyaleArenaLateJoin =
            !!body.arenaPrivate &&
            !!requestedGroupHash &&
            body.mapName.startsWith("br_") &&
            body.playerData.length > 0 &&
            !spectatorOnly;
        const matchingGames = this.processes.filter((proc) => {
            return (
                !proc.stopped &&
                proc.teamMode === body.teamMode &&
                proc.mapName === body.mapName &&
                !!proc.arenaPrivate === !!body.arenaPrivate &&
                (proc.miniGame ?? DefaultPrivateLobbyMiniGame) ===
                    (body.miniGame ?? DefaultPrivateLobbyMiniGame) &&
                proc.amongUsImpostorCount ===
                    normalizeAmongUsImpostorCount(body.amongUsImpostorCount) &&
                proc.disableAirstrikes === !!body.disableAirstrikes &&
                proc.movingZone === !!body.movingZone &&
                (proc.zoneMode || "classic") === (body.zoneMode || "classic") &&
                proc.disablePerks === !!body.disablePerks &&
                proc.disableLooting === !!body.disableLooting &&
                proc.noLoot === !!body.noLoot &&
                proc.showEnemiesOnMap === (body.showEnemiesOnMap !== false) &&
                proc.deathmatchFirstTo ===
                    normalizeDeathmatchFirstTo(body.deathmatchFirstTo) &&
                startingGunsKey(proc.startingGuns) ===
                    startingGunsKey(normalizeStartingGuns(body.startingGuns)) &&
                mapSettingsKey(proc.mapSettings) ===
                    mapSettingsKey(normalizeMapSettings(body.mapSettings)) &&
                (requestedGroupHash
                    ? proc.groupHash === requestedGroupHash
                    : !proc.groupHash)
            );
        });
        let forceSpectator = false;
        let playerData = body.playerData;
        let game =
            targetGame && !targetGame.stopped
                ? targetGame
                : matchingGames
                      .filter((proc) => {
                          return (
                              (proc.canJoin && proc.avaliableSlots > 0) ||
                              proc.creating ||
                              spectatorOnly
                          );
                      })
                      .sort((a, b) => {
                          return a.startedTime - b.startedTime;
                      })[0];

        if (
            game &&
            targetGame === game &&
            battleRoyaleArenaLateJoin &&
            (!game.canJoin || game.avaliableSlots <= 0)
        ) {
            forceSpectator = true;
            playerData = body.playerData.map((player) => ({
                ...player,
                spectator: true,
            }));
        }

        if (!game && battleRoyaleArenaLateJoin) {
            game = matchingGames
                .filter((proc) => !proc.creating)
                .sort((a, b) => {
                    return a.startedTime - b.startedTime;
                })[0];
            if (game) {
                forceSpectator = true;
                playerData = body.playerData.map((player) => ({
                    ...player,
                    spectator: true,
                }));
            }
        }

        if (!game) {
            game = this.newGame({
                teamMode: body.teamMode,
                mapName: body.mapName as keyof typeof MapDefs,
                arenaPrivate: !!body.arenaPrivate,
                groupHash: requestedGroupHash,
                miniGame: body.miniGame ?? DefaultPrivateLobbyMiniGame,
                amongUsImpostorCount: normalizeAmongUsImpostorCount(
                    body.amongUsImpostorCount,
                ),
                disableAirstrikes: !!body.disableAirstrikes,
                movingZone: !!body.movingZone,
                zoneMode: body.zoneMode || "classic",
                disablePerks: !!body.disablePerks,
                disableLooting: !!body.disableLooting,
                noLoot: !!body.noLoot,
                showEnemiesOnMap: body.showEnemiesOnMap !== false,
                deathmatchFirstTo: normalizeDeathmatchFirstTo(body.deathmatchFirstTo),
                startingGuns: normalizeStartingGuns(body.startingGuns),
                mapSettings: normalizeMapSettings(body.mapSettings),
            });
        }

        // Reserve creating/idle process immediately for private-lobby hash so
        // subsequent findGame calls (eg pressing Play during warmup) reuse it.
        if (requestedGroupHash && !game.groupHash) {
            game.groupHash = requestedGroupHash;
        }

        const autoFill = game.aliveCount <= 1 ? false : body.autoFill;
        // if the game has not finished creating
        // wait for it to be created to send the find game response
        if (!game.created) {
            return await new Promise((resolve, reject) => {
                game.onCreatedCbs.push((game) => {
                    game.addJoinTokens(playerData, autoFill, requestedGroupHash);
                    resolve({ gameId: game.id, forcedSpectator: forceSpectator });
                });
                game.onCreateFailedCbs.push(reject);
            });
        }

        game.addJoinTokens(playerData, autoFill, requestedGroupHash);

        return { gameId: game.id, forcedSpectator: forceSpectator };
    }

    onOpen(conn: GameConnection): void {
        const proc = this.processById.get(conn.gameId);
        if (proc === undefined) {
            this.logger.warn("prcoess not found, closing socket.");
            conn.end("index-game-server-closed");
            return;
        }
        this.sockets.set(conn.id, conn);
        proc.handleSocketOpen(conn.id, conn.ip, conn.transport, conn.supportsDatagrams);
    }

    onMsg(socketId: string, msg: ArrayBuffer): void {
        const conn = this.sockets.get(socketId);
        if (!conn) return;
        this.processById.get(conn.gameId)?.handleMsg(msg, socketId);
    }

    onDatagram(socketId: string, data: Uint8Array): void {
        if (!Config.netcode.inputDatagrams) return;
        const conn = this.sockets.get(socketId);
        if (!conn) return;
        this.processById.get(conn.gameId)?.handleDatagram(data, socketId);
    }

    onDrain(socketId: string): void {
        const conn = this.sockets.get(socketId);
        if (conn) this.checkCongestion(conn);
    }

    /** pause updates over the high water mark, resync under the low water mark */
    checkCongestion(conn: GameConnection) {
        const cfg = Config.netcode.congestion;
        if (!cfg.enabled || conn.closed) return;
        const buffered = conn.bufferedAmount();
        if (!conn.congested && buffered > cfg.highWaterBytes) {
            conn.congested = true;
            this.processById.get(conn.gameId)?.handleCongestion(conn.id, true);
        } else if (conn.congested && buffered < cfg.lowWaterBytes) {
            conn.congested = false;
            this.processById.get(conn.gameId)?.handleCongestion(conn.id, false);
        }
    }

    private pingStamp = 1;

    private sendServerPings() {
        const now = performance.now();
        for (const conn of this.sockets.values()) {
            if (conn.closed || !conn.pingCapable) continue;
            const stamp = (this.pingStamp = (this.pingStamp + 1) >>> 0);
            conn.pingStamp = stamp;
            conn.pingSentAt = now;
            if (conn.supportsDatagrams) {
                conn.sendDatagram(
                    encodePing(DatagramType.Ping, NetPingKind.ServerRequest, stamp),
                );
            } else {
                conn.send(
                    encodePing(net.MsgType.NetPing, NetPingKind.ServerRequest, stamp),
                );
            }
        }
    }

    private sendSocketStats() {
        const byGame = new Map<string, Array<{ socketId: string; rttMs: number }>>();
        for (const conn of this.sockets.values()) {
            if (conn.closed || conn.rttMs < 0) continue;
            let list = byGame.get(conn.gameId);
            if (!list) {
                list = [];
                byGame.set(conn.gameId, list);
            }
            list.push({ socketId: conn.id, rttMs: conn.rttMs });
        }
        for (const [gameId, stats] of byGame) {
            this.processById.get(gameId)?.send({
                type: ProcessMsgType.SocketStats,
                stats,
            });
        }
    }

    onClose(socketId: string) {
        const conn = this.sockets.get(socketId);
        this.sockets.delete(socketId);
        if (!conn) return;
        this.processById.get(conn.gameId)?.handleSocketClose(socketId);
    }
}
