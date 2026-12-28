import { and, asc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import {
    WHR_SETTINGS,
    type zAddCompetitiveMatch,
    type zVoidCompetitiveMatch,
} from "../../../../shared/types/competitive";
import { db } from "../db";
import { usersTable } from "../db/schema";
import { board } from "./board";
import { notifyLobbyMmrSeasonChange } from "./lobbyMmr";
import { record, type Season, voidResult } from "./matches";
import { qualification } from "./qualification";
import { historyFor } from "./ratings";
import { settleDays } from "./rewards";
import { active, describe, selectSeason, type Transition, transition } from "./seasons";
import { inspectSession, sessionAction, type sessionRequest } from "./sessions";
import { fail, lockWrites, readSnapshot, rows, type Tx as Transaction } from "./store";

function write<T>(fn: (tx: Transaction, season: Season, now: Date) => Promise<T>) {
    return db.transaction(async (tx) => {
        const now = await lockWrites(tx);
        const season = await active(tx);
        await settleDays(tx, season, now);
        return fn(tx, season, now);
    });
}

export function getCompetitiveSeasons() {
    return readSnapshot(db, async (tx) =>
        (await rows<Season>(tx, sql`${selectSeason} WHERE id>0 ORDER BY id DESC`)).map(
            describe,
        ),
    );
}
export async function validateCompetitivePlayers(
    slugs: string[],
    connection: Transaction | typeof db = db,
) {
    const users = await connection
        .select({ id: usersTable.id, slug: usersTable.slug, banned: usersTable.banned })
        .from(usersTable)
        .where(inArray(usersTable.slug, slugs));
    const bySlug = new Map(users.map((user) => [user.slug, user]));
    for (const slug of slugs) {
        const user = bySlug.get(slug);
        if (!user)
            throw new HTTPException(400, {
                message: `Incorrect slug: "${slug}" does not exist. Copy the exact account slug from the player's game profile URL.`,
            });
        if (user.banned)
            throw new HTTPException(400, {
                message: `Account "${slug}" is banned and cannot enter a rated match.`,
            });
    }
    return users;
}

export function searchCompetitivePlayers(query: string) {
    const prefix = `${query.replace(/[\\%_]/g, "\\$&")}%`;
    return db
        .select({ slug: usersTable.slug, username: usersTable.username })
        .from(usersTable)
        .where(
            and(
                eq(usersTable.banned, false),
                or(ilike(usersTable.slug, prefix), ilike(usersTable.username, prefix)),
            ),
        )
        .orderBy(
            sql`CASE WHEN lower(${usersTable.slug}) = lower(${query}) THEN 0 ELSE 1 END`,
            asc(usersTable.slug),
        )
        .limit(8);
}

export function addCompetitiveMatch(
    input: z.infer<typeof zAddCompetitiveMatch>,
    options: { seasonId?: number; replacesMatchId?: string } = {},
) {
    return write((tx, season, now) => record(tx, season, now, input, options));
}
export function voidCompetitiveMatch(input: z.infer<typeof zVoidCompetitiveMatch>) {
    return write((tx) => voidResult(tx, input));
}
export function startCompetitiveSeason(input: Transition) {
    return write((tx, _, now) => transition(tx, now, input)).then((result) => {
        notifyLobbyMmrSeasonChange();
        return result;
    });
}
export function getCompetitiveBoard(seasonId?: number, matchOffset = 0) {
    return readSnapshot(db, (tx) => board(tx, seasonId, matchOffset));
}
export function manageSession(input: z.infer<typeof sessionRequest>) {
    return write((tx, s, now) => sessionAction(tx, s, now, input));
}
export function getSession(id?: string) {
    return readSnapshot(db, async (tx) => {
        const s = await active(tx);
        if (s.mode !== "ranked") fail("Ranked is closed.");
        if (!id)
            return rows(
                tx,
                sql`SELECT id,name,size,version,host,opened_at FROM ranked_sessions WHERE season_id=${s.id} AND closed_at IS NULL ORDER BY opened_at`,
            );
        const result = await inspectSession(tx, id);
        if (result.session.season_id !== s.id) fail("Session not in current season.");
        return result;
    });
}
export function playerProgress(slug: string, before?: string) {
    return readSnapshot(db, async (tx) => {
        const s = await active(tx);
        const [user] = await validateCompetitivePlayers([slug], tx);
        const status = await qualification(tx, s, user.id, new Date());
        if (s.mode !== "ranked") return { status, hidden: true };
        const [lifetime] = await rows(
            tx,
            sql`SELECT rating,games,stats,last_ranked_at FROM mmr_players WHERE user_id=${user.id}`,
        );
        return {
            status,
            hidden: false,
            lifetime: lifetime ?? {
                rating: WHR_SETTINGS.mean,
                games: 0,
                stats: null,
                last_ranked_at: null,
            },
            changes: await historyFor(tx, user.id, before),
        };
    });
}
export function reviewQueue() {
    return readSnapshot(db, (tx) =>
        rows(
            tx,
            sql`SELECT m.id,m.season_id,m.reference,m.slugs,m.scores,m.winner_team,m.played_on,r.reason
        FROM mmr_review r JOIN competitive_matches m ON m.id=r.match_id WHERE m.voided_at IS NULL ORDER BY m.played_on,m.id`,
        ),
    );
}

export function runRankedRewards() {
    return db.transaction(async (tx) => {
        const now = await lockWrites(tx);
        const [season] = await rows<Season>(
            tx,
            sql`${selectSeason} WHERE mode='ranked' AND ended_at IS NULL`,
        );
        return season ? settleDays(tx, season, now) : 0;
    });
}
export function rewardRecords(seasonId: number) {
    return readSnapshot(db, (tx) =>
        rows(
            tx,
            sql`SELECT * FROM ranked_rewards WHERE season_id=${seasonId} ORDER BY paid_at,place`,
        ),
    );
}
