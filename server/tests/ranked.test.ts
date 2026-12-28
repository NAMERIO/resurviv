import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { type OfficialKind, zCompetitiveResult } from "../../shared/types/competitive";
import { record, type Season, voidResult } from "../src/api/competitive/matches";
import { bootstrap, historyFor } from "../src/api/competitive/ratings";
import { type Database, lockWrites, type Tx } from "../src/api/competitive/store";
import { calculateWHR } from "../src/api/competitive/whr";
import type * as schema from "../src/api/db/schema";

const url = process.env.RANKED_TEST_URL;
const actor = "111111111111111111";
const day = 86400000;
const now = new Date();
const ago = (d: number) => new Date(+now - d * day);
const iso = (date: Date) => date.toISOString().slice(0, 10);
const season: Season = {
    id: 1,
    name: "Season 1",
    mode: "ranked",
    started: ago(90),
    ended: null,
};
function game(kind: OfficialKind = "ranked", a = "alice", b = "bob", when = ago(1)) {
    return {
        kind,
        teams:
            kind === "clan_war"
                ? [
                      [a, "ian"],
                      [b, "jamie"],
                  ]
                : [[a], [b]],
        scores: [5, 2],
        winnerTeam: 0,
        playedOn: iso(when),
        playedAt: when.toISOString(),
        reference: randomUUID(),
        requestId: randomUUID(),
        executorId: actor,
        note: "",
    };
}
async function isolated(
    run: (
        db: Database,
        pool: pg.Pool,
        write: <T>(op: (tx: Tx) => Promise<T>) => Promise<T>,
    ) => Promise<void>,
) {
    if (!url) throw new Error("Set RANKED_TEST_URL to a disposable local database.");
    const address = new URL(url);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(address.hostname) || address.search)
        throw new Error("Use a disposable local PostgreSQL URL, without options.");
    const name = `ranked_test_${randomUUID().replaceAll("-", "")}`;
    const pool = new pg.Pool({
        connectionString: url,
        options: `-c search_path=${name}`,
    });
    try {
        await pool.query(`CREATE SCHEMA ${name}`);
        await pool.query(`CREATE TABLE users (id text PRIMARY KEY,slug text UNIQUE NOT NULL,username text NOT NULL DEFAULT '', banned boolean NOT NULL DEFAULT false,loadout json NOT NULL DEFAULT '{}',gp_balance int NOT NULL DEFAULT 0);
            INSERT INTO users (id,slug) SELECT chr(97+n),s FROM unnest(ARRAY['alice','bob','carol','dan','eve','frank','gabe','harry','ian','jamie']) WITH ORDINALITY AS t(s,k) CROSS JOIN LATERAL (SELECT k::int-1 n) v;`);
        for (const file of [
            "0040_competitive_whr",
            "0041_competitive_winner",
            "0050_ranked_mmr",
        ]) {
            await pool.query(
                readFileSync(
                    new URL(`../src/api/db/drizzle/${file}.sql`, import.meta.url),
                    "utf8",
                ),
            );
        }
        const db = drizzle<typeof schema>(pool);
        const write = <T>(op: (tx: Tx) => Promise<T>) =>
            db.transaction(async (tx) => {
                await lockWrites(tx);
                return op(tx);
            });
        await run(db, pool, write);
    } finally {
        try {
            await pool.query(`DROP SCHEMA IF EXISTS ${name} CASCADE`);
        } finally {
            await pool.end();
        }
    }
}

