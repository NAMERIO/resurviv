import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    add: vi.fn(),
    void: vi.fn(),
    search: vi.fn(),
    season: vi.fn(),
    rounds: vi.fn(),
    review: vi.fn(),
    rewards: vi.fn(),
}));
vi.mock("../../server/src/config", () => ({
    Config: { debug: { developerSlugs: ["dev"], mmrHosts: ["host"] } },
}));
vi.mock("../../server/src/api/auth/middleware", () => ({
    databaseEnabledMiddleware: (_c: any, next: any) => next(),
    authMiddleware: (c: any, next: any) => {
        const slug = c.req.header("x-test-user");
        if (!slug) return c.json({ error: "Authentication failed" }, 401);
        c.set("user", {
            id: "account-id",
            slug,
            banned: c.req.header("x-test-banned") === "true",
        });
        return next();
    },
}));
vi.mock("../../server/src/api/competitive/service", () => ({
    addCompetitiveMatch: mocks.add,
    voidCompetitiveMatch: mocks.void,
    searchCompetitivePlayers: mocks.search,
    getCompetitiveBoard: vi.fn(),
    getCompetitiveSeasons: vi.fn(),
    startCompetitiveSeason: mocks.season,
}));

vi.mock("../../server/src/api/competitive/webEditor", () => ({
    getEditorRounds: mocks.rounds,
    getEditorReview: mocks.review,
    getEditorRewards: mocks.rewards,
}));

import { competitiveRouter } from "../../server/src/api/routes/stats/competitive";

