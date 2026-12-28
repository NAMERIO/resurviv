import { createRequire } from "node:module";
import { beforeEach, describe, expect, test, vi } from "vitest";

// discord.js is owned by the bot workspace, including under pnpm's strict layout.
const { MessageFlags } = createRequire(
    new URL("../../bot/package.json", import.meta.url),
)("discord.js");

const mocks = vi.hoisted(() => ({
    staff: false,
    self: vi.fn(),
    sessions: vi.fn(),
    change: vi.fn(),
    deny: vi.fn(),
    fetch: vi.fn(),
}));
vi.mock("../../bot/src/config", () => ({ API_URL: "http://localhost/private" }));
vi.mock("../../bot/src/commands/helpers", () => ({
    sendNoPermissionMessage: mocks.deny,
}));
vi.mock("../../bot/src/utils", () => ({
    Command: {
        Mmr: "mmr",
        MmrHistory: "mmr_history",
        Ranked: "ranked",
        RankedLeaderboard: "ranked_leaderboard",
        RankedSession: "ranked_session",
    },
    hasBotPermission: () => mocks.staff,
    honoClient: {
        competitive: {
            "discord-player": { $post: mocks.self },
            sessions: { $post: mocks.sessions },
            session: { $post: mocks.change },
        },
    },
}));

import {
    mmrHandler,
    mmrHistoryHandler,
    rankedHandler,
    rankedLeaderboardHandler,
} from "../../bot/src/commands/ranked";
import { rankedSessionHandler } from "../../bot/src/commands/ranked-session";