test("1. WHR uses score margin, 750/150, no ceiling, floor 0, and rejects contradictory wins and ties", async () => {
    const fixture = { teams: [["a"], ["b"]], playedOn: "2026-01-01" };
    const duel = async (s: number) =>
        (await calculateWHR([{ ...fixture, scores: [5, s] }]))[0].rating;
    assert.ok(Math.abs((await duel(0)) - 875.4206988789) < 1e-5);
    assert.ok((await duel(0)) > (await duel(4)));
    for (const [scores, winnerTeam] of [
        [[5, 5], 0],
        [[5, 5], null],
        [[5, 2], 1],
        [[3, 3], -1],
        [[5, 1], -1],
    ]) {
        assert.equal(
            zCompetitiveResult.safeParse({ ...fixture, scores, winnerTeam }).success,
            false,
        );
    }
    const long = await calculateWHR(
        Array.from({ length: 10001 }, () => ({ ...fixture, scores: [5, 0] })),
    );
    assert.ok(long[0].rating > 1500);
    assert.equal(long[1].rating, 0);
    assert.equal(long[0].games, 10001);
});

test(
    "1. repeated import, non-destructive exclusions, permanent replay, corrections, indirect deltas and rollback",
    { skip: !url },
    () =>
        isolated(async (db, p, write) => {
            await p.query(`INSERT INTO competitive_seasons (id,name) VALUES (-1,'Preview'),(2,'Season 2'),(3,'Demo season');
       INSERT INTO competitive_matches(season_id,reference,request_id,played_on,teams,slugs,scores,winner_team,note,submitted_by,voided_at)
       SELECT s,ref,ref,'2025-01-01','[["a"],["b"]]','[["alice"],["bob"]]',score::jsonb,win,'','staff',CASE WHEN ref='void' THEN now() END
       FROM (VALUES(1,'one','[5,1]',0),(2,'two','[7,6]',0),(-1,'three','[7,6]',0),(2,'void','[5,1]',0),(1,'conflict','[4,1]',1),
       (3,'practise','[5,3]',0),(2,'test-8','[5,4]',0),(2,'tie','[2,2]',-1)) AS t(s,ref,score,win)`);
            const before = (
                await p.query("select * from competitive_matches order by id")
            ).rows;
            const summary = await write((tx) => bootstrap(tx));
            assert.deepEqual(summary, {
                imported: 2,
                excluded: 4,
                flagged: 2,
                players: 2,
                voided: 1,
                demoOrTest: 3,
            });
            assert.deepEqual(await write((tx) => bootstrap(tx)), summary);
            assert.equal((await p.query("select * from mmr_events")).rowCount, 1);
            assert.deepEqual(
                (await p.query("select * from competitive_matches order by id")).rows,
                before,
            );
            const input = game("tournament", "bob", "carol");
            const add = () => write((tx) => record(tx, season, now, input));
            const [one, two] = await Promise.all([add(), add()]);
            assert.equal(one.id, two.id);
            assert.notEqual(one.duplicate, two.duplicate);
            const log = (await write((tx) => historyFor(tx, "a"))) as {
                direct: boolean;
                change: number;
            }[];
            assert.equal(log[0].direct, false);
            assert.notEqual(log[0].change, 0);
            await assert.rejects(
                write((tx) =>
                    record(tx, season, now, { ...game(), reference: input.reference }),
                ),
            );
            await assert.rejects(
                write((tx) =>
                    record(
                        tx,
                        season,
                        now,
                        { ...game(), winnerTeam: 1 },
                        { replacesMatchId: one.id },
                    ),
                ),
            );
            assert.equal(
                (
                    await p.query(
                        "select voided_at from competitive_matches where id=$1",
                        [one.id],
                    )
                ).rows[0].voided_at,
                null,
            );
            const fixed = await write((tx) =>
                record(
                    tx,
                    season,
                    now,
                    {
                        ...game("tournament", "bob", "carol"),
                        scores: [2, 5],
                        winnerTeam: 1,
                    },
                    { replacesMatchId: one.id },
                ),
            );
            const undo = () =>
                write((tx) =>
                    voidResult(tx, {
                        matchId: fixed.id,
                        reason: "bad result",
                        executorId: actor,
                    }),
                );
            await undo();
            await undo();
            assert.deepEqual(
                (await p.query("select games,rating from mmr_players where user_id='c'"))
                    .rows,
                [{ games: 0, rating: 750 }],
            );
            assert.equal((await p.query("select * from mmr_events")).rowCount, 4);
            assert.equal(
                (await p.query("select games from mmr_players where user_id='a'")).rows[0]
                    .games,
                2,
            );
            console.log("Import fixture", summary);
        }),
);