const body = {
    kind: "tournament",
    teams: [["alice"], ["bob"]],
    scores: [10, 7],
    playedOn: "2026-08-01",
    seasonId: 1,
    requestId: "6242f4fc-252e-4711-90f0-5c9b95056b02",
};
function post(
    path: string,
    data: unknown = body,
    user?: string,
    extra: Record<string, string> = {},
) {
    return competitiveRouter.request(path, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...(user ? { "x-test-user": user } : {}),
            ...extra,
        },
        body: JSON.stringify(data),
    });
}
describe("competitive website authorization", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.add.mockResolvedValue({ id: "saved", duplicate: false });
    });
    test.each([
        "/editor/result",
        "/editor/void",
        "/editor/players",
        "/editor/season",
        "/editor/rounds",
        "/editor/review",
        "/editor/rewards",
    ])("%s rejects guests, non-developers and banned developers", async (path) => {
        expect((await post(path)).status).toBe(401);
        expect((await post(path, body, "ordinary-player")).status).toBe(403);
        expect((await post(path, body, "dev", { "x-test-banned": "true" })).status).toBe(
            403,
        );
        expect(mocks.add).not.toHaveBeenCalled();
        expect(mocks.void).not.toHaveBeenCalled();
        expect(mocks.search).not.toHaveBeenCalled();
        expect(mocks.season).not.toHaveBeenCalled();
        expect(mocks.rounds).not.toHaveBeenCalled();
        expect(mocks.review).not.toHaveBeenCalled();
        expect(mocks.rewards).not.toHaveBeenCalled();
    });
    test("developer account suggestions validate and trim search text", async () => {
        mocks.search.mockResolvedValueOnce([{ slug: "namerio", username: "NAMERIO" }]);
        const response = await post("/editor/players", { query: "  name " }, "dev");
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
            players: [{ slug: "namerio", username: "NAMERIO" }],
        });
        expect(mocks.search).toHaveBeenCalledExactlyOnceWith("name");
        expect((await post("/editor/players", { query: "n" }, "dev")).status).toBe(400);
        expect(
            (await post("/editor/players", { query: "x".repeat(101) }, "dev")).status,
        ).toBe(400);
        expect(mocks.search).toHaveBeenCalledTimes(1);
    });
    test("permissions use the tournament developer allowlist", async () => {
        expect((await competitiveRouter.request("/permissions")).status).toBe(401);
        for (const [user, canEdit, canManageSeasons] of [
            ["dev", true, true],
            ["host", true, false],
            ["ordinary-player", false, false],
        ] as const) {
            const response = await competitiveRouter.request("/permissions", {
                headers: { "x-test-user": user },
            });
            expect(await response.json()).toEqual({ canEdit, canManageSeasons });
        }
    });
    test("MMR hosts can edit results but cannot change seasons, and bans revoke access", async () => {
        const matchId = "72b52aad-256e-4b56-90c7-1bfd95ba7d2a";
        const season = {
            previousId: 1,
            name: "Ranked 1",
            mode: "ranked",
            requestId: body.requestId,
        };
        expect((await post("/editor/result", body, "host")).status).toBe(200);
        expect(
            (await post("/editor/void", { matchId, reason: "Wrong score" }, "host"))
                .status,
        ).toBe(200);
        expect((await post("/editor/season", season, "host")).status).toBe(403);
        expect(mocks.season).not.toHaveBeenCalled();
        expect(
            (await post("/editor/result", body, "host", { "x-test-banned": "true" }))
                .status,
        ).toBe(403);
        expect(mocks.add).toHaveBeenCalledTimes(1);
    });
    test("saves use the authenticated actor and a namespaced retry key", async () => {
        const response = await post(
            "/editor/result",
            { ...body, executorId: "impersonated", reference: "fake" },
            "dev",
        );
        expect(response.status).toBe(200);
        expect(mocks.add).toHaveBeenCalledWith(
            {
                kind: body.kind,
                teams: body.teams,
                scores: body.scores,
                playedOn: body.playedOn,
                note: "",
                executorId: "web:account-id",
                requestId: `web:account-id:${body.requestId}`,
                reference: `web-${body.requestId}`,
            },
            { seasonId: 1, replacesMatchId: undefined },
        );
    });
    test("corrections pass the original match and season; voids use authenticated actors", async () => {
        const matchId = "72b52aad-256e-4b56-90c7-1bfd95ba7d2a";
        expect((await post("/editor/result", { ...body, matchId }, "dev")).status).toBe(
            200,
        );
        expect(mocks.add.mock.calls[0][1]).toEqual({
            seasonId: 1,
            replacesMatchId: matchId,
        });
        expect(
            (
                await post(
                    "/editor/void",
                    { matchId, reason: "Wrong score", executorId: "other" },
                    "dev",
                )
            ).status,
        ).toBe(200);
        expect(mocks.void).toHaveBeenCalledWith({
            matchId,
            reason: "Wrong score",
            executorId: "web:account-id",
        });
    });
    test("new results and corrections both reject contradicted winners and ties", async () => {
        for (const matchId of [undefined, "72b52aad-256e-4b56-90c7-1bfd95ba7d2a"]) {
            for (const winnerTeam of [-1, 1, 2])
                expect(
                    (
                        await post(
                            "/editor/result",
                            { ...body, matchId, winnerTeam },
                            "dev",
                        )
                    ).status,
                ).toBe(400);
            expect(
                (
                    await post(
                        "/editor/result",
                        { ...body, matchId, scores: [4, 4] },
                        "dev",
                    )
                ).status,
            ).toBe(400);
        }
        expect(mocks.add).not.toHaveBeenCalled();
    });
    test("invalid rosters and simple cross-site form content cannot mutate results", async () => {
        expect(
            (
                await post(
                    "/editor/result",
                    { ...body, teams: [["alice"], ["alice"]] },
                    "dev",
                )
            ).status,
        ).toBe(400);
        expect(
            (await post("/editor/result", body, "dev", { "Content-Type": "text/plain" }))
                .status,
        ).toBe(415);
        expect(mocks.add).not.toHaveBeenCalled();
    });
    test("season transition takes its actor from the authenticated website and rejects malformed requests", async () => {
        const requestId = body.requestId;
        mocks.season.mockResolvedValue({
            id: 2,
            name: "Ranked 1",
            mode: "ranked",
            endedAt: null,
        });
        expect(
            (
                await post(
                    "/editor/season",
                    {
                        previousId: 1,
                        name: "Ranked 1",
                        mode: "ranked",
                        requestId,
                        executorId: "imposter",
                    },
                    "dev",
                )
            ).status,
        ).toBe(200);
        expect(mocks.season).toHaveBeenCalledExactlyOnceWith({
            previousId: 1,
            name: "Ranked 1",
            mode: "ranked",
            requestId: `web:account-id:${requestId}`,
            executorId: "web:account-id",
        });
        for (const payload of [
            { previousId: 0, name: "Ranked 1", mode: "ranked", requestId },
            { previousId: 1, name: " ", mode: "ranked", requestId },
            { previousId: 1, name: "Ranked 1", mode: "legacy", requestId },
            { previousId: 1, name: "Ranked 1", mode: "ranked", requestId: "bad" },
        ])
            expect((await post("/editor/season", payload, "dev")).status).toBe(400);
        expect(mocks.season).toHaveBeenCalledTimes(1);
    });
    test("staff-only read tools paginate and validate the request", async () => {
        mocks.rounds.mockResolvedValue([{ id: "round" }]);
        mocks.review.mockResolvedValue({ entries: [], offset: 50, hasMore: false });
        mocks.rewards.mockResolvedValue({ entries: [], offset: 0, hasMore: false });
        expect((await post("/editor/rounds", {}, "dev")).status).toBe(200);
        expect(
            (await post("/editor/review", { seasonId: 2, offset: 50 }, "dev")).status,
        ).toBe(200);
        expect(mocks.review).toHaveBeenCalledExactlyOnceWith(2, 50);
        expect((await post("/editor/rewards", { seasonId: 2 }, "dev")).status).toBe(200);
        expect(mocks.rewards).toHaveBeenCalledExactlyOnceWith(2, 0);
        expect((await post("/editor/rewards", { seasonId: 0 }, "dev")).status).toBe(400);
        expect(
            (await post("/editor/review", { seasonId: 2, offset: -1 }, "dev")).status,
        ).toBe(400);
    });
});
