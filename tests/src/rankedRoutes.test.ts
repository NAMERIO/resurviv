import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

const connectionString = process.env.WHR_TEST_DATABASE_URL;
const requireServer = createRequire(
    new URL("../../server/package.json", import.meta.url),
);
let pool: any;
let testDb: any;
const staff = "111111111111111111";
vi.mock("../../server/src/api/db", () => ({
    get db() {
        return testDb;
    },
}));
vi.mock("../../server/src/config", () => ({
    Config: { debug: { developerSlugs: ["dev"], mmrHosts: [] } },
}));
vi.mock("../../server/src/api/auth/middleware", () => ({
    databaseEnabledMiddleware: (_: unknown, next: () => Promise<void>) => next(),
    authMiddleware: (c: any, next: () => Promise<void>) => {
        const slug = c.req.header("x-test-user");
        if (!slug) return c.json({}, 401);
        c.set("user", { slug, id: "u1", banned: false });
        return next();
    },
    validateParams: (schema: unknown) =>
        requireServer("@hono/zod-validator").zValidator("json", schema),
}));

describe.skipIf(!connectionString)(
    "Ranked route integration below the private API-key middleware",
    () => {
        const name = `ranked_http_${randomUUID().replaceAll("-", "")}`;
        let priv: typeof import("../../server/src/api/routes/private/competitive").competitivePrivateRouter;
        let web: typeof import("../../server/src/api/routes/stats/competitive").competitiveRouter;
        beforeAll(async () => {
            const { Pool } = requireServer("pg");
            pool = new Pool({ connectionString, options: `-c search_path=${name}` });
            await pool.query(`CREATE SCHEMA ${name}`);
            await pool.query(`CREATE TABLE users(id text PRIMARY KEY,slug text UNIQUE,username text DEFAULT '',banned boolean NOT NULL DEFAULT false,loadout json DEFAULT '{}',gp_balance integer DEFAULT 0);
        INSERT INTO users(id,slug) VALUES ('1','alpha'),('2','bravo'),('3','banned');
        UPDATE users SET banned=true WHERE id='3';
        CREATE TABLE user_auth_identity(provider text,auth_id text,user_id text REFERENCES users(id),PRIMARY KEY(provider,auth_id));
        INSERT INTO user_auth_identity VALUES ('discord','222222222222222222','1'),('discord','333333333333333333','2'),('discord','444444444444444444','3'),('google','555555555555555555','1');`);
            for (const f of [
                "0040_competitive_whr",
                "0041_competitive_winner",
                "0050_ranked_mmr",
            ]) {
                await pool.query(
                    readFileSync(
                        new URL(
                            `../../server/src/api/db/drizzle/${f}.sql`,
                            import.meta.url,
                        ),
                        "utf8",
                    ),
                );
            }
            testDb = requireServer("drizzle-orm/node-postgres").drizzle(pool);
            const { initialize } = await import(
                "../../server/src/api/competitive/seasons"
            );
            await testDb.transaction((tx: any) =>
                initialize(tx, new Date(Date.now() - 10000), "ranked", "Fresh"),
            );
            priv = (await import("../../server/src/api/routes/private/competitive"))
                .competitivePrivateRouter;
            web = (await import("../../server/src/api/routes/stats/competitive"))
                .competitiveRouter;
            vi.stubEnv("RANKED_STAFF_IDS", staff);
        });
        afterAll(async () => {
            vi.unstubAllEnvs();
            if (pool) {
                try {
                    await pool.query(`DROP SCHEMA IF EXISTS ${name} CASCADE`);
                } finally {
                    await pool.end();
                }
            }
        });
        let serial = 123456789012345670n;
        const post = (url: string, data: object, user?: string) =>
            (user ? web : priv).request(url, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "x-test-user": user ?? "",
                },
                body: JSON.stringify({ executorId: staff, ...data }),
            });
        const payload = () => ({
            playedOn: new Date().toISOString().slice(0, 10),
            teams: [["alpha"], ["bravo"]],
            scores: [5, 2],
            winnerTeam: 0,
            reference: randomUUID(),
            requestId: String(serial++),
            kind: "ranked",
        });
        const self = (discordId: string, view = "status", extra: object = {}) =>
            priv.request("/discord-player", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ discordId, view, ...extra }),
            });
        test("non-staff linked identity reads only their own progress", async () => {
            const response = await self("222222222222222222");
            expect(response.status).toBe(200);
            expect(await response.json()).toMatchObject({
                ok: true,
                hidden: false,
                slug: "alpha",
                rating: 750,
                lifetimeGames: 0,
                status: { placements: 0, ranked: false },
                changes: [],
            });
            expect(
                (await self("222222222222222222", "status", { slug: "bravo" })).status,
            ).toBe(400);
            expect((await self("bad")).status).toBe(400);
            expect(await (await self("555555555555555555")).json()).toMatchObject({
                ok: false,
            });
            expect(await (await self("444444444444444444")).json()).toMatchObject({
                ok: false,
            });
        });
        test("trusted identity, explicit type, no ties/forfeits and editor checks", async () => {
            for (const path of [
                "/session",
                "/season",
                "/player",
                "/void",
                "/add",
                "/review",
                "/correct",
                "/rewards",
            ]) {
                expect(
                    (await post(path, { executorId: "222222222222222222" })).status,
                ).toBe(403);
            }
            const labels = await (await web.request("/types")).json();
            expect(labels).toEqual({
                ranked: "Ranked Session",
                tournament: "Tournament",
                clan_war: "Clan War",
            });
            for (const bad of [
                { kind: "public" },
                { kind: "scrim" },
                { kind: undefined },
                { scores: [3, 3] },
                { winnerTeam: 1 },
                { playedAt: "bad" },
                { forfeit: true },
            ])
                expect((await post("/add", { ...payload(), ...bad })).status).toBe(400);
            expect(
                (
                    await post(
                        "/editor/result",
                        { ...payload(), seasonId: 2, requestId: randomUUID() },
                        "basic",
                    )
                ).status,
            ).toBe(403);
            expect((await pool.query("SELECT * FROM competitive_matches")).rowCount).toBe(
                0,
            );
        });
        test("manual results pass through to DB, board, history and archives with Clan privacy", async () => {
            const s = await post("/session", {
                action: "create",
                requestId: randomUUID(),
                name: "Practice",
                size: 1,
            });
            expect(s.status).toBe(200);
            const session = ((await s.json()) as any).session;
            const command = (action: string, version: number, other: object = {}) =>
                post("/session", {
                    action,
                    requestId: randomUUID(),
                    sessionId: session.id,
                    version,
                    ...other,
                });
            expect(
                (await command("join", 0, { players: ["alpha", "bravo"] })).status,
            ).toBe(200);
            const round = ((await (await command("start", 1)).json()) as any).round;
            const beforeRounds = await post("/editor/rounds", {}, "dev");
            expect(beforeRounds.status).toBe(200);
            expect(await beforeRounds.json()).toMatchObject([
                { id: round.id, teams: round.slugs, ready: true },
            ]);
            expect(
                (await command("disconnect", 2, { player: round.slugs[0][0] })).status,
            ).toBe(200);
            expect(await (await post("/editor/rounds", {}, "dev")).json()).toMatchObject([
                { id: round.id, ready: false },
            ]);
            expect(
                (await command("reconnect", 3, { player: round.slugs[0][0] })).status,
            ).toBe(200);
            const saved = await post(
                "/editor/result",
                {
                    ...payload(),
                    seasonId: 2,
                    requestId: randomUUID(),
                    roundId: round.id,
                    teams: round.slugs,
                    playedAt: new Date().toISOString(),
                },
                "dev",
            );
            expect(saved.status).toBe(200);
            expect(await (await post("/editor/rounds", {}, "dev")).json()).toEqual([]);
            expect((await command("close", 5)).status).toBe(200);
            for (let i = 0; i < 4; i++) {
                const response = await post(
                    "/editor/result",
                    { ...payload(), seasonId: 2, requestId: randomUUID() },
                    "dev",
                );
                expect(response.status).toBe(200);
            }
            const before = (await (await web.request("/")).json()) as any;
            expect(before.players).toHaveLength(2);
            expect(before.matches).toHaveLength(5);
            expect(before.players[0].games).toBe(5);
            expect(
                ((await (await post("/player", { slug: "alpha" })).json()) as any)
                    .changes,
            ).toHaveLength(5);
            const alpha = (await (
                await self("222222222222222222", "history")
            ).json()) as any;
            const bravo = (await (
                await self("333333333333333333", "history")
            ).json()) as any;
            expect(alpha).toMatchObject({
                slug: "alpha",
                hidden: false,
                status: { placements: 5, ranked: true },
            });
            expect(bravo).toMatchObject({ slug: "bravo", hidden: false });
            expect(alpha.changes).toHaveLength(5);
            expect(bravo.changes).toHaveLength(5);
            expect(alpha.changes[0].kind).toBe("ranked");
            expect(alpha.changes[0].occurredAt).toBeTruthy();
            expect(alpha.changes[0].id).toMatch(/^\d+$/);
            expect(
                (
                    (await (
                        await self("222222222222222222", "history", {
                            before: alpha.changes[0].id,
                        })
                    ).json()) as any
                ).changes,
            ).toHaveLength(4);
            const change = {
                previousId: 2,
                name: "Clans",
                mode: "clan",
                requestId: randomUUID(),
            };
            expect((await post("/editor/season", change, "dev")).status).toBe(200);
            expect((await post("/editor/season", change, "dev")).status).toBe(200);
            const rewardHistory = (await (
                await post("/editor/rewards", { seasonId: 2 }, "dev")
            ).json()) as any;
            expect(
                rewardHistory.entries
                    .map((r: any) => r.gp)
                    .sort((a: number, b: number) => b - a),
            ).toEqual([5000, 2500]);
            expect(
                rewardHistory.entries.every((r: any) => !Object.hasOwn(r, "rating")),
            ).toBe(true);
            const beforeClanSession = (
                await pool.query(
                    "SELECT last_ranked_at, games, rating FROM mmr_players WHERE user_id='1'",
                )
            ).rows[0];
            const clanSession = {
                ...payload(),
                seasonId: 3,
                requestId: randomUUID(),
            };
            const savedClanSession = await post("/editor/result", clanSession, "dev");
            expect(savedClanSession.status).toBe(200);
            const clanId = ((await savedClanSession.json()) as any).id;
            const retryClanSession = await post("/editor/result", clanSession, "dev");
            expect(retryClanSession.status).toBe(200);
            expect(await retryClanSession.json()).toMatchObject({
                id: clanId,
                duplicate: true,
            });
            const afterClanSession = (
                await pool.query(
                    "SELECT last_ranked_at, games, rating FROM mmr_players WHERE user_id='1'",
                )
            ).rows[0];
            expect(afterClanSession.games).toBe(beforeClanSession.games + 1);
            expect(afterClanSession.rating).not.toBe(beforeClanSession.rating);
            expect(afterClanSession.last_ranked_at).toEqual(
                beforeClanSession.last_ranked_at,
            );
            expect(
                (await pool.query("SELECT * FROM ranked_players WHERE season_id=3"))
                    .rowCount,
            ).toBe(0);
            expect(
                (
                    await pool.query("SELECT kind FROM competitive_matches WHERE id=$1", [
                        clanId,
                    ])
                ).rows[0].kind,
            ).toBe("rated_scrim");

            const rejectedWar = await post("/add", { ...payload(), kind: "clan_war" });
            expect(rejectedWar.status).toBe(400);
            const rejectedWebWar = await post(
                "/editor/result",
                {
                    ...payload(),
                    kind: "clan_war",
                    seasonId: 3,
                    requestId: randomUUID(),
                },
                "dev",
            );
            expect(rejectedWebWar.status).toBe(400);
            await pool.query(
                "INSERT INTO users(id,slug) VALUES ('4','charlie'),('5','delta')",
            );
            const clanTeams = [
                ["alpha", "charlie"],
                ["bravo", "delta"],
            ];
            const war = await post("/add", {
                ...payload(),
                kind: "clan_war",
                teams: clanTeams,
            });
            expect(war.status).toBe(200);
            const matchId = ((await war.json()) as any).id;
            const replacement = await post("/correct", {
                ...payload(),
                seasonId: 3,
                matchId,
                kind: "clan_war",
                teams: clanTeams,
                scores: [4, 2],
            });
            expect(replacement.status).toBe(200);
            const current = (await (await web.request("/")).json()) as any;
            expect(current.players).toEqual([]);
            expect(current.matches).toHaveLength(2);
            expect(current.matches).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({ kind: "clan_war", kindLabel: "Clan War" }),
                    expect.objectContaining({
                        id: clanId,
                        kind: "ranked",
                        kindLabel: "Ranked Session",
                    }),
                ]),
            );
            expect(
                ((await (await post("/player", { slug: "alpha" })).json()) as any)
                    .changes,
            ).toBeUndefined();
            const hidden = (await (
                await self("222222222222222222", "history")
            ).json()) as any;
            expect(hidden).toMatchObject({ ok: true, hidden: true, slug: "alpha" });
            expect(hidden).not.toHaveProperty("rating");
            expect(hidden).not.toHaveProperty("changes");
            expect(hidden).not.toHaveProperty("status");
            expect((await post("/sessions", {})).status).toBe(409);
            expect(
                ((await (await web.request("/?season=2")).json()) as any).players,
            ).toEqual(before.players);
            expect(
                (
                    await pool.query(
                        "select gp_balance from users order by gp_balance desc",
                    )
                ).rows.map((r: any) => r.gp_balance),
            ).toEqual([5000, 2500, 0, 0, 0]);
        });
        test("self history returns 15 entries and a non-overlapping cursor", async () => {
            expect(
                (
                    await post("/season", {
                        previousId: 3,
                        name: "Ranked again",
                        mode: "ranked",
                        requestId: randomUUID(),
                    })
                ).status,
            ).toBe(200);
            for (let i = 0; i < 14; i++) {
                const result = await post(
                    "/editor/result",
                    {
                        ...payload(),
                        seasonId: 4,
                        requestId: randomUUID(),
                    },
                    "dev",
                );
                expect(result.status).toBe(200);
            }
            const first = (await (
                await self("222222222222222222", "history")
            ).json()) as any;
            expect(first.changes).toHaveLength(15);
            expect(first.nextBefore).toBe(first.changes.at(-1).id);
            const second = (await (
                await self("222222222222222222", "history", { before: first.nextBefore })
            ).json()) as any;
            expect(second.changes.length).toBeGreaterThan(0);
            expect(
                second.changes.every(
                    (c: any) => !first.changes.some((x: any) => x.id === c.id),
                ),
            ).toBe(true);
        });
        test("website staff can review, correct and resolve flagged historical data", async () => {
            const stamp = new Date();
            const [flag] = (
                await pool.query(
                    `INSERT INTO competitive_matches
            (season_id,reference,request_id,played_on,played_at,teams,slugs,scores,winner_team,note,submitted_by,kind)
            VALUES(4,'review-test','review-test',$1,$2,'[["1"],["2"]]','[["alpha"],["bravo"]]','[9,2]',1,'','legacy','ranked') RETURNING id`,
                    [stamp.toISOString().slice(0, 10), stamp.toISOString()],
                )
            ).rows;
            await pool.query(
                "INSERT INTO mmr_review(match_id,reason) VALUES($1,'Conflicting winner')",
                [flag.id],
            );
            const review = (await (
                await post("/editor/review", { seasonId: 4 }, "dev")
            ).json()) as any;
            expect(review.entries).toMatchObject([
                {
                    id: flag.id,
                    teams: [["alpha"], ["bravo"]],
                    reason: "Conflicting winner",
                },
            ]);
            const response = await post(
                "/editor/result",
                {
                    ...payload(),
                    matchId: flag.id,
                    seasonId: 4,
                    playedOn: stamp.toISOString().slice(0, 10),
                    playedAt: stamp.toISOString(),
                    requestId: randomUUID(),
                },
                "dev",
            );
            expect(response.status).toBe(200);
            expect(
                (
                    (await (
                        await post("/editor/review", { seasonId: 4 }, "dev")
                    ).json()) as any
                ).entries,
            ).toEqual([]);
            expect(
                (
                    await pool.query(
                        "SELECT voided_at FROM competitive_matches WHERE id=$1",
                        [flag.id],
                    )
                ).rows[0].voided_at,
            ).toBeTruthy();
        });
        test("top 15 public limit preserves full archived standings", async () => {
            const stats = JSON.stringify({
                wins: 3,
                draws: 0,
                losses: 2,
                averagePlacement: 1.4,
            });
            await pool.query(
                `INSERT INTO users(id,slug,username) SELECT 'p'||i,'p'||i,'Player '||i FROM generate_series(1,22)i`,
            );
            await pool.query(
                `INSERT INTO mmr_players(user_id,rating,games,stats)
              SELECT 'p'||i,5000-i,5,$1::jsonb FROM generate_series(1,22)i`,
                [stats],
            );
            await pool.query(
                `INSERT INTO ranked_players(season_id,user_id,games,last_ranked_at,stats)
              SELECT 4,'p'||i,CASE WHEN i=1 THEN 4 ELSE 5 END,now()-CASE WHEN i=2 THEN interval '15 days' ELSE interval '1 second' END,$1::jsonb FROM generate_series(1,22)i`,
                [stats],
            );
            const board = (await (await web.request("/")).json()) as any;
            expect(board.players).toHaveLength(15);
            expect(board.players.map((p: any) => p.slug)).toEqual(
                Array.from({ length: 15 }, (_, i) => `p${i + 3}`),
            );
            expect(
                (
                    await post(
                        "/editor/season",
                        {
                            previousId: 4,
                            name: "New Clans",
                            mode: "clan",
                            requestId: randomUUID(),
                        },
                        "dev",
                    )
                ).status,
            ).toBe(200);
            expect(((await (await web.request("/")).json()) as any).players).toEqual([]);
            const archive = (await (await web.request("/?season=4")).json()) as any;
            expect(archive.players).toEqual(board.players);
            expect(
                (
                    await pool.query(
                        "SELECT jsonb_array_length(standings) AS count FROM ranked_archives WHERE season_id=4",
                    )
                ).rows[0].count,
            ).toBeGreaterThan(15);
        });
    },
);