test(
    "1. more than 10,000 real rows can be migrated and followed by a fresh result",
    { skip: !url },
    () =>
        isolated(async (_, p, write) => {
            await p.query(`INSERT INTO competitive_matches(season_id,reference,request_id,played_on,teams,slugs,scores,note,submitted_by)
       SELECT 1,'room-'||i,i::text,'2025-01-01','[["a"],["b"]]','[["alice"],["bob"]]','[5,2]','','staff'
       FROM generate_series(1,10001) i`);
            const imported = await write((tx) => bootstrap(tx));
            assert.equal(imported.imported, 10001);
            await write((tx) =>
                record(tx, season, now, game("tournament", "alice", "bob")),
            );
            assert.equal(
                (await p.query("SELECT games FROM mmr_players WHERE user_id='a'")).rows[0]
                    .games,
                10002,
            );
        }),
);

import { qualification, standings } from "../src/api/competitive/qualification";

test(
    "Clan wars reject 1v1, accept 2v2, and leave Ranked 1v1 available",
    { skip: !url },
    () =>
        isolated(async (_, p, write) => {
            await write((tx) => bootstrap(tx));
            const input = game("clan_war");
            await assert.rejects(
                write((tx) =>
                    record(tx, season, now, { ...input, teams: [["alice"], ["bob"]] }),
                ),
                /2v2 minimum/,
            );
            assert.equal(
                (await p.query("select * from competitive_matches")).rowCount,
                0,
            );
            const saved = await write((tx) => record(tx, season, now, input));
            // An omitted type on a correction must not bypass the server rule.
            await assert.rejects(
                write((tx) =>
                    record(
                        tx,
                        season,
                        now,
                        { ...game(), kind: undefined, teams: [["alice"], ["bob"]] },
                        { replacesMatchId: saved.id },
                    ),
                ),
                /2v2 minimum/,
            );
            await write((tx) => record(tx, season, now, game("ranked")));
            assert.equal(
                (
                    await p.query(
                        "select * from competitive_matches where voided_at is null",
                    )
                ).rowCount,
                2,
            );
        }),
);
test(
    "2. five new Ranked games per season, inactivity at 14 days, one-match reactivation, void and ban",
    { skip: !url },
    () =>
        isolated(async (_, p, write) => {
            await write((tx) => bootstrap(tx));
            const play = (kind: OfficialKind, days: number) =>
                write((tx) =>
                    record(tx, season, now, game(kind, "alice", "bob", ago(days))),
                );
            const status = () => write((tx) => qualification(tx, season, "a", now));
            const board = (at = now) => write((tx) => standings(tx, season, at));
            for (const kind of ["clan_war", "tournament", "tournament"] as const)
                await play(kind, 20);
            for (let i = 0; i < 4; i++)
                await play(i === 0 ? "rated_scrim" : "ranked", 19 - i);
            assert.equal((await status()).placements, 4);
            assert.deepEqual(await board(), []);
            const fifth = await play("ranked", 14);
            assert.equal((await board(new Date(+now - 1))).length, 2);
            assert.equal((await status()).qualified, true);
            assert.equal((await status()).inactive, true);
            assert.deepEqual(await board(), []);
            const rating = async () =>
                (await p.query("SELECT rating FROM mmr_players where user_id='a'"))
                    .rows[0].rating;
            const inactive = await rating();
            await play("tournament", 1);
            assert.notEqual(await rating(), inactive);
            assert.deepEqual(await board(), []);
            const returned = await play("ranked", 0);
            assert.equal((await board())[0].games, 6);
            assert.equal((await board())[0].stats.wins, 6);
            assert.equal((await status()).ranked, true);
            assert.equal((await status()).placements, 5);
            assert.equal(
                (await p.query("select games from mmr_players where user_id='a'")).rows[0]
                    .games,
                10,
            );
            await p.query("UPDATE users SET banned=true WHERE id='a'");
            assert.deepEqual(
                (await board()).map((u) => u.userId),
                ["b"],
            );
            await p.query("UPDATE users SET banned=false WHERE id='a'");
            for (const m of [returned, fifth]) {
                await write((tx) =>
                    voidResult(tx, {
                        executorId: actor,
                        reason: "correction",
                        matchId: m.id,
                    }),
                );
                assert.deepEqual(await board(), []);
            }
            assert.equal((await status()).placements, 4);
            assert.equal(
                (await status()).lastRankedAt?.toISOString(),
                ago(16).toISOString(),
            );
            await assert.rejects(
                write((tx) =>
                    record(tx, season, now, game("ranked", "alice", "bob", ago(95))),
                ),
            );
        }),
);

