/**
 * Standalone operator command. No game-server startup, public routes or background jobs.
 * Rehearses on isolated copies with the actual migration, solver and importer.
 */
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { z } from "zod";
import { initialize } from "../src/api/competitive/seasons";
import { lockWrites, rows, type Tx } from "../src/api/competitive/store";
import type * as schema from "../src/api/db/schema";

const args = process.argv.slice(2);
const param = (key: string) =>
    args.find((a) => a.startsWith(`--${key}=`))?.slice(key.length + 3);
const source = (name: string) =>
    readFileSync(new URL(`../src/api/db/drizzle/${name}`, import.meta.url), "utf8");
const ddl = source("0050_ranked_mmr.sql");
const journal = JSON.parse(source("meta/_journal.json")) as {
    entries: { tag: string; when: number }[];
};
const stepIndex = journal.entries.findIndex((e) => e.tag === "0050_ranked_mmr");
const step = journal.entries[stepIndex];
const previous = journal.entries[stepIndex - 1];
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const dir = process.env.RANKED_BACKUP_DIR || join(homedir(), "Resurviv-Backups");
const planSchema = z
    .object({
        excludeSeasons: z.array(z.number().int()).default([]),
        excludeMatches: z.array(z.uuid()).default([]),
        includeMatches: z.array(z.uuid()).default([]),
    })
    .strict();

function connection(): pg.PoolConfig {
    if (args.includes("--local")) {
        const path = fileURLToPath(new URL("../../survev-config.hjson", import.meta.url));
        const raw = createRequire(import.meta.url)("hjson").parse(
            readFileSync(path, "utf8"),
        ).database;
        if (!raw?.database || !["localhost", "127.0.0.1", "::1"].includes(raw.host))
            throw new Error("Local config must specify a local database.");
        const { database, host, port, user, password } = raw;
        return { database, host, port, user, password };
    }
    const connectionString = process.env.RANKED_DATABASE_URL;
    if (!connectionString)
        throw new Error("Use --local or set RANKED_DATABASE_URL explicitly.");
    return { connectionString };
}

/**
 * An explicitly selected, untracked local developer database can be upgraded
 * without claiming the older migrations ran. Before any DDL, capture a full
 * PostgreSQL custom-format backup and verify its readable table of contents.
 */
function backupUntrackedLocal(config: pg.PoolConfig, database: string) {
    if (
        !args.includes("--local") ||
        param("untracked-local") !== database ||
        config.database !== database ||
        !config.host ||
        !["localhost", "127.0.0.1", "::1"].includes(config.host)
    )
        throw new Error(
            "Untracked local upgrade must explicitly name the configured loopback database.",
        );
    const bin =
        process.env.RANKED_PG_BIN ||
        (process.platform === "win32" ? "C:\\Program Files\\PostgreSQL\\18\\bin" : "");
    const executable = (name: string) => {
        const file = process.platform === "win32" ? `${name}.exe` : name;
        return bin ? join(bin, file) : file;
    };
    const env = { ...process.env };
    if (typeof config.password === "string") env.PGPASSWORD = config.password;
    else delete env.PGPASSWORD;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, `ranked-local-full-${randomUUID()}.dump`);
    const connectionArgs = [
        "--host",
        config.host,
        "--port",
        String(config.port ?? 5432),
        "--username",
        config.user ?? "",
        "--dbname",
        database,
        "--no-password",
    ];
    const dump = spawnSync(
        executable("pg_dump"),
        [...connectionArgs, "--format=custom", "--lock-wait-timeout=10s", "--file", file],
        {
            env,
            timeout: 300000,
            windowsHide: true,
            stdio: ["ignore", "ignore", "inherit"],
        },
    );
    if (dump.error || dump.status !== 0)
        throw new Error(
            "Full local database backup failed. Check your PostgreSQL 18 tools and access; no schema changes made.",
        );
    chmodSync(file, 0o600);
    if (statSync(file).size === 0)
        throw new Error("Full local database backup is empty.");
    const toc = spawnSync(executable("pg_restore"), ["--list", file], {
        encoding: "utf8",
        timeout: 60000,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
    });
    if (
        toc.error ||
        toc.status !== 0 ||
        !["users", "competitive_seasons", "competitive_matches"].every((table) =>
            toc.stdout
                .split("\n")
                .some((line) => line.includes(` TABLE public ${table} `)),
        )
    )
        throw new Error(
            "Full backup archive could not be inspected. No schema changes made.",
        );
    console.log("Full local backup created and archive list verified", file);
}

