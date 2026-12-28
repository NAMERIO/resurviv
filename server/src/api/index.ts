import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import { Cron } from "croner";
import { randomUUID } from "crypto";
import { Hono, type Context as HonoContext, type Next } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie } from "hono/cookie";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { version } from "../../../package.json";
import { isNativeAppOrigin } from "../../../shared/nativeApp";
import {
    type FindGameResponse,
    type SiteInfoRes,
    zFindGameBody,
} from "../../../shared/types/api";
import { Config } from "../config";
import { startBundleRotationLogging } from "../utils/bundleLogging";
import { postCheatReport, zCheatReport } from "../utils/cheatReports";
import { GIT_VERSION } from "../utils/gitRevision";
import { getFindGamePlayerData } from "../utils/playerData";
import {
    getHonoIp,
    HTTPRateLimit,
    isBehindProxy,
    logErrorToWebhook,
    verifyTurnsStile,
} from "../utils/serverHelpers";
import { server } from "./apiServer";
import { deleteExpiredSessions, validateSessionToken } from "./auth";
import { authMiddleware, rateLimitMiddleware, validateParams } from "./auth/middleware";
import { startActivity } from "./clanActivity";
import { startRankedRewards } from "./competitive/worker";
import type { SessionTableSelect, UsersTableSelect } from "./db/schema";
import { ClanRouter } from "./routes/clan/ClanRouter";
import { NewsRouter } from "./routes/NewsRouter";
import { cleanupOldLogs, hashIp, isBanned } from "./routes/private/ModerationRouter";
import { PrivateRouter } from "./routes/private/private";
import { StatsRouter } from "./routes/stats/StatsRouter";
import { TournamentRouter } from "./routes/tournament/TournamentRouter";
import { purgeExpiredArenaReplayMetadata } from "./routes/user/ArenaReplayRouter";
import { AuthRouter } from "./routes/user/AuthRouter";
import { UserRouter } from "./routes/user/UserRouter";

export type Context = {
    Variables: {
        user: UsersTableSelect | null;
        session: SessionTableSelect | null;
    };
};

process.on("unhandledRejection", (err) => {
    console.error("Unhandled rejection:", err);
    void logErrorToWebhook("server", "API server unhandled rejection:", err);
});

process.on("uncaughtException", async (err) => {
    console.error(err);

    await logErrorToWebhook("server", "API server error:", err);

    process.exit(1);
});

const app = new Hono<Context>();
const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });

app.onError((err: unknown, c) => {
    if (err instanceof HTTPException) {
        if (err.status >= 500) {
            server.logger.error(`${c.req.path} Error:`, err);
        }
        return err.getResponse();
    }
    server.logger.error(`${c.req.path} Error:`, err);
    return c.text("Internal Server Error", 500);
});

app.use(
    "/api/*",
    cors({
        origin: (origin) => (isNativeAppOrigin(origin) ? origin : "*"),
        credentials: true,
        allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allowHeaders: ["Origin", "Content-Type", "Accept", "X-Requested-With"],
        maxAge: 3600,
    }),
);

app.get("/api/server_status", (c) => {
    c.header("Cache-Control", "no-store");
    return c.json({ offline: Config.gameOffline });
});
const gameOfflineMiddleware = async (c: HonoContext, next: Next) => {
    if (Config.gameOffline) {
        c.header("Cache-Control", "no-store");
        return c.json({ error: "game_offline", offline: true }, 503);
    }
    await next();
};
app.use("/api/*", gameOfflineMiddleware);
app.use("/team_v2", gameOfflineMiddleware);

// @TODO: figure out the origins for this..
// app.use(csrf())