import {
    balance,
    inspectSession,
    sessionAction,
    sessionRequest,
} from "../src/api/competitive/sessions";

test("3. exhaustive optimal splits, fair sides, immutable input", () => {
    const players = [100, 200, 300, 400, 500, 600, 700, 800].map((rating, i) => ({
        rating,
        id: String(i),
    }));
    const left = balance(players, () => 0);
    const right = balance(players, (n) => n - 1);
    assert.deepEqual(left.totals, [1800, 1800]);
    assert.deepEqual(right.totals, [1800, 1800]);
    assert.notDeepEqual(left.teams, right.teams);
    assert.equal(new Set(left.teams.flat()).size, 8);
    assert.throws(() => balance(players.slice(0, 3)));
    assert.throws(() => balance([players[0], players[0]]));
});
test(
    "3. session roster, substitution, bans, retry, disconnect, atomic manual result, cancellation and close",
    { skip: !url },
    () =>
        isolated(async (_, p, write) => {
            await write((tx) => bootstrap(tx));
            await write((tx) => record(tx, season, now, game("clan_war")));
            const req = (q: object) =>
                sessionRequest.parse({
                    requestId: randomUUID(),
                    executorId: actor,
                    ...q,
                });
            const create = req({ action: "create", name: "Evening", size: 2 });
            const room = await write((tx) => sessionAction(tx, season, now, create));
            assert.deepEqual(
                await write((tx) => sessionAction(tx, season, now, create)),
                room,
            );
            const sessionId = room.session.id;
            let version = 0;
            async function act(action: string, input: object = {}) {
                const request = req({ action, sessionId, version, ...input });
                const response = await write((tx) =>
                    sessionAction(tx, season, now, request),
                );
                version = response.session.version;
                return response;
            }
            await p.query("UPDATE users SET banned=true WHERE id='e'");
            await assert.rejects(act("join", { players: ["alice", "eve"] }));
            await assert.rejects(act("join", { players: ["alice", "alice"] }));
            const joined = await act("join", {
                players: ["alice", "bob", "carol", "frank"],
            });
            assert.equal(joined.players.length, 4);
            assert.ok(joined.players.find((p) => p.slug === "alice")!.rating > 750);
            assert.equal(joined.players.find((p) => p.slug === "carol")!.rating, 750);
            await assert.rejects(act("start", { version: 0 }));
            await act("substitute", { player: "frank", replacement: "dan" });
            const start = await act("start");
            const round = start.round!;
            assert.ok(round.slugs.flat().includes("dan"));
            assert.equal(
                (await p.query("select * from competitive_matches")).rowCount,
                1,
            );
            await assert.rejects(act("leave", { player: "alice" }));
            await act("disconnect", { player: "dan" });
            const input = {
                ...game("ranked", "alice", "bob", now),
                teams: round.slugs,
                roundId: round.id,
            };
            await assert.rejects(write((tx) => record(tx, season, now, input)));
            await act("reconnect", { player: "dan" });
            await assert.rejects(
                write((tx) => record(tx, season, now, { ...input, roundId: undefined })),
            );
            await assert.rejects(
                write((tx) =>
                    record(tx, season, now, {
                        ...input,
                        teams: round.slugs.slice().reverse(),
                    }),
                ),
            );
            await write((tx) => record(tx, season, now, input));
            await assert.rejects(
                write((tx) =>
                    record(tx, season, now, {
                        ...input,
                        requestId: randomUUID(),
                        reference: randomUUID(),
                    }),
                ),
            );
            version = (await write((tx) => inspectSession(tx, sessionId))).session
                .version;
            await act("start");
            await act("cancel", { reason: "unresolved disconnect" });
            await act("leave", { player: "dan" });
            await act("close");
            assert.equal((await p.query("select * from ranked_seats")).rowCount, 0);
            assert.equal(
                (await p.query("select * from competitive_matches")).rowCount,
                2,
            );
            await assert.rejects(act("start"));
            await assert.rejects(
                write((tx) =>
                    sessionAction(tx, { ...season, mode: "clan" }, now, create),
                ),
            );
        }),
);