async function collect(tx: Tx) {
    const [state] = await rows<{ data: string }>(
        tx,
        sql`SELECT jsonb_build_object(
        'database',current_database(),
        'seasons',coalesce((SELECT jsonb_agg(s ORDER BY id) FROM competitive_seasons s),'[]'),
        'matches',coalesce((SELECT jsonb_agg(m ORDER BY id) FROM competitive_matches m),'[]'),
        'accounts',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'slug',slug,'username',username,
            'banned',banned,'loadout',jsonb_build_object('player_icon',loadout->>'player_icon'),'gp_balance',gp_balance)
            ORDER BY id) FROM users WHERE id IN (
                SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(t.value)='array' THEN t.value ELSE '[]' END)
                FROM competitive_matches m CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(m.teams)='array' THEN m.teams ELSE '[]' END) t
                UNION SELECT entry.value->>'userId' FROM competitive_seasons s CROSS JOIN LATERAL jsonb_array_elements(s.ratings) entry
            )),'[]')
    )::text AS data`,
    );
    return state.data;
}

async function rehearse(tx: Tx, backup: string) {
    const sandbox = `ranked_rehearsal_${randomUUID().replaceAll("-", "")}`;
    await tx.execute(sql`CREATE SCHEMA ${sql.identifier(sandbox)}`);
    await tx.execute(sql`SET LOCAL search_path TO ${sql.identifier(sandbox)}`);
    await tx.execute(
        sql.raw(
            source("0040_competitive_whr.sql").replace(
                /INSERT INTO "competitive_seasons"[^;]+;/,
                "",
            ),
        ),
    );
    await tx.execute(sql.raw(source("0041_competitive_winner.sql")));
    await tx.execute(
        sql`CREATE TABLE users(id text PRIMARY KEY,slug text,username text,banned boolean,loadout json,gp_balance integer)`,
    );
    const data = JSON.parse(backup);
    await tx.execute(
        sql`INSERT INTO users SELECT * FROM jsonb_populate_recordset(NULL::users,${JSON.stringify(data.accounts)}::jsonb)`,
    );
    await tx.execute(
        sql`INSERT INTO competitive_seasons SELECT * FROM jsonb_populate_recordset(NULL::competitive_seasons,${JSON.stringify(data.seasons)}::jsonb)`,
    );
    await tx.execute(
        sql`INSERT INTO competitive_matches SELECT * FROM jsonb_populate_recordset(NULL::competitive_matches,${JSON.stringify(data.matches)}::jsonb)`,
    );
    await tx.execute(
        sql`SELECT setval(pg_get_serial_sequence('competitive_seasons','id'),greatest(1,coalesce(max(id),0)+1),false) FROM competitive_seasons`,
    );
    // Execute the DDL twice to check idempotency without touching a live sequence.
    await tx.execute(sql.raw(ddl));
    await tx.execute(sql.raw(ddl));
}

