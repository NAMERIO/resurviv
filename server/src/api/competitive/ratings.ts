import { sql } from "drizzle-orm";
import { z } from "zod";
import {
    type CompetitivePlayerStats,
    WHR_SETTINGS,
    zCompetitiveResult,
} from "../../../../shared/types/competitive";
import { summarizeCompetitivePlayers } from "./playerStats";
import { fail, rows, type Tx } from "./store";
import { calculateWHR } from "./whr";

export type Match = {
    id: string;
    seasonId: number;
    teams: string[][];
    scores: number[] | null;
    winnerTeam: number | null;
    playedOn: string;
    playedAt: Date | null;
    kind: string;
};
export const emptyStats: CompetitivePlayerStats = {
    wins: 0,
    losses: 0,
    draws: 0,
    averagePlacement: 0,
};

export function accepted(tx: Tx) {
    return rows<Match>(
        tx,
        sql`SELECT m.id,season_id AS "seasonId",teams,scores,winner_team AS "winnerTeam",
        played_on AS "playedOn", played_at AS "playedAt", kind
        FROM competitive_matches m
        WHERE season_id>0 AND voided_at IS NULL AND NOT EXISTS
        (SELECT 1 FROM mmr_review bad WHERE bad.match_id=m.id) AND NOT EXISTS
        (SELECT 1 FROM mmr_excluded skip WHERE skip.match_id=m.id)
        ORDER BY played_on,m.id`,
    );
}

export type ImportPlan = {
    excludeSeasons?: number[];
    excludeMatches?: string[];
    includeMatches?: string[];
};
export type Summary = {
    imported: number;
    excluded: number;
    flagged: number;
    players: number;
    voided: number;
    demoOrTest: number;
};
type Legacy = Match & {
    season: string;
    reference: string;
    note: string;
    voided: boolean;
    slugs: string[][];
};
const demo =
    /(^|[^a-z0-9])(demo|test|testing|sandbox|dummy|qa|mock|fixture)([0-9]*)([^a-z0-9]|$)/i;

export function classify(history: Legacy[], plan: ImportPlan) {
    const seasonIds = new Set(plan.excludeSeasons);
    const matchIds = new Set(plan.excludeMatches);
    const include = new Set(plan.includeMatches);
    const valid: Match[] = [];
    const review: { match_id: string; reason: string }[] = [];
    const excluded: typeof review = [];
    let voided = 0;
    for (const match of history) {
        if (match.voided) {
            voided++;
            continue;
        }
        if (
            match.seasonId <= 0 ||
            seasonIds.has(match.seasonId) ||
            matchIds.has(match.id) ||
            (!include.has(match.id) &&
                (demo.test(match.season) ||
                    demo.test(match.reference) ||
                    demo.test(match.note) ||
                    (Array.isArray(match.teams) &&
                        match.teams
                            .flat()
                            .some((id) => /^(demo|test|mock|dummy)[_-]/i.test(id))) ||
                    /\b(unofficial|unrated|practice|public|casual)\b/i.test(match.note) ||
                    (/\bscrims?\b/i.test(match.note) &&
                        !/\brated scrims?\b/i.test(match.note))))
        ) {
            excluded.push({
                match_id: match.id,
                reason: "Demo, test or operator exclusion",
            });
            continue;
        }
        const check = zCompetitiveResult.safeParse({
            ...match,
            scores: match.scores ?? undefined,
        });
        const reason = /\b(forfeit(ed)?|no[ -]?show|walkover)\b/i.test(match.note)
            ? "Possible forfeit. Verify play before rating."
            : !check.success
              ? check.error.issues[0].message
              : !Array.isArray(match.slugs) ||
                  match.slugs.length !== match.teams.length ||
                  match.slugs.some(
                      (team, i) =>
                          !Array.isArray(team) ||
                          team.length !== match.teams[i].length ||
                          team.some((x) => typeof x !== "string" || !x.trim()),
                  )
                ? "Inconsistent historical roster"
                : !z.iso.date().safeParse(match.playedOn).success ||
                    match.playedOn > new Date().toISOString().slice(0, 10)
                  ? "Invalid play date"
                  : null;
        if (reason) review.push({ match_id: match.id, reason });
        else valid.push(match);
    }
    for (const id of include) {
        const m = history.find((x) => x.id === id);
        if (
            !m ||
            m.voided ||
            m.seasonId <= 0 ||
            matchIds.has(id) ||
            seasonIds.has(m.seasonId)
        )
            fail("Invalid include override.", 400);
    }
    for (const id of matchIds)
        if (!history.some((m) => m.id === id)) fail("Unknown excluded match ID.", 400);
    for (const id of seasonIds)
        if (!history.some((m) => m.seasonId === id))
            fail("Excluded season has no matches.", 400);
    const summary: Summary = {
        imported: valid.length,
        excluded: excluded.length + voided,
        flagged: review.length,
        players: new Set(valid.flatMap((m) => m.teams.flat())).size,
        voided,
        demoOrTest: excluded.length,
    };
    return { valid, review, excluded, summary };
}