import { board } from "../src/api/competitive/board";
import { active, initialize, transition } from "../src/api/competitive/seasons";

test(
    "4. freeze original standings, alternate seasons, suppress live ratings, reset placements, preserve lifetime MMR",
    { skip: !url },
    () =>
        isolated(async (_, p, write) => {
            await p.query(
                `UPDATE competitive_seasons SET ratings='[{"userId":"a","rating":5100,"games":6}]'`,
            );
            const init = () => write((tx) => initialize(tx, ago(30), "ranked", "Winter"));
            const initial = await init();
            assert.equal((await init()).alreadyApplied, true);
            const current = () => write((tx) => active(tx));
            const s = await current();
            assert.equal(initial.season.id, s.id);
            assert.equal((await write((tx) => board(tx, 1))).players[0].rating, 5100);
            const result: { id: string }[] = [];
            for (let i = 0; i < 5; i++)
                result.push(
                    await write((tx) =>
                        record(tx, s, ago(5), game("ranked", "alice", "bob", ago(8))),
                    ),
                );
            const before = await write((tx) => board(tx));
            assert.equal(before.players.length, 2);
            assert.equal(before.matches[0].kindLabel, "Ranked Session");
            const close = {
                name: "Clans",
                mode: "clan" as const,
                executorId: actor,
                requestId: randomUUID(),
                previousId: s.id,
            };
            const [first, second] = await Promise.all(
                [1, 2].map(() => write((tx) => transition(tx, ago(4), close))),
            );
            assert.equal(first.id, second.id);
            const clan = await current();
            await assert.rejects(
                write((tx) =>
                    transition(tx, ago(3), { ...close, requestId: randomUUID() }),
                ),
            );
            assert.deepEqual((await write((tx) => board(tx))).players, []);
            assert.equal(
                (await write((tx) => qualification(tx, clan, "a", now))).ranked,
                false,
            );
            const rating = async () =>
                (await p.query("select rating from mmr_players where user_id='a'"))
                    .rows[0].rating;
            const old = await rating();
            await write((tx) =>
                record(tx, clan, now, game("clan_war", "bob", "alice", ago(3))),
            );
            assert.notEqual(await rating(), old);
            const hidden = await write((tx) => board(tx));
            assert.equal(JSON.stringify(hidden).includes('"rating"'), false);
            assert.equal(hidden.matches[0].kindLabel, "Clan War");
            const beforeScrim = await rating();
            const lastBefore = (
                await p.query(
                    "SELECT last_ranked_at,games FROM mmr_players WHERE user_id='a'",
                )
            ).rows[0];
            const sessionInput = game("ranked", "bob", "alice", ago(3));
            const submitted = await write((tx) => record(tx, clan, now, sessionInput));
            const retry = await write((tx) =>
                record(tx, clan, now, { ...sessionInput, kind: "rated_scrim" }),
            );
            assert.equal(retry.id, submitted.id);
            assert.equal(retry.duplicate, true);
            assert.notEqual(await rating(), beforeScrim);
            const lastAfter = (
                await p.query(
                    "SELECT last_ranked_at,games FROM mmr_players WHERE user_id='a'",
                )
            ).rows[0];
            assert.deepEqual(lastAfter.last_ranked_at, lastBefore.last_ranked_at);
            assert.equal(lastAfter.games, lastBefore.games + 1);
            assert.equal(
                (await write((tx) => qualification(tx, clan, "a", now))).placements,
                0,
            );
            const clanBoard = await write((tx) => board(tx));
            assert.deepEqual(clanBoard.players, []);
            assert.ok(
                clanBoard.matches.some(
                    (m) =>
                        m.id === submitted.id &&
                        m.kindLabel === "Ranked Session" &&
                        m.kind === "ranked",
                ),
            );
            const carried = await rating();
            await write((tx) =>
                transition(tx, ago(2), {
                    ...close,
                    requestId: randomUUID(),
                    previousId: clan.id,
                    mode: "ranked",
                    name: "Spring",
                }),
            );
            const newSeason = await current();
            assert.equal(
                (await write((tx) => qualification(tx, newSeason, "a", now))).placements,
                0,
            );
            assert.equal(await rating(), carried);
            assert.deepEqual((await write((tx) => board(tx))).players, []);
            await write((tx) =>
                voidResult(tx, {
                    executorId: actor,
                    reason: "wrong score",
                    matchId: result[0].id,
                }),
            );
            assert.deepEqual(
                (await write((tx) => board(tx, s.id))).players,
                before.players,
            );
            assert.equal(
                (await p.query("SELECT games FROM mmr_players WHERE user_id='a'")).rows[0]
                    .games,
                6,
            );
            assert.equal((await write((tx) => board(tx, 1))).players[0].rating, 5100);
        }),
);