async function main() {
    if (!["plan", "apply"].includes(args[0])) throw new Error("Choose plan or apply.");
    if (!step || !["0048_petite_sir_ram", "0049_clan_activity"].includes(previous.tag))
        throw new Error("Unexpected schema version. Check the journal first.");
    const mode = z.enum(["clan", "ranked"]).parse(param("mode") ?? "clan");
    const name = z
        .string()
        .trim()
        .min(1)
        .max(60)
        .parse(param("name") ?? (mode === "clan" ? "Clan Season" : "Ranked Season"));
    const file = param("exclude");
    const exclusions = planSchema.parse(
        file ? JSON.parse(readFileSync(file, "utf8")) : {},
    );
    const apply = args[0] === "apply";
    const config = connection();
    const pool = new pg.Pool({ ...config, max: 1 });
    const db = drizzle<typeof schema>(pool);
    const rollback = new Error("Rehearsal finished");
    try {
        await db.transaction(async (tx) => {
            await tx.execute(sql`SET LOCAL lock_timeout='10s'`);
            await tx.execute(sql`SET LOCAL TIME ZONE 'UTC'`);
            await tx.execute(sql`SET LOCAL search_path TO public`);
            const now = await lockWrites(tx);
            const [info] = await rows<{
                db: string;
                migrated: boolean;
                tracked: boolean;
            }>(
                tx,
                sql`SELECT current_database() db,
                to_regclass('public.mmr_import') IS NOT NULL migrated,
                to_regclass('drizzle.__drizzle_migrations') IS NOT NULL tracked`,
            );
            console.log("Target database", info.db);
            if (info.migrated) {
                const [done] = await rows<{ summary: unknown }>(
                    tx,
                    sql`SELECT summary FROM mmr_import WHERE id=1`,
                );
                if (done) {
                    console.log("Already initialized. No changes.", done.summary);
                    return;
                }
            }
            if (apply) {
                await tx.execute(
                    sql`LOCK TABLE competitive_seasons,competitive_matches IN SHARE ROW EXCLUSIVE MODE`,
                );
            }
            const backup = await collect(tx);
            const approval = hash(
                JSON.stringify([hash(ddl), hash(backup), mode, name, exclusions]),
            );
            const path = join(dir, `ranked-${approval}.json`);
            if (!apply) {
                mkdirSync(dir, { recursive: true, mode: 0o700 });
                try {
                    writeFileSync(path, backup, { mode: 0o600, flag: "wx" });
                } catch (error) {
                    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
                }
                if (readFileSync(path, "utf8") !== backup)
                    throw new Error("Backup verification failed.");
                console.log("Verified competitive data backup", path);
                await rehearse(tx, backup);
            } else {
                if (
                    param("confirm") !== approval ||
                    readFileSync(path, "utf8") !== backup
                )
                    throw new Error("Run plan first. Target, options, or data changed.");
                if (!info.migrated) {
                    const [last] = info.tracked
                        ? await rows<{ created_at: string }>(
                              tx,
                              sql`SELECT created_at FROM drizzle.__drizzle_migrations ORDER BY created_at DESC LIMIT 1`,
                          )
                        : [];
                    if (last && Number(last.created_at) !== previous.when)
                        throw new Error(
                            "Previous Drizzle migration must be current. Stopping.",
                        );
                    if (!last) {
                        if (
                            args.includes("--local") &&
                            param("untracked-local") === info.db
                        ) {
                            backupUntrackedLocal(config, info.db);
                        } else if (
                            !(
                                args.includes("--local") &&
                                args.includes("--untracked-test") &&
                                /(^|_)test(_|$)/i.test(info.db)
                            )
                        ) {
                            throw new Error(
                                "No prior Drizzle history. Refusing an untracked upgrade.",
                            );
                        }
                        console.log(
                            "Untracked local upgrade; no earlier migration records will be fabricated.",
                        );
                    }
                    await tx.execute(sql.raw(ddl));
                    if (last)
                        await tx.execute(
                            sql`INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES(${hash(ddl)},${step.when})`,
                        );
                }
            }
            const result = await initialize(tx, now, mode, name, exclusions);
            const repeat = await initialize(tx, now, mode, name, exclusions);
            if (!repeat.alreadyApplied || repeat.season.id !== result.season.id)
                throw new Error("Import verification failed.");
            const issues = await rows(
                tx,
                sql`SELECT m.id,m.season_id,m.reference,m.played_on,coalesce(f.reason,x.reason) reason
                FROM competitive_matches m LEFT JOIN mmr_excluded x ON x.match_id=m.id LEFT JOIN mmr_review f ON f.match_id=m.id
                WHERE f.reason IS NOT NULL OR x.reason IS NOT NULL ORDER BY m.id`,
            );
            console.log("Migration summary", result.summary);
            if (!apply) {
                const inventory = await rows(
                    tx,
                    sql`SELECT m.id,m.season_id,m.reference,m.played_on,m.note,m.slugs,m.scores,
                    CASE WHEN m.voided_at IS NOT NULL THEN 'voided' WHEN f.match_id IS NOT NULL THEN 'flagged'
                    WHEN x.match_id IS NOT NULL THEN 'excluded' ELSE 'imported' END AS disposition
                    FROM competitive_matches m LEFT JOIN mmr_excluded x ON x.match_id=m.id LEFT JOIN mmr_review f ON f.match_id=m.id
                    ORDER BY m.season_id,m.played_on,m.id`,
                );
                const report = join(dir, `ranked-review-${randomUUID()}.json`);
                writeFileSync(
                    report,
                    JSON.stringify({ result, issues, approval, inventory }, null, 2),
                    { mode: 0o600, flag: "wx" },
                );
                console.log("Review exclusions and flagged matches", report);
                console.log(
                    "Rehearsal passed. Apply only after review with --confirm=" +
                        approval,
                );
                throw rollback;
            }
            console.log("Opening season", result.season);
        });
        if (apply) console.log("Transaction committed.");
    } catch (error) {
        if (error === rollback)
            console.log("Rehearsal rolled back. No database changes.");
        else throw error;
    } finally {
        await pool.end();
    }
}
main().catch((error) => {
    const problem = error.cause ?? error;
    console.error(
        "Ranked upgrade stopped.",
        problem.code ?? "",
        String(problem.message).split("\n")[0],
    );
    process.exitCode = 1;
});
