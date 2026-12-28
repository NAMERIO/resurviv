import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setTimeout as delay, setImmediate as flush } from "node:timers/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import {
    PrivateLobbyMiniGameIds,
    privateLobbyAllowsMmrShuffle,
    privateLobbyShowsMmr,
} from "../../shared/defs/miniGame";
import {
    LobbyMmrRefresh,
    type LobbyMmrSnapshot,
    lobbyMmrValue,
    notifyLobbyMmrSeasonChange,
    onLobbyMmrSeasonChange,
    readLobbyMmr,
    readLobbyShuffleRatings,
} from "../src/api/competitive/lobbyMmr";
import type * as schema from "../src/api/db/schema";

test("only two-team private Deathmatch with 1, 2, or 4 slots per team", () => {
    for (const arena of [false, true])
        for (const mode of PrivateLobbyMiniGameIds)
            for (const count of [1, 2, 3, 4, 15])
                for (const size of [1, 2, 3, 4, 5, 8]) {
                    assert.equal(
                        privateLobbyAllowsMmrShuffle(arena, mode, count, size),
                        arena && mode === "pvp" && count === 2 && [2, 4].includes(size),
                    );
                    assert.equal(
                        privateLobbyShowsMmr(arena, mode, count, size),
                        arena &&
                            mode === "pvp" &&
                            count === 2 &&
                            [1, 2, 4].includes(size),
                    );
                }
});

test("hidden, unranked, zero MMR and spectators serialize separately", () => {
    const map = new Map<string, number | null>([
        ["a", 0],
        ["b", null],
        ["c", 785],
    ]);
    assert.equal(lobbyMmrValue(null, "a", true), undefined);
    assert.equal(lobbyMmrValue(map, "c", false), undefined);
    assert.equal(lobbyMmrValue(map, "a", true), 0);
    assert.equal(lobbyMmrValue(map, "b", true), null);
    assert.equal(lobbyMmrValue(map, "c", true), 785);
    assert.equal(lobbyMmrValue(map, "missing", true), null);
    assert.equal(JSON.stringify({ lobbyMmr: lobbyMmrValue(null, "a", true) }), "{}");
});

test("old requests cannot publish after switching mode or replacing players", async () => {
    let occupants: string[] | null = ["a"];
    const pending: ((snapshot: LobbyMmrSnapshot) => void)[] = [];
    const sent: LobbyMmrSnapshot[] = [];
    const ctl = new LobbyMmrRefresh(
        () => occupants,
        () => new Promise((resolve) => pending.push(resolve)),
        (snapshot) => sent.push(snapshot),
    );
    ctl.stateChanged();
    assert.deepEqual(sent, [null]);
    await flush();
    occupants = ["b"];
    ctl.stateChanged();
    pending.shift()!(new Map([["a", 785]]));
    await flush();
    assert.deepEqual(sent, [null, null]);
    pending.shift()!(new Map([["b", 900]]));
    await flush();
    assert.deepEqual(sent.at(-1), new Map([["b", 900]]));
    ctl.stateChanged();
    await flush();
    occupants = null;
    ctl.stateChanged();
    pending.shift()!(new Map([["b", 900]]));
    await flush();
    assert.equal(sent.at(-1), null);
    assert.equal(pending.length, 0);
});

test("idle refresh updates changed ratings, suppresses identical results, fails closed", async () => {
    let next: LobbyMmrSnapshot = new Map([["a", 750]]);
    let fail = false;
    const sent: LobbyMmrSnapshot[] = [];
    const ctl = new LobbyMmrRefresh(
        () => ["a"],
        () =>
            fail
                ? Promise.reject(new Error("database unavailable"))
                : Promise.resolve(next),
        (snapshot) => sent.push(snapshot),
        0,
    );
    ctl.stateChanged();
    await flush();
    assert.deepEqual(sent, [null, next]);
    ctl.poll(Date.now());
    await flush();
    assert.equal(sent.length, 2);
    next = new Map([["a", 822]]);
    ctl.poll(Date.now());
    await flush();
    assert.deepEqual(sent.at(-1), next);
    fail = true;
    ctl.poll(Date.now());
    await flush();
    assert.equal(sent.at(-1), null);
});

test("a timed-out lookup cannot resurrect hidden ratings", async () => {
    let resolve: ((snapshot: LobbyMmrSnapshot) => void) | undefined;
    const sent: LobbyMmrSnapshot[] = [];
    const ctl = new LobbyMmrRefresh(
        () => ["a"],
        () =>
            new Promise((done) => {
                resolve = done;
            }),
        (snapshot) => sent.push(snapshot),
        0,
        5,
    );
    ctl.stateChanged();
    await delay(20);
    resolve!(new Map([["a", 999]]));
    await flush();
    assert.deepEqual(sent, [null]);
});