import { settleDays } from "../src/api/competitive/rewards";

async function eligible(p: pg.Pool, start: Date, cutoff: Date) {
    await p.query(
        "UPDATE competitive_seasons SET mode='ranked',created_at=$1 WHERE id=1",
        [start],
    );
    await p.query(`INSERT INTO mmr_players(user_id,rating,games,stats)
        SELECT id,1200-ascii(id),5,'{}' FROM users;
        UPDATE users SET banned=true WHERE id='a';`);
    await p.query(
        `INSERT INTO ranked_players(season_id,user_id,games,last_ranked_at,stats)
       SELECT 1,id,CASE WHEN id='b' THEN 4 ELSE 5 END,CASE WHEN id='c' THEN $1::timestamptz-interval '336 hours'
         ELSE $1::timestamptz-interval '30 minutes' END,'{}' FROM users`,
        [cutoff],
    );
}
test(
    "5. eligibility, midnight Central, concurrency, rollback, final payouts and no Clan payouts",
    { skip: !url },
    () =>
        isolated(async (_, p, write) => {
            const cutoff = new Date("2026-12-20T06:00:00Z");
            const start = new Date(+cutoff - 3600000);
            await eligible(p, start, cutoff);
            const run = (at: Date) =>
                write(async (tx) => settleDays(tx, await active(tx), at));
            assert.equal(await run(new Date(+cutoff - 1)), 0);
            await p.query("UPDATE users SET gp_balance=2147483647 WHERE id='e'");
            await assert.rejects(run(cutoff));
            assert.equal((await p.query("select * from ranked_reward_runs")).rowCount, 0);
            assert.equal(
                (await p.query("select gp_balance from users where id='d'")).rows[0]
                    .gp_balance,
                0,
            );
            await p.query("UPDATE users SET gp_balance=0");
            const jobs = await Promise.all([run(cutoff), run(cutoff), run(cutoff)]);
            assert.equal(
                jobs.reduce((a, b) => a + b),
                1,
            );
            const gp = async () =>
                (
                    await p.query(
                        "SELECT id,gp_balance FROM users WHERE gp_balance<>0 ORDER BY id",
                    )
                ).rows.map((r) => [r.id, r.gp_balance]);
            assert.deepEqual(await gp(), [
                ["d", 200],
                ["e", 100],
                ["f", 50],
            ]);
            const close = {
                previousId: 1,
                name: "Clan",
                mode: "clan" as const,
                requestId: randomUUID(),
                executorId: actor,
            };
            const closeAt = new Date(+cutoff + 1000);
            await Promise.all(
                [1, 2].map(() => write((tx) => transition(tx, closeAt, close))),
            );
            assert.deepEqual(await gp(), [
                ["d", 5200],
                ["e", 2600],
                ["f", 1050],
            ]);
            assert.equal(await run(new Date(+cutoff + 3 * day)), 0);
            assert.equal((await p.query("select * from ranked_rewards")).rowCount, 6);
            const archive = (
                await p.query("SELECT standings FROM ranked_archives WHERE season_id=1")
            ).rows[0].standings;
            assert.deepEqual(
                archive.slice(0, 3).map((r: { slug: string }) => r.slug),
                ["dan", "eve", "frank"],
            );
        }),
);
test("5. restart catches up once across 23-hour and 25-hour local days", {
    skip: !url,
}, async () => {
    for (const [begin, end, hours] of [
        ["2026-03-07T18:00Z", "2026-03-09T05:00Z", 23],
        ["2026-10-31T18:00Z", "2026-11-02T06:00Z", 25],
    ] as const) {
        await isolated(async (_, p, write) => {
            await eligible(p, new Date(begin), new Date(begin));
            const run = () =>
                write(async (tx) => settleDays(tx, await active(tx), new Date(end)));
            assert.equal(await run(), 2);
            assert.equal(await run(), 0);
            const r = (
                await p.query("SELECT cutoff FROM ranked_reward_runs ORDER BY cutoff")
            ).rows;
            assert.equal((r[1].cutoff - r[0].cutoff) / 3600000, hours);
            assert.equal((await p.query("select * from ranked_rewards")).rowCount, 6);
        });
    }
});

