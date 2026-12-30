import { Hono } from "hono";
import { z } from "zod";
import {
    officialMatchLabels,
    zCompetitiveWebMatch,
    zCompetitiveWebSeason,
    zCompetitiveWebVoid,
} from "../../../../../shared/types/competitive";
import { Config } from "../../../config";
import { authMiddleware, databaseEnabledMiddleware } from "../../auth/middleware";
import {
    addCompetitiveMatch,
    getCompetitiveBoard,
    getCompetitiveSeasons,
    searchCompetitivePlayers,
    startCompetitiveSeason,
    voidCompetitiveMatch,
} from "../../competitive/service";
import {
    getEditorReview,
    getEditorRewards,
    getEditorRounds,
} from "../../competitive/webEditor";
import type { Context } from "../../index";

const pageRequest = z.object({
    seasonId: z.number().int().positive(),
    offset: z.number().int().nonnegative().max(2147483647).default(0),
});

type StaffUser = { slug: string; banned: boolean };
const canManageSeasons = (user: StaffUser) =>
    !user.banned && Config.debug.developerSlugs.includes(user.slug);
const canEditResults = (user: StaffUser) =>
    canManageSeasons(user) || (!user.banned && Config.debug.mmrHosts.includes(user.slug));

export const competitiveRouter = new Hono<Context>()
    .use(databaseEnabledMiddleware)
    .get("/permissions", authMiddleware, (c) => {
        const user = c.get("user")!;
        return c.json({
            canEdit: canEditResults(user),
            canManageSeasons: canManageSeasons(user),
        });
    })
    .use("/editor/*", authMiddleware, async (c, next) => {
        const user = c.get("user")!;
        if (!canEditResults(user))
            return c.json({ error: "MMR host access required." }, 403);
        if (!c.req.header("content-type")?.startsWith("application/json"))
            return c.json({ error: "A JSON request is required." }, 415);
        await next();
    })
    .get("/types", (c) => c.json(officialMatchLabels))
    .post("/editor/players", async (c) => {
        const parsed = z
            .object({ query: z.string().trim().min(2).max(100) })
            .safeParse(await c.req.json().catch(() => null));
        if (!parsed.success)
            return c.json(
                { error: "Type at least two characters of a name or slug." },
                400,
            );
        return c.json({ players: await searchCompetitivePlayers(parsed.data.query) });
    })
    .post("/editor/season", async (c) => {
        if (!canManageSeasons(c.get("user")!))
            return c.json({ error: "Developer access required." }, 403);
        const parsed = zCompetitiveWebSeason.safeParse(
            await c.req.json().catch(() => null),
        );
        if (!parsed.success)
            return c.json({ error: parsed.error.issues[0].message }, 400);
        const actor = `web:${c.get("user")!.id}`;
        const { requestId, ...input } = parsed.data;
        return c.json(
            await startCompetitiveSeason({
                ...input,
                executorId: actor,
                requestId: `${actor}:${requestId}`,
            }),
        );
    })
    .post("/editor/rounds", async (c) => c.json(await getEditorRounds()))
    .post("/editor/review", async (c) => {
        const parsed = pageRequest.safeParse(await c.req.json().catch(() => null));
        if (!parsed.success)
            return c.json({ error: "Choose a valid season and page." }, 400);
        return c.json(await getEditorReview(parsed.data.seasonId, parsed.data.offset));
    })
    .post("/editor/rewards", async (c) => {
        const parsed = pageRequest.safeParse(await c.req.json().catch(() => null));
        if (!parsed.success)
            return c.json({ error: "Choose a valid season and page." }, 400);
        return c.json(await getEditorRewards(parsed.data.seasonId, parsed.data.offset));
    })
    .post("/editor/result", async (c) => {
        const parsed = zCompetitiveWebMatch.safeParse(
            await c.req.json().catch(() => null),
        );
        if (!parsed.success)
            return c.json({ error: parsed.error.issues[0].message }, 400);
        const input = parsed.data;
        const actor = `web:${c.get("user")!.id}`;
        return c.json(
            await addCompetitiveMatch(
                {
                    kind: input.kind,
                    playedAt: input.playedAt,
                    roundId: input.roundId,
                    teams: input.teams,
                    scores: input.scores,
                    winnerTeam: input.winnerTeam,
                    playedOn: input.playedOn,
                    reference: `web-${input.requestId}`,
                    requestId: `${actor}:${input.requestId}`,
                    executorId: actor,
                    note: "",
                },
                { seasonId: input.seasonId, replacesMatchId: input.matchId },
            ),
        );
    })
    .post("/editor/void", async (c) => {
        const parsed = zCompetitiveWebVoid.safeParse(
            await c.req.json().catch(() => null),
        );
        if (!parsed.success)
            return c.json({ error: parsed.error.issues[0].message }, 400);
        await voidCompetitiveMatch({
            ...parsed.data,
            executorId: `web:${c.get("user")!.id}`,
        });
        return c.json({ message: "Result voided and ratings updated." });
    })
    .get("/seasons", async (c) => c.json(await getCompetitiveSeasons()))
    .get("/", async (c) => {
        const query = z
            .object({
                // Negative IDs allow local demo seasons without advancing the active season.
                season: z.coerce
                    .number()
                    .int()
                    .refine((id) => id !== 0)
                    .optional(),
                offset: z.coerce.number().int().min(0).max(2147483647).default(0),
            })
            .safeParse(c.req.query());
        if (!query.success)
            return c.json({ error: "Invalid season or match offset." }, 400);
        return c.json(await getCompetitiveBoard(query.data.season, query.data.offset));
    });
