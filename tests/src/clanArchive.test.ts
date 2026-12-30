import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { ClanConstants } from "../../shared/types/clan";

const connectionString = process.env.WHR_TEST_DATABASE_URL;
const requireServer = createRequire(
    new URL("../../server/package.json", import.meta.url),
);
let pool: any;
let testDb: any;
let actor = "owner";

vi.mock("../../server/src/config", () => ({
    Config: { regions: { na: {} }, database: { enabled: true } },
}));
vi.mock("../../server/src/api/apiServer", () => ({
    server: { notifyUsersSocialEvent: vi.fn() },
}));
vi.mock("../../server/src/utils/serverHelpers", () => ({
    checkForBadWords: () => false,
    validateUserName: (name: string) => ({ validName: name, originalWasInvalid: false }),
}));
vi.mock("../../server/src/api/auth/middleware", () => ({
    databaseEnabledMiddleware: (_c: any, next: any) => next(),
    rateLimitMiddleware: () => (_c: any, next: any) => next(),
    authMiddleware: (c: any, next: any) => {
        c.set("user", { id: actor, username: actor });
        return next();
    },
    validateParams: (schema: any) => async (c: any, next: any) => {
        const result = schema.safeParse(await c.req.json());
        if (!result.success) return c.json({ error: "Invalid params" }, 400);
        c.req.addValidatedData("json", result.data);
        return next();
    },
}));
vi.mock("../../server/src/api/db", () => ({
    get db() {
        return testDb;
    },
}));

const current = ClanConstants.CurrentSeason;
const past = current - 1;