test("a season notification clears state and isolates failing listeners", () => {
    let calls = 0;
    const a = onLobbyMmrSeasonChange(() => {
        throw new Error("closed lobby");
    });
    const b = onLobbyMmrSeasonChange(() => calls++);
    try {
        notifyLobbyMmrSeasonChange();
        assert.equal(calls, 1);
    } finally {
        a();
        b();
    }
});

test("PostgreSQL: lifetime rating, placement, inactivity, bans, zero, outside top 15, and Clan privacy", async (t) => {
    const url = process.env.RANKED_TEST_URL;
    if (!url) {
        t.skip("Set RANKED_TEST_URL to a disposable local database.");
        return;
    }
    const address = new URL(url);
    assert.ok(
        ["127.0.0.1", "localhost", "[::1]"].includes(address.hostname) && !address.search,
    );
    const name = `lobby_mmr_${randomUUID().replaceAll("-", "")}`;
    const pool = new pg.Pool({
        connectionString: url,
        options: `-c search_path=${name}`,
    });
    const now = new Date();
    try {
        await pool.query(`CREATE SCHEMA ${name}`);
        await pool.query(`
            CREATE TABLE users(id text PRIMARY KEY, slug text UNIQUE NOT NULL,
                username text NOT NULL DEFAULT '', banned boolean NOT NULL DEFAULT false,
                loadout json NOT NULL DEFAULT '{}', gp_balance int NOT NULL DEFAULT 0);
            INSERT INTO users(id, slug) SELECT 'p'||g, 'p'||g FROM generate_series(1,25) g;
            UPDATE users SET banned=true WHERE id='p6';`);
        for (const migration of [
            "0040_competitive_whr",
            "0041_competitive_winner",
            "0050_ranked_mmr",
        ]) {
            await pool.query(
                readFileSync(
                    new URL(`../src/api/db/drizzle/${migration}.sql`, import.meta.url),
                    "utf8",
                ),
            );
        }
        const db = drizzle<typeof schema>(pool);
        const start = new Date(+now - 30 * 86400000);
        const {
            rows: [season],
        } = await pool.query(
            "INSERT INTO competitive_seasons(name,mode,created_at) VALUES ('Ranked','ranked',$1) RETURNING id",
            [start],
        );
        await pool.query(`
            INSERT INTO mmr_players(user_id,rating,games,stats)
            SELECT id, CASE id WHEN 'p1' THEN 784.8 WHEN 'p2' THEN 0 ELSE 950 END, 8, '{}' FROM users WHERE id <> 'p9';`);
        await pool.query(
            `
            INSERT INTO ranked_players(season_id,user_id,games,last_ranked_at,stats)
            SELECT $1,id,CASE id WHEN 'p3' THEN 4 ELSE 5 END,
                CASE id WHEN 'p4' THEN $2::timestamptz - interval '336 hours'
                        WHEN 'p5' THEN $2::timestamptz + interval '1 second'
                        WHEN 'p7' THEN $2::timestamptz - interval '335 hours 59 minutes 59 seconds'
                        ELSE $2::timestamptz END,
                '{}' FROM users WHERE id <> 'p8';`,
            [season.id, now],
        );
        const get = () =>
            db.transaction((tx) =>
                readLobbyMmr(
                    tx,
                    ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "missing"],
                    now,
                ),
            );
        assert.deepEqual(
            await get(),
            new Map([
                ["p1", 785],
                ["p2", 0],
                ["p3", null],
                ["p4", null],
                ["p5", null],
                ["p6", null],
                ["p7", 950],
                ["p8", null],
                ["missing", null],
            ]),
        );
        const getShuffleRatings = () =>
            db.transaction((tx) =>
                readLobbyShuffleRatings(
                    tx,
                    ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9", "missing"],
                    now,
                ),
            );
        // Qualification controls display, not the lifetime rating used for team balancing.
        assert.deepEqual(
            await getShuffleRatings(),
            new Map([
                ["p1", 784.8],
                ["p2", 0],
                ["p3", 950],
                ["p4", 950],
                ["p5", 950],
                ["p7", 950],
                ["p8", 950],
            ]),
        );
        assert.deepEqual(
            await db.transaction((tx) => readLobbyShuffleRatings(tx, [], now)),
            new Map(),
        );
        assert.deepEqual(
            await db.transaction((tx) => readLobbyMmr(tx, [], now)),
            new Map(),
        );
        await pool.query("UPDATE competitive_seasons SET ended_at=$1 WHERE id=$2", [
            now,
            season.id,
        ]);
        await pool.query(
            "INSERT INTO competitive_seasons(name,mode,created_at) VALUES ('Clan','clan',$1)",
            [now],
        );
        assert.equal(await get(), null);
        assert.equal(await getShuffleRatings(), null);
        assert.equal(
            await db.transaction((tx) => readLobbyShuffleRatings(tx, [], now)),
            null,
        );
    } finally {
        try {
            await pool.query(`DROP SCHEMA IF EXISTS ${name} CASCADE`);
        } finally {
            await pool.end();
        }
    }
});