import { jointWHR } from "../src/api/competitive/jointWHR";

test("1. joint solver agrees with the original WHR for scored teams, dates and ordered finishes", async () => {
    const fixtures = [
        { teams: [["a"], ["b"]], scores: [10, 7], playedOn: "2026-08-01" },
        { teams: [["b"], ["c"]], scores: [10, 2], playedOn: "2026-08-10" },
        { teams: [["a"], ["c"]], scores: [3, 10], playedOn: "2026-08-20" },
        {
            teams: [
                ["a", "c"],
                ["b", "d"],
            ],
            scores: [0, 6],
            playedOn: "2026-08-23",
        },
        { teams: [["b"], ["a"], ["c"]], playedOn: "2026-08-31" },
    ];
    type D = { day: number; r: number };
    for (const set of [fixtures.slice(0, 3), fixtures]) {
        const nodes = new Map<string, Map<number, D>>();
        const observations = set.map((g) => ({
            scores: g.scores,
            repetitions: 1,
            teams: g.teams.map((t) =>
                t.map((id) => {
                    const days = nodes.get(id) ?? new Map<number, D>();
                    nodes.set(id, days);
                    const day = Date.parse(g.playedOn) / 86400000;
                    const node = days.get(day) ?? { day, r: 0 };
                    days.set(day, node);
                    return node;
                }),
            ),
        }));
        await jointWHR(
            [...nodes.values()].map((t) => ({ days: [...t.values()] })),
            observations,
            2,
            0.0215,
        );
        for (const { userId, rating } of await calculateWHR(set)) {
            const joint = 750 + 150 * [...nodes.get(userId)!.values()].at(-1)!.r;
            assert.ok(Math.abs(joint - rating) < 0.001, `${joint} versus ${rating}`);
        }
    }
});
test("1. heavily repeated 2v2 with an occasional substitution still converges", async () => {
    for (const shape of ["rare", "regular"]) {
        const games = Array.from({ length: 10001 }, (_, i) => ({
            teams: (shape === "rare" ? i === 0 : i % 3 !== 0)
                ? [
                      ["a", "b"],
                      ["c", "d"],
                  ]
                : [
                      ["a", "c"],
                      ["b", "d"],
                  ],
            playedOn: iso(new Date(Date.UTC(2025, 0, 1 + (i % 300)))),
            scores: i % 4 ? [5, i % 5] : [i % 5, 5],
        }));
        const list = await calculateWHR(games);
        assert.equal(list.length, 4);
        assert.ok(
            list.every(
                (p) => p.games === 10001 && p.rating >= 0 && Number.isFinite(p.rating),
            ),
        );
    }
});