describe.skipIf(!connectionString)("deleted clans keep their past seasons", () => {
    const name = `clan_archive_${randomUUID().replaceAll("-", "")}`;
    const clanId = randomUUID();
    const idleId = randomUUID();
    let router: typeof import("../../server/src/api/routes/clan/ClanRouter").ClanRouter;
    let activity: typeof import("../../server/src/api/clanActivity");
    const migration = (file: string) =>
        readFileSync(
            new URL(`../../server/src/api/db/drizzle/${file}.sql`, import.meta.url),
            "utf8",
        );
    const post = async (path: string, body: object = {}) =>
        (
            await router.request(path, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            })
        ).json() as Promise<any>;
    const board = async (season: number) =>
        (await post("/leaderboard", { type: "cgp", season })).entries.map((e: any) => ({
            id: e.clan.id,
            kills: e.clan.totalKills,
            wars: e.clan.clanWarCgp,
            members: e.clan.memberCount,
        }));

    beforeAll(async () => {
        const { Pool } = requireServer("pg");
        pool = new Pool({ connectionString, options: `-c search_path=${name}` });
        await pool.query(`CREATE SCHEMA ${name}`);
        await pool.query(`
            CREATE TABLE users(id text PRIMARY KEY,slug text,username text,loadout json DEFAULT '{}',gp_balance integer DEFAULT 0,shop_banned boolean DEFAULT false);
            CREATE TABLE match_data(user_id text,game_id uuid);
            CREATE TABLE clans(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL,slug text NOT NULL,icon text NOT NULL,
                tag_color text NOT NULL DEFAULT '',region text NOT NULL DEFAULT '',font text NOT NULL DEFAULT 'default',bold boolean NOT NULL DEFAULT true,
                discord_invite_url text NOT NULL DEFAULT '',is_locked boolean NOT NULL DEFAULT false,owner_id text NOT NULL REFERENCES users ON DELETE CASCADE,
                created_at timestamptz NOT NULL DEFAULT now(),CONSTRAINT clans_name_unique UNIQUE(name),CONSTRAINT clans_slug_unique UNIQUE(slug));
            CREATE TABLE clan_members(clan_id uuid REFERENCES clans ON DELETE CASCADE,user_id text REFERENCES users ON DELETE CASCADE,role text NOT NULL DEFAULT 'member',joined_at timestamptz NOT NULL DEFAULT now());
            CREATE TABLE clan_join_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),clan_id uuid REFERENCES clans ON DELETE CASCADE,user_id text,created_at timestamptz NOT NULL DEFAULT now());
            CREATE TABLE clan_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),clan_id uuid REFERENCES clans ON DELETE CASCADE);
            CREATE TABLE clan_leave_history(user_id text,left_at timestamptz NOT NULL DEFAULT now());
            CREATE TABLE clan_member_stats(clan_id uuid REFERENCES clans ON DELETE CASCADE,user_id text,game_mode text NOT NULL DEFAULT 'deathmatch',season integer NOT NULL,
                kills integer NOT NULL DEFAULT 0,wins integer NOT NULL DEFAULT 0,kill_cgp_milli integer NOT NULL DEFAULT 0,win_cgp_milli integer NOT NULL DEFAULT 0);
            CREATE TABLE clan_war_history(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),clan_id uuid REFERENCES clans ON DELETE CASCADE,season integer NOT NULL,opponent_clan_name text NOT NULL DEFAULT '',
                result text NOT NULL DEFAULT 'win',cgp_awarded integer NOT NULL,added_by_discord_id text NOT NULL DEFAULT '',created_at timestamptz NOT NULL DEFAULT now());
            CREATE TABLE clan_season_members(clan_id uuid REFERENCES clans ON DELETE CASCADE,user_id text,season integer NOT NULL,joined_at timestamptz NOT NULL DEFAULT now(),left_at timestamptz,UNIQUE(clan_id,user_id,season));
        `);
        await pool.query(migration("0049_clan_activity"));
        for (const statement of migration("0051_clan_archive").split(
            "--> statement-breakpoint",
        ))
            await pool.query(statement);
        await pool.query(migration("0051_clan_archive"));
        await pool.query(`
            INSERT INTO clan_policy(season) VALUES (${past}),(${current});
            INSERT INTO users(id,slug,username) VALUES ('owner','owner','owner'),('mate','mate','mate'),('idle','idle','idle');
            INSERT INTO match_data SELECT 'owner',gen_random_uuid() FROM generate_series(1,100);
            INSERT INTO clans(id,name,slug,icon,owner_id) VALUES ('${clanId}','Legends','legends','emote_surviv','owner'),('${idleId}','Idle','idle','emote_surviv','idle');
            INSERT INTO clan_members(clan_id,user_id) VALUES ('${clanId}','owner'),('${clanId}','mate'),('${idleId}','idle');
            INSERT INTO clan_season_members(clan_id,user_id,season) SELECT '${clanId}',u,s FROM unnest(ARRAY['owner','mate']) u,unnest(ARRAY[${past},${current}]) s;
            INSERT INTO clan_member_stats(clan_id,user_id,season,kills,kill_cgp_milli) VALUES
                ('${clanId}','owner',${past},40,400000),('${clanId}','mate',${past},2,20000),('${clanId}','owner',${current},7,70000);
            INSERT INTO clan_war_history(clan_id,season,cgp_awarded) VALUES ('${clanId}',${past},50);
        `);
        const schema = await import("../../server/src/api/db/schema");
        testDb = requireServer("drizzle-orm/node-postgres").drizzle(pool, { schema });
        router = (await import("../../server/src/api/routes/clan/ClanRouter")).ClanRouter;
        activity = await import("../../server/src/api/clanActivity");
    });
    afterAll(async () => {
        await pool?.query(`DROP SCHEMA IF EXISTS ${name} CASCADE`);
        await pool?.end();
    });

    test("the owner deleting a clan only removes it from the current season", async () => {
        const boardBefore = await board(past);
        const detailBefore = (await post("/get", { clanId, season: past })).clan;
        expect(detailBefore).toMatchObject({ totalKills: 42, clanWarCgp: 50 });
        expect((await board(current)).map((e: any) => e.id)).toContain(clanId);

        expect(await post("/delete")).toEqual({ success: true });

        expect(await board(past)).toEqual(boardBefore);
        expect((await post("/get", { clanId, season: past })).clan).toEqual(detailBefore);
        expect((await board(current)).map((e: any) => e.id)).not.toContain(clanId);
        expect(await post("/get", { clanId })).toMatchObject({ error: "clan_not_found" });
        expect((await post("/list", {})).clans.map((e: any) => e.id)).not.toContain(
            clanId,
        );
        expect((await post("/my_clan")).clan).toBeNull();
        expect(await post("/create", { name: "Legends", icon: "emote_surviv" })).toEqual({
            success: false,
            error: "cooldown_active",
        });
    });

    test("a deleted clan cannot be joined and its name can be reused", async () => {
        await pool.query("DELETE FROM clan_leave_history");
        expect(await post("/join", { clanId })).toMatchObject({ success: false });
        const created = await post("/create", { name: "Legends", icon: "emote_surviv" });
        expect(created).toMatchObject({ success: true, clan: { totalKills: 0 } });
        expect(created.clan.id).not.toBe(clanId);
        const previous = await board(past);
        expect(previous.find((e: any) => e.id === clanId)).toMatchObject({ kills: 42 });
    });

    test("removal for inactivity also keeps past seasons", async () => {
        await testDb.transaction((tx: any) => activity.archiveClan(tx, idleId));
        expect((await board(past)).map((e: any) => e.id)).toContain(idleId);
        expect((await board(current)).map((e: any) => e.id)).not.toContain(idleId);
        await activity.sweep();
        const { rows } = await pool.query(
            "SELECT clan_id FROM clan_activity WHERE clan_id=$1",
            [idleId],
        );
        expect(rows).toEqual([]);
    });
});