app.route("/api/user/", UserRouter);
app.route("/api/auth/", AuthRouter);
app.get("/api/mobile/config", (c) =>
    c.json({
        regions: Object.fromEntries(
            Object.entries(Config.regions).map(([id, region]) => [
                id,
                {
                    address: region.address,
                    https: region.https,
                    l10n: region.l10n,
                },
            ]),
        ),
        google: !!(Config.secrets.GOOGLE_CLIENT_ID && Config.secrets.GOOGLE_SECRET_ID),
        discord: !!(Config.secrets.DISCORD_CLIENT_ID && Config.secrets.DISCORD_SECRET_ID),
    }),
);
app.route("/api/clan/", ClanRouter);
app.route("/api/tournament/", TournamentRouter);
app.route("/api/news", NewsRouter);
app.get("/api/events", authMiddleware, (c) => {
    const user = c.get("user");
    if (!user) {
        return c.text("Authentication failed", 401);
    }

    const encoder = new TextEncoder();
    let unsubscribe = () => {};
    let heartbeat: ReturnType<typeof setInterval> | undefined;

    const stream = new ReadableStream({
        start(controller) {
            const send = (event: string, data = "") => {
                controller.enqueue(encoder.encode(`event: ${event}\ndata: ${data}\n\n`));
            };

            send("connected");
            unsubscribe = server.subscribeSocialEvents(user.id, (event) => {
                send(event.type, JSON.stringify(event));
            });
            heartbeat = setInterval(() => {
                controller.enqueue(encoder.encode(": keepalive\n\n"));
            }, 25000);
        },
        cancel() {
            unsubscribe();
            if (heartbeat) {
                clearInterval(heartbeat);
            }
        },
    });

    return new Response(stream, {
        headers: {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
        },
    });
});
app.route("/api/", StatsRouter);
app.route("/private/", PrivateRouter);

server.init(app, upgradeWebSocket);

app.get("/api/site_info", (c) => {
    return c.json<SiteInfoRes>(server.getSiteInfo(), 200);
});

app.get("/api/team_preview", (c) => {
    const roomUrl = (c.req.query("roomUrl") || "").trim();
    const arenaParam = (c.req.query("arena") || "").toLowerCase();
    const arena = arenaParam === "1" || arenaParam === "true" || arenaParam === "arena";
    if (!roomUrl) {
        return c.json({ exists: false });
    }
    const preview = server.teamMenu.getRoomPreview(roomUrl, arena);
    if (!preview) {
        return c.json({ exists: false });
    }
    return c.json({
        exists: true,
        ...preview,
    });
});

// not using the middleware here to not add extra indentation... smh
const findGameRateLimit = new HTTPRateLimit(5, 3000);

app.post("/api/find_game", validateParams(zFindGameBody), async (c) => {
    const ip = getHonoIp(c, Config.apiServer.proxyIPHeader);

    if (!ip) {
        return c.json<FindGameResponse>({ error: "invalid_ip" }, 500);
    }

    if (findGameRateLimit.isRateLimited(ip)) {
        return c.json<FindGameResponse>({ error: "rate_limited" }, 429);
    }

    const banData = await isBanned(ip);
    if (banData) {
        return c.json<FindGameResponse>({
            banned: true,
            reason: banData.reason,
            permanent: banData.permanent,
            expiresIn: banData.expiresIn,
        });
    }

    const token = randomUUID();
    let user: UsersTableSelect | null = null;

    const sessionId = getCookie(c, "session") ?? null;

    if (sessionId) {
        try {
            const account = await validateSessionToken(sessionId);
            user = account.user;

            if (account.user?.banned) {
                user = null;
            }
        } catch (err) {
            server.logger.error("/api/find_game: Failed to validate session", err);
            user = null;
        }
    }

    if (await isBehindProxy(ip, user ? 0 : 3)) {
        return c.json<FindGameResponse>({ error: "behind_proxy" });
    }

    const body = c.req.valid("json");
    if (server.captchaEnabled && !user) {
        if (!body.turnstileToken) {
            return c.json<FindGameResponse>({ error: "invalid_captcha" });
        }

        try {
            if (!(await verifyTurnsStile(body.turnstileToken, ip))) {
                return c.json<FindGameResponse>({ error: "invalid_captcha" });
            }
        } catch (err) {
            server.logger.error("/api/find_game: Failed verifying turnstile: ", err);
            return c.json<FindGameResponse>({ error: "invalid_captcha" }, 500);
        }
    }

    const mode = server.modes[body.gameModeIdx];
    if (!mode || !mode.enabled) {
        return c.json<FindGameResponse>({ error: "full" });
    }

    const playerData = await getFindGamePlayerData([
        {
            token,
            userId: user?.id || null,
            ip,
        },
    ]);

    const data = await server.findGame({
        region: body.region,
        version: body.version,
        mapName: mode.mapName,
        teamMode: mode.teamMode,
        autoFill: true,
        playerData,
    });

    if ("error" in data) {
        return c.json(data);
    }

    return c.json<FindGameResponse>({
        res: [
            {
                zone: "",
                data: token,
                useHttps: data.useHttps,
                hosts: data.hosts,
                addrs: data.addrs,
                gameId: data.gameId,
            },
        ],
    });
});