test(
    "1 + 4. staff can correct a quarantined result, preserving archived ranks and original scores",
    { skip: !url },
    () =>
        isolated(async (_, p, write) => {
            await p.query(`INSERT INTO competitive_matches(season_id,reference,request_id,played_on,teams,slugs,scores,winner_team,note,submitted_by)
        VALUES(1,'old','1234','2025-12-01','[["a"],["b"]]','[["alice"],["bob"]]','[5,2]',1,'','staff')`);
            const first = await write((tx) => initialize(tx, now, "clan", "Clans"));
            assert.equal(first.summary.flagged, 1);
            const [quarantined] = (await p.query("select match_id from mmr_review")).rows;
            const s = await write((tx) => active(tx));
            const fix = {
                ...game("tournament", "alice", "bob", new Date("2025-12-01T04:00:00Z")),
                scores: [5, 2],
            };
            const saved = await write((tx) =>
                record(tx, s, now, fix, {
                    seasonId: 1,
                    replacesMatchId: quarantined.match_id,
                }),
            );
            assert.equal(
                (await p.query("SELECT count(*)::int n FROM mmr_players")).rows[0].n,
                2,
            );
            const old = (
                await p.query(
                    "SELECT scores,winner_team,voided_at FROM competitive_matches WHERE id=$1",
                    [quarantined.match_id],
                )
            ).rows[0];
            assert.deepEqual(old.scores, [5, 2]);
            assert.equal(old.winner_team, 1);
            assert.ok(old.voided_at);
            assert.equal((await write((tx) => board(tx, 1))).matches[0].id, saved.id);
            assert.equal(
                (await write((tx) => qualification(tx, s, "a", now))).placements,
                0,
            );
            await assert.rejects(
                write((tx) =>
                    record(
                        tx,
                        s,
                        now,
                        { ...fix, scores: [3, 2] },
                        { seasonId: 1, replacesMatchId: quarantined.match_id },
                    ),
                ),
            );
        }),
);

test(
    "3 + 4. season rollover waits for an open round and clears seats after cancellation",
    { skip: !url },
    () =>
        isolated(async (_, p, write) => {
            await write((tx) => initialize(tx, ago(1), "ranked", "Ranked"));
            const s = await write((tx) => active(tx));
            const cmd = (q: object) =>
                write((tx) =>
                    sessionAction(
                        tx,
                        s,
                        now,
                        sessionRequest.parse({
                            ...q,
                            requestId: randomUUID(),
                            executorId: actor,
                        }),
                    ),
                );
            const sessionId = (await cmd({ action: "create", size: 1, name: "North" }))
                .session.id;
            await cmd({
                action: "join",
                version: 0,
                sessionId,
                players: ["alice", "bob"],
            });
            await cmd({ action: "start", sessionId, version: 1 });
            const rotate = () =>
                write((tx) =>
                    transition(tx, now, {
                        requestId: randomUUID(),
                        previousId: s.id,
                        executorId: actor,
                        name: "Clans",
                        mode: "clan",
                    }),
                );
            await assert.rejects(rotate());
            await cmd({
                action: "cancel",
                sessionId,
                version: 2,
                reason: "Staff called off the round",
            });
            await rotate();
            assert.equal((await p.query("SELECT * FROM ranked_seats")).rowCount, 0);
            assert.equal((await p.query("SELECT * FROM ranked_rewards")).rowCount, 0);
        }),
);