/** Run under the same writer lock as result changes. Dry run uses a full rollback. */
export async function bootstrap(tx: Tx, plan: ImportPlan = {}) {
    const [done] = await rows<{ summary: Summary }>(
        tx,
        sql`SELECT summary FROM mmr_import WHERE id=1`,
    );
    if (done) return done.summary;
    const history = await rows<Legacy>(
        tx,
        sql`SELECT m.id,m.season_id AS "seasonId",s.name AS season,
        m.teams,m.slugs,m.reference,m.note,m.scores,m.winner_team AS "winnerTeam",
        m.played_on AS "playedOn",m.played_at AS "playedAt",m.kind,m.voided_at IS NOT NULL AS voided
        FROM competitive_matches m JOIN competitive_seasons s ON s.id=m.season_id ORDER BY m.played_on,m.id`,
    );
    const { valid, review, excluded, summary } = classify(history, plan);
    for (const [table, records] of [
        ["mmr_review", review],
        ["mmr_excluded", excluded],
    ] as const) {
        await tx.execute(sql`INSERT INTO ${sql.identifier(table)} (match_id,reason)
            SELECT * FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb) AS r(match_id uuid,reason text)`);
    }
    // Single baseline instead of inventing historical before/after values.
    await replay(
        tx,
        { action: "import", actor: "system", matchId: null, direct: [] },
        valid,
    );
    await tx.execute(
        sql`INSERT INTO mmr_import(id,summary) VALUES(1,${JSON.stringify(summary)}::jsonb)`,
    );
    return summary;
}

type Trigger = {
    action: "import" | "add" | "correct" | "void";
    actor: string;
    matchId: string | null;
    direct: string[];
};
export async function replay(tx: Tx, event: Trigger, history?: Match[]) {
    const games = history ?? (await accepted(tx));
    const prior = await rows<{ user_id: string; rating: number; games: number }>(
        tx,
        sql`SELECT user_id,rating,games FROM mmr_players`,
    );
    const ratings = await calculateWHR(
        games.map((m) => ({
            teams: m.teams,
            playedOn: m.playedOn,
            scores: m.scores ?? undefined,
        })),
    );
    const stats = summarizeCompetitivePlayers(games);
    const previous = new Map(prior.map((p) => [p.user_id, p]));
    const direct = new Set(event.direct);
    const next = new Map(ratings.map((p) => [p.userId, p]));
    for (const id of previous.keys()) {
        if (!next.has(id))
            next.set(id, { userId: id, rating: WHR_SETTINGS.mean, games: 0 });
    }
    const [entry] = await rows<{ id: string }>(
        tx,
        sql`INSERT INTO mmr_events(action,actor,match_id)
        VALUES(${event.action},${event.actor},${event.matchId}) RETURNING id`,
    );
    const updates = [];
    for (const { userId, rating, games: count } of next.values()) {
        const old = previous.get(userId);
        const before = old?.rating ?? WHR_SETTINGS.mean;
        const involved = direct.has(userId);
        const after = count > 0 && Math.abs(rating - before) < 1e-6 ? before : rating;
        if (!involved && before === after && old?.games === count) continue;
        updates.push({
            user_id: userId,
            before_rating: before,
            after_rating: after,
            direct: involved,
            games: count,
            stats: stats.get(userId) ?? emptyStats,
        });
    }
    for (let start = 0; start < updates.length; start += 1000) {
        const batch = JSON.stringify(updates.slice(start, start + 1000));
        await tx.execute(sql`WITH changes AS (
            SELECT * FROM jsonb_to_recordset(${batch}::jsonb)
            AS p(user_id text,before_rating float8,after_rating float8,direct boolean,games int,stats jsonb)
        ), saved AS (
            INSERT INTO mmr_players(user_id,rating,games,stats)
            SELECT user_id,after_rating,games,stats FROM changes
            ON CONFLICT(user_id) DO UPDATE SET rating=excluded.rating,games=excluded.games,
                stats=excluded.stats,updated_at=clock_timestamp()
        )
        INSERT INTO mmr_changes(event_id,user_id,before_rating,after_rating,direct)
        SELECT ${entry.id},user_id,before_rating,after_rating,direct FROM changes`);
    }
    return games;
}

export function historyFor(tx: Tx, userId: string, beforeId?: string) {
    if (beforeId && !/^\d{1,18}$/.test(beforeId)) fail("Invalid history cursor.", 400);
    return rows(
        tx,
        sql`SELECT e.id,e.action,e.occurred_at,e.match_id,c.direct,c.before_rating,c.after_rating,
        c.after_rating-c.before_rating AS change,m.kind,m.played_on
        FROM mmr_changes c JOIN mmr_events e ON e.id=c.event_id LEFT JOIN competitive_matches m ON e.match_id=m.id
        WHERE c.user_id=${userId} AND (${beforeId ?? null}::bigint IS NULL OR e.id<${beforeId ?? null}::bigint)
        ORDER BY e.id DESC LIMIT 50`,
    );
}