app.post(
    "/api/report_error",
    rateLimitMiddleware(5, 60 * 1000),
    validateParams(z.object({ loc: z.string(), error: z.any(), data: z.any() })),
    (c) => {
        const content = c.req.valid("json");
        if (content.error) {
            try {
                content.error = JSON.parse(content.error);
            } catch {}
        }

        let stackTrace: string | undefined;
        if (
            typeof content.error == "object" &&
            "stacktrace" in content.error &&
            typeof content.error.stacktrace == "string" &&
            content.error.stacktrace
        ) {
            stackTrace = `### Stacktrace:\n \`\`\`${content.error.stacktrace.replaceAll("`", "\\`")}\`\`\``;
            delete content.error.stacktrace;
        }

        logErrorToWebhook("client", content, stackTrace);

        return c.json({ success: true }, 200);
    },
);

app.post(
    "/api/report_cheat",
    bodyLimit({
        maxSize: 1024 * 1024,
        onError: (c) => c.json({ error: "too_large" }, 413),
    }),
    rateLimitMiddleware(12, 10 * 60 * 1000),
    validateParams(zCheatReport),
    async (c) => {
        const ip = getHonoIp(c, Config.apiServer.proxyIPHeader);
        if (!ip) {
            return c.json({ error: "invalid_ip" }, 500);
        }

        let user: UsersTableSelect | null = null;
        const sessionId = getCookie(c, "session") ?? null;
        if (sessionId && Config.database.enabled) {
            try {
                user = (await validateSessionToken(sessionId)).user;
            } catch {
                user = null;
            }
        }

        if (user && Config.debug.developerSlugs.includes(user.slug)) {
            return c.json({ success: true }, 200);
        }

        void postCheatReport(c.req.valid("json"), {
            encodedIp: hashIp(ip),
            userId: user?.id,
            username: user?.username,
            slug: user?.slug,
        });

        return c.json({ success: true }, 200);
    },
);

// reset player count to 0 if region seems to be down
setInterval(() => {
    for (const regionId in server.regions) {
        const region = server.regions[regionId];
        if (Date.now() - region.lastUpdateTime > 60000) {
            server.logger.warn(
                `Region ${regionId} has not sent player count in more than 60 seconds`,
            );
            region.playerCount = 0;
        }
    }
}, 60000);

const honoServer = serve({
    fetch: app.fetch,
    port: Config.apiServer.port,
});
injectWebSocket(honoServer);
startBundleRotationLogging();
if (Config.database.enabled) {
    startRankedRewards((error) =>
        server.logger.error("Ranked reward settlement failed", error),
    );
}

// run clean up scripts every midnight
new Cron("0 0 * * *", async () => {
    try {
        await cleanupOldLogs();
        await deleteExpiredSessions();
        await purgeExpiredArenaReplayMetadata();
        server.logger.info("Deleted old logs, expired sessions, and replay metadata");
    } catch (err) {
        server.logger.error("Failed to run cleanup script", err);
    }
});

server.logger.info(`Survev API Server v${version} - GIT ${GIT_VERSION}`);
server.logger.info(`Listening on ${Config.apiServer.host}:${Config.apiServer.port}`);
server.logger.info("Press Ctrl+C to exit.");

startActivity();