const actor = "111111111111111111";
const room = "0f86e236-a87a-4dfe-adc8-2245b9fcb36d";
const round = "8c05f2d7-a87a-4dfe-adc8-2245b9fcb36d";
const now = "2026-12-20T14:30:00Z";
const player = {
    ok: true,
    hidden: false,
    slug: "alpha",
    username: "Alpha",
    seasonName: "Ranked 1",
    rating: 810.2,
    lifetimeGames: 6,
    status: {
        placements: 5,
        games: 5,
        ranked: true,
        qualified: true,
        inactive: false,
        lastRankedAt: now,
    },
    changes: [],
    nextBefore: null,
};
const detail = {
    session: { id: room, name: "Test", size: 1, version: 12, closed_at: null },
    players: [
        { slug: "alpha", played: 2, banned: false, offline: false },
        { slug: "bravo", played: 2, banned: false, offline: false },
    ],
    round: { id: round, slugs: [["alpha"], ["bravo"]], team_totals: [810.2, 800] },
};
const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status });
function interaction(opts: Record<string, string | number> = {}, sub = "") {
    return {
        id: "123456789012345678",
        user: { id: actor },
        options: {
            getString: (key: string) => opts[key] ?? null,
            getInteger: (key: string) => opts[key] ?? null,
            getSubcommand: () => sub,
        },
        deferReply: vi.fn(),
        editReply: vi.fn(),
    } as any;
}
function content(i: ReturnType<typeof interaction>) {
    const reply = i.editReply.mock.calls.at(-1)?.[0];
    return reply?.embeds
        ? JSON.stringify(reply.embeds.map((e: any) => e.toJSON()))
        : reply?.content;
}
describe("Ranked bot commands", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.staff = false;
        vi.stubGlobal("fetch", mocks.fetch);
    });
    test("all five commands serialize to valid registration builders and no writer commands exist", () => {
        expect(
            [
                mmrHandler,
                mmrHistoryHandler,
                rankedHandler,
                rankedLeaderboardHandler,
                rankedSessionHandler,
            ].map((h) => h.command.toJSON().name),
        ).toEqual([
            "mmr",
            "mmr_history",
            "ranked",
            "ranked_leaderboard",
            "ranked_session",
        ]);
        expect(rankedSessionHandler.command.toJSON().options?.map((x) => x.name)).toEqual(
            [
                "create",
                "list",
                "view",
                "add",
                "remove",
                "disconnect",
                "reconnect",
                "substitute",
                "start",
                "cancel",
                "close",
            ],
        );
        expect(rankedLeaderboardHandler.command.toJSON().options).toEqual([]);
    });
    test("self MMR is ephemeral, uses the caller ID, and omits any target slug", async () => {
        mocks.self.mockResolvedValueOnce(json(player));
        const i = interaction({ slug: "someone-else" });
        await mmrHandler.execute(i);
        expect(i.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
        expect(mocks.self.mock.calls[0][0].json).toEqual({
            discordId: actor,
            view: "status",
            before: undefined,
        });
        expect(content(i)).toContain("810");
        expect(content(i)).toContain("5/5");
    });
    test.each([
        mmrHandler,
        mmrHistoryHandler,
        rankedHandler,
    ])("Clan mode hides all rating information", async (h) => {
        mocks.self.mockResolvedValueOnce(json({ ...player, hidden: true }));
        const i = interaction();
        await h.execute(i);
        expect(content(i)).toContain("currently closed");
        expect(content(i)).not.toContain("810");
        expect(content(i)).not.toContain("5/5");
    });
    test("unlinked and banned account responses are private", async () => {
        for (const message of [
            "Connect your Discord account",
            "Your game account is unavailable",
        ]) {
            mocks.self.mockResolvedValueOnce(json({ ok: false, message }));
            const i = interaction();
            await rankedHandler.execute(i);
            expect(i.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
            expect(content(i)).toBe(message);
        }
    });
    test("placements and reactivation guidance use backend status", async () => {
        mocks.self.mockResolvedValueOnce(
            json({
                ...player,
                status: {
                    ...player.status,
                    ranked: false,
                    qualified: false,
                    placements: 2,
                    games: 2,
                },
            }),
        );
        const initial = interaction();
        await rankedHandler.execute(initial);
        expect(content(initial)).toContain("2/5");
        expect(content(initial)).toContain("3 more");
        mocks.self.mockResolvedValueOnce(
            json({
                ...player,
                status: { ...player.status, ranked: false, inactive: true },
            }),
        );
        const inactive = interaction();
        await rankedHandler.execute(inactive);
        expect(content(inactive)).toContain("One official".toLowerCase());
        expect(content(inactive)).toContain("Inactive");
    });
    test("history distinguishes direct and indirect changes and supports cursor", async () => {
        mocks.self.mockResolvedValueOnce(
            json({
                ...player,
                changes: [
                    {
                        id: "22",
                        action: "add",
                        kind: "clan_war",
                        playedOn: "2026-12-20",
                        occurredAt: now,
                        direct: false,
                        before: 800,
                        after: 810.2,
                    },
                    {
                        id: "21",
                        action: "void",
                        kind: "ranked",
                        playedOn: "2026-12-19",
                        occurredAt: now,
                        direct: true,
                        before: 820,
                        after: 800,
                    },
                    {
                        id: "20",
                        action: "import",
                        kind: null,
                        playedOn: null,
                        occurredAt: now,
                        direct: false,
                        before: 750,
                        after: 820,
                    },
                ],
                nextBefore: "20",
            }),
        );
        const i = interaction({ before: "50" });
        await mmrHistoryHandler.execute(i);
        const result = content(i);
        expect(result).toContain("Clan War");
        expect(result).toContain("Indirect");
        expect(result).toContain("+10");
        expect(result).toContain("-20");
        expect(result).toContain("Historical import");
        expect(result).toContain("before:20");
        expect(mocks.self.mock.calls[0][0].json.before).toBe("50");
        const invalid = interaction({ before: "other" });
        await mmrHistoryHandler.execute(invalid);
        expect(mocks.self).toHaveBeenCalledTimes(1);
    });
    test("leaderboard is limited to the current top 15 active players in rank order", async () => {
        const players = Array.from({ length: 22 }, (_, index) => ({
            slug: `user-${index + 1}`,
            rank: index + 1,
            rating: 1100 - index,
            games: 7,
        }));
        mocks.fetch.mockResolvedValueOnce(
            json({
                season: { name: "Ranked 1", mode: "ranked" },
                players: [
                    ...players.reverse(),
                    { slug: "unqualified", rank: null, rating: 99999 },
                ],
                placementGames: 5,
            }),
        );
        const i = interaction();
        await rankedLeaderboardHandler.execute(i);
        const description = i.editReply.mock.calls[0][0].embeds[0].toJSON().description;
        expect(description.split("\n")).toHaveLength(15);
        expect(description).toMatch(/^\*\*#1\*\*/);
        expect(description).toContain("user-15");
        expect(description).not.toContain("user-16");
        expect(description).not.toContain("unqualified");
        expect(mocks.fetch.mock.calls[0][0].pathname).toBe("/api/competitive");
        expect(i.deferReply).toHaveBeenCalledWith();
    });
    test("leaderboard refuses to reveal archived or Clan ratings", async () => {
        for (const season of [{ mode: "clan" }, { mode: "ranked", endedAt: now }]) {
            mocks.fetch.mockResolvedValueOnce(
                json({
                    season: { ...season, name: "Previous" },
                    players: [{ slug: "secret", rank: 1, rating: 1234 }],
                }),
            );
            const i = interaction();
            await rankedLeaderboardHandler.execute(i);
            expect(content(i)).not.toContain("secret");
            expect(content(i)).toContain("closed");
        }
    });
    test("non-staff cannot start any session action", async () => {
        for (const sub of ["create", "list", "add", "start", "cancel", "close"])
            await rankedSessionHandler.execute(interaction({}, sub));
        expect(mocks.deny).toHaveBeenCalledTimes(6);
        expect(mocks.sessions).not.toHaveBeenCalled();
        expect(mocks.change).not.toHaveBeenCalled();
    });
    test("stable request IDs and trusted staff identity on duplicate create delivery", async () => {
        mocks.staff = true;
        mocks.change.mockImplementation(async () => json(detail));
        for (let n = 0; n < 2; n++)
            await rankedSessionHandler.execute(
                interaction({ name: "Test", size: 1 }, "create"),
            );
        const call = mocks.change.mock.calls[0][0].json;
        expect(call).toMatchObject({ action: "create", executorId: actor, size: 1 });
        expect(call.requestId).toMatch(/^[a-f0-9-]{36}$/);
        expect(mocks.change.mock.calls[1][0].json).toEqual(call);
    });
    test.each([
        [
            "add",
            { players: "alpha, bravo" },
            { action: "join", players: ["alpha", "bravo"] },
        ],
        ["remove", { player: "alpha" }, { action: "leave", player: "alpha" }],
        ["disconnect", { player: "alpha" }, { action: "disconnect", player: "alpha" }],
        ["reconnect", { player: "alpha" }, { action: "reconnect", player: "alpha" }],
        [
            "substitute",
            { player: "alpha", replacement: "bravo" },
            { action: "substitute", player: "alpha", replacement: "bravo" },
        ],
        ["start", {}, { action: "start", players: undefined }],
        [
            "start",
            { players: "alpha,bravo" },
            { action: "start", players: ["alpha", "bravo"] },
        ],
        ["cancel", { reason: "Disconnect" }, { action: "cancel", reason: "Disconnect" }],
        ["close", {}, { action: "close" }],
    ] as const)("session %s fetches version and sends only a session request", async (sub, opts, expected) => {
        mocks.staff = true;
        mocks.sessions.mockResolvedValueOnce(json(detail));
        mocks.change.mockResolvedValueOnce(json(detail));
        const i = interaction({ session: room, ...opts }, sub);
        await rankedSessionHandler.execute(i);
        expect(mocks.sessions.mock.calls[0][0].json).toEqual({
            executorId: actor,
            sessionId: room,
        });
        expect(mocks.change.mock.calls[0][0].json).toMatchObject({
            sessionId: room,
            version: 12,
            executorId: actor,
            ...expected,
        });
        expect(content(i)).toContain(round);
        if (sub === "start") expect(content(i)).toContain("staff website");
        expect(i.deferReply).toHaveBeenCalledWith(
            sub === "start" ? {} : { flags: MessageFlags.Ephemeral },
        );
    });
    test("session read failures and stale versions do not auto retry writes", async () => {
        mocks.staff = true;
        mocks.sessions.mockResolvedValueOnce(json(detail));
        mocks.change.mockResolvedValueOnce(
            json({ error: "Session changed. Refresh before continuing." }, 409),
        );
        const i = interaction({ session: room }, "start");
        await rankedSessionHandler.execute(i);
        expect(content(i)).toContain("Session changed");
        expect(mocks.change).toHaveBeenCalledOnce();
        mocks.sessions.mockResolvedValueOnce(
            json({ error: "Authorized Ranked staff required." }, 403),
        );
        const denied = interaction({ session: room }, "close");
        await rankedSessionHandler.execute(denied);
        expect(content(denied)).toContain("Authorized Ranked staff");
        expect(mocks.change).toHaveBeenCalledOnce();
    });
});
