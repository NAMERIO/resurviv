import { sql } from "drizzle-orm";
import {
    type CompetitiveBoard,
    type CompetitiveRating,
    WHR_SETTINGS,
} from "../../../../shared/types/competitive";
import type { Season } from "./matches";
import { summarizeCompetitivePlayers } from "./playerStats";
import { type Standing, standings } from "./qualification";
import { bootstrap, emptyStats, type ImportPlan } from "./ratings";
import { settleDays, settleFinal } from "./rewards";
import { fail, rows, type Tx } from "./store";

export type Mode = "ranked" | "clan";
export type Transition = {
    name: string;
    mode: Mode;
    executorId: string;
    requestId: string;
    previousId: number;
};
export const selectSeason = sql`SELECT id,name,mode,created_at AS started,ended_at AS ended FROM competitive_seasons`;
export async function active(tx: Tx) {
    const [season] = await rows<Season>(
        tx,
        sql`${selectSeason} WHERE mode<>'legacy' AND ended_at IS NULL`,
    );
    if (!season)
        fail(
            "Ranked migration pending. Review and initialize the historical import first.",
        );
    return season;
}
export function publicPlayer(p: Standing) {
    return {
        slug: p.slug,
        username: p.username,
        playerIcon: p.playerIcon,
        rating: Math.round(p.rating),
        games: p.games,
        rank: p.rank,
        stats: p.stats,
    };
}
export function describe(s: Season) {
    return {
        id: s.id,
        name: s.name,
        mode: s.mode,
        endedAt: s.ended?.toISOString() ?? null,
    };
}

/** Freeze the previous seasonal calculation as it existed, without rescaling it. */
async function preserveLegacy(tx: Tx) {
    const seasons = await rows<{ id: number; ratings: CompetitiveRating[] }>(
        tx,
        sql`SELECT id,ratings FROM competitive_seasons s WHERE mode='legacy' AND
       NOT EXISTS (SELECT 1 FROM ranked_archives a WHERE a.season_id=s.id) ORDER BY id`,
    );
    for (const s of seasons) {
        const users = await rows<{
            id: string;
            slug: string;
            username: string;
            icon: string;
        }>(
            tx,
            sql`
            SELECT id,slug,coalesce(nullif(username,''),slug) username,coalesce(loadout->>'player_icon','') icon
            FROM users WHERE NOT banned AND id IN (SELECT jsonb_array_elements_text(${JSON.stringify(s.ratings.map((p) => p.userId))}::jsonb))`,
        );
        const accounts = new Map(users.map((u) => [u.id, u]));
        const games = await rows<{
            teams: string[][];
            scores: number[] | null;
            winnerTeam: number | null;
        }>(
            tx,
            sql`
            SELECT teams,scores,winner_team AS "winnerTeam" FROM competitive_matches
            WHERE season_id=${s.id} AND voided_at IS NULL`,
        );
        const stats = summarizeCompetitivePlayers(
            games.filter(
                (g) =>
                    Array.isArray(g.teams) &&
                    g.teams.every((t) => Array.isArray(t)) &&
                    (!g.scores || Array.isArray(g.scores)),
            ),
        );
        const snapshot: CompetitiveBoard["players"] = [];
        let rank = 0;
        for (const player of s.ratings) {
            const u = accounts.get(player.userId);
            if (!u) continue;
            snapshot.push({
                slug: u.slug,
                username: u.username,
                playerIcon: u.icon,
                rating: Math.round(player.rating),
                games: player.games,
                stats: stats.get(player.userId) ?? emptyStats,
                rank: player.games >= WHR_SETTINGS.placementGames ? ++rank : null,
            });
        }
        snapshot.sort(
            (a, b) =>
                Number(a.rank === null) - Number(b.rank === null) || b.rating - a.rating,
        );
        await tx.execute(
            sql`INSERT INTO ranked_archives(season_id,standings) VALUES(${s.id},${JSON.stringify(snapshot)}::jsonb)`,
        );
    }
}

async function open(
    tx: Tx,
    at: Date,
    mode: Mode,
    name: string,
    actor: string,
    key: string,
) {
    const [s] = await rows<Season>(
        tx,
        sql`INSERT INTO competitive_seasons(name,mode,created_at,opened_by,transition_id)
        VALUES(${name},${mode},${at.toISOString()},${actor},${key})
        RETURNING id,name,mode,created_at AS started,ended_at AS ended`,
    );
    return s;
}

/** Deliberate operator action. Never import unreviewed data from a public GET request. */
export async function initialize(
    tx: Tx,
    now: Date,
    mode: Mode,
    name: string,
    plan: ImportPlan = {},
) {
    const summary = await bootstrap(tx, plan);
    await preserveLegacy(tx);
    const [existing] = await rows<Season>(
        tx,
        sql`${selectSeason} WHERE mode<>'legacy' AND ended_at IS NULL`,
    );
    if (existing) return { summary, season: describe(existing), alreadyApplied: true };
    const s = await open(tx, now, mode, name, "migration", "initial");
    return { summary, season: describe(s), alreadyApplied: false };
}

export async function transition(tx: Tx, now: Date, input: Transition) {
    const [existing] = await rows<Season & { opened_by: string }>(
        tx,
        sql`
        SELECT id,name,mode,created_at AS started,ended_at AS ended,opened_by
        FROM competitive_seasons WHERE transition_id=${input.requestId}`,
    );
    if (existing) {
        if (
            existing.opened_by !== input.executorId ||
            existing.name !== input.name ||
            existing.mode !== input.mode
        )
            fail("Transition identifier already used.");
        return describe(existing);
    }
    const season = await active(tx);
    if (season.id !== input.previousId) fail("Season has already changed.");
    const [busy] = await rows(
        tx,
        sql`SELECT 1 FROM ranked_sessions s JOIN ranked_rounds r ON r.session_id=s.id
        WHERE s.season_id=${season.id} AND r.finished_at IS NULL LIMIT 1`,
    );
    if (busy) fail("Finish or cancel all active Ranked rounds before closing.");
    await settleDays(tx, season, now);
    const final = await standings(tx, season, now, true);
    await settleFinal(tx, season, now, final);
    await tx.execute(sql`INSERT INTO ranked_archives(season_id,standings)
        VALUES(${season.id},${JSON.stringify(final.map(publicPlayer))}::jsonb)`);
    await tx.execute(
        sql`DELETE FROM ranked_seats WHERE session_id IN (SELECT id FROM ranked_sessions WHERE season_id=${season.id})`,
    );
    await tx.execute(sql`UPDATE ranked_sessions SET closed_at=${now.toISOString()},version=version+1
        WHERE season_id=${season.id} AND closed_at IS NULL`);
    await tx.execute(
        sql`UPDATE competitive_seasons SET ended_at=${now.toISOString()},updated_at=${now.toISOString()} WHERE id=${season.id}`,
    );
    return describe(
        await open(tx, now, input.mode, input.name, input.executorId, input.requestId),
    );
}
