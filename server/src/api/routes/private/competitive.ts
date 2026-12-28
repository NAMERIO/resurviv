import { Hono } from "hono";
import { z } from "zod";
import {
    officialMatchLabels,
    zAddCompetitiveMatch,
    zVoidCompetitiveMatch,
} from "../../../../../shared/types/competitive";
import { databaseEnabledMiddleware, validateParams } from "../../auth/middleware";
import { discordRankedPlayer } from "../../competitive/discordPlayer";
import {
    addCompetitiveMatch,
    getSession,
    manageSession,
    playerProgress,
    reviewQueue,
    rewardRecords,
    startCompetitiveSeason,
    validateCompetitivePlayers,
    voidCompetitiveMatch,
} from "../../competitive/service";
import { sessionRequest } from "../../competitive/sessions";

// Parent router verifies the server API key. Only a trusted staff integration may
// provide executorId. Reject missing or non-allowlisted identities by default.
const actor = z.object({ executorId: z.string().regex(/^\d{10,25}$/) });
// Preserve the old typed client's ability to send a name. Reject legacy calls
// before any state change until the staff integration supplies all new fields.
const transitionRequest = actor.extend({
    name: z.string().trim().min(1).max(60),
    mode: z.enum(["ranked", "clan"]),
    previousId: z.number().int().positive(),
    requestId: z.uuid(),
});
export const competitivePrivateRouter = new Hono()
    .use(databaseEnabledMiddleware)
    .post(
        "/validate-players",
        validateParams(
            z.object({ slugs: z.array(z.string().trim().min(1).max(100)).min(1).max(4) }),
        ),
        async (c) => {
            await validateCompetitivePlayers(c.req.valid("json").slugs);
            return c.json({ valid: true });
        },
    )
    .post(
        "/discord-player",
        validateParams(
            z
                .object({
                    discordId: z.string().regex(/^\d{10,25}$/),
                    view: z.enum(["status", "history"]),
                    before: z
                        .string()
                        .regex(/^\d{1,18}$/)
                        .optional(),
                })
                .strict(),
        ),
        async (c) => {
            const { discordId, view, before } = c.req.valid("json");
            return c.json(await discordRankedPlayer(discordId, view, before));
        },
    )
    .use("*", async (c, next) => {
        const executor = actor.safeParse(await c.req.json().catch(() => null));
        const ids = (process.env.RANKED_STAFF_IDS ?? "").split(",").map((x) => x.trim());
        if (!executor.success || !ids.includes(executor.data.executorId))
            return c.json({ error: "Authorized Ranked staff required." }, 403);
        await next();
    })
    .post("/add", validateParams(zAddCompetitiveMatch), async (c) =>
        c.json(await addCompetitiveMatch(c.req.valid("json"))),
    )
    .post(
        "/correct",
        validateParams(
            zAddCompetitiveMatch.safeExtend({
                matchId: z.uuid(),
                seasonId: z.number().int().positive(),
            }),
        ),
        async (c) => {
            const input = c.req.valid("json");
            return c.json(
                await addCompetitiveMatch(input, {
                    seasonId: input.seasonId,
                    replacesMatchId: input.matchId,
                }),
            );
        },
    )
    .post("/void", validateParams(zVoidCompetitiveMatch), async (c) => {
        await voidCompetitiveMatch(c.req.valid("json"));
        return c.json({ message: "Match voided and ratings recalculated." });
    })
    .post(
        "/season",
        validateParams(
            transitionRequest.partial({
                mode: true,
                previousId: true,
                requestId: true,
                executorId: true,
            }),
        ),
        async (c) => {
            const change = transitionRequest.safeParse(c.req.valid("json"));
            if (!change.success)
                return c.json(
                    {
                        error: "Provide the current season ID, mode, name, request ID and authorized executor.",
                    },
                    400,
                );
            return c.json(await startCompetitiveSeason(change.data));
        },
    )
    .post("/session", validateParams(sessionRequest), async (c) =>
        c.json(await manageSession(c.req.valid("json"))),
    )
    .post(
        "/sessions",
        validateParams(actor.extend({ sessionId: z.uuid().optional() })),
        async (c) => c.json(await getSession(c.req.valid("json").sessionId)),
    )
    .post(
        "/player",
        validateParams(
            actor.extend({
                slug: z.string().trim().min(1).max(100),
                before: z
                    .string()
                    .regex(/^\d{1,18}$/)
                    .optional(),
            }),
        ),
        async (c) => {
            const { slug, before } = c.req.valid("json");
            return c.json(await playerProgress(slug, before));
        },
    )
    .post(
        "/rewards",
        validateParams(actor.extend({ seasonId: z.number().int().positive() })),
        async (c) => c.json(await rewardRecords(c.req.valid("json").seasonId)),
    )
    .post("/review", async (c) =>
        c.json({ types: officialMatchLabels, flagged: await reviewQueue() }),
    );
