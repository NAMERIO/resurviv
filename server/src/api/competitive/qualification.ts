import { sql } from "drizzle-orm";
import {
    type CompetitivePlayerStats,
    WHR_SETTINGS,
} from "../../../../shared/types/competitive";
import type { Season } from "./matches";
import { summarizeCompetitivePlayers } from "./playerStats";
import type { Match } from "./ratings";
import { rows, type Tx } from "./store";

export const inactivityMs = 14 * 86400000;

export type Standing = {
    userId: string;
    slug: string;
    username: string;
    playerIcon: string;
    rating: number;
    games: number;
    lastRankedAt: string;
    stats: CompetitivePlayerStats;
    rank: number;
};

/** Only accepted Ranked games qualify. Rebuilding handles backdating, replacements and voids. */
export async function refreshQualification(tx: Tx, games: Match[], seasonId: number) {
    const counted = games.filter((g) => g.seasonId === seasonId && g.kind === "ranked");
    const stats = summarizeCompetitivePlayers(counted);
    const progress = new Map<
        string,
        {
            user_id: string;
            games: number;
            last_ranked_at: Date;
            stats: CompetitivePlayerStats;
        }
    >();
    for (const g of counted) {
        const played = g.playedAt;
        if (!played) throw new Error("Ranked result has no timestamp.");
        for (const id of g.teams.flat()) {
            const p = progress.get(id) ?? {
                user_id: id,
                games: 0,
                last_ranked_at: played,
                stats: stats.get(id)!,
            };
            p.games++;
            if (p.last_ranked_at < played) p.last_ranked_at = played;
            progress.set(id, p);
        }
    }
    await tx.execute(sql`DELETE FROM ranked_players WHERE season_id=${seasonId}`);
    if (progress.size) {
        await tx.execute(sql`INSERT INTO ranked_players(season_id,user_id,games,last_ranked_at,stats)
        SELECT ${seasonId},p.* FROM jsonb_to_recordset(${JSON.stringify([...progress.values()])}::jsonb)
        AS p(user_id text,games integer,last_ranked_at timestamptz,stats jsonb)`);
    }
    await tx.execute(sql`WITH recent AS (
        SELECT m.user_id,max(r.last_ranked_at) AS last_play FROM mmr_players m
        LEFT JOIN ranked_players r ON r.user_id=m.user_id GROUP BY m.user_id
    ) UPDATE mmr_players m SET last_ranked_at=r.last_play FROM recent r
      WHERE m.user_id=r.user_id AND m.last_ranked_at IS DISTINCT FROM r.last_play`);
    await tx.execute(
        sql`UPDATE competitive_seasons SET updated_at=clock_timestamp() WHERE id=${seasonId} AND ended_at IS NULL AND mode<>'legacy'`,
    );
}

export async function standings(
    tx: Tx,
    season: Season,
    asOf: Date,
    lock = false,
    topThree = false,
): Promise<Standing[]> {
    if (season.mode !== "ranked" || season.ended || season.started > asOf) return [];
    // Exact UTC duration. At 14 days the player is out until the next accepted result.
    const list = await rows<
        Omit<Standing, "rank" | "lastRankedAt"> & { lastRankedAt: Date }
    >(
        tx,
        sql`
        SELECT u.id AS "userId",u.slug, coalesce(nullif(u.username,''),u.slug) AS username,
        coalesce(u.loadout->>'player_icon','') AS "playerIcon",m.rating,r.games,r.stats,
        r.last_ranked_at AS "lastRankedAt"
        FROM ranked_players r JOIN mmr_players m USING(user_id) JOIN users u ON u.id=r.user_id
        WHERE r.season_id=${season.id} AND NOT u.banned AND r.games>=${WHR_SETTINGS.placementGames}
        AND r.last_ranked_at>${new Date(+asOf - inactivityMs).toISOString()}
        AND r.last_ranked_at<=${asOf.toISOString()}
        ORDER BY m.rating DESC, u.id COLLATE "C" ${topThree ? sql`LIMIT 3` : sql``} ${lock ? sql`FOR UPDATE OF u` : sql``}`,
    );
    return list.map((p, index) => ({
        ...p,
        lastRankedAt: p.lastRankedAt.toISOString(),
        rank: index + 1,
    }));
}

export async function qualification(tx: Tx, season: Season, id: string, now: Date) {
    const [account] = await rows<{ games: number; last: Date | null; banned: boolean }>(
        tx,
        sql`
        SELECT coalesce(r.games,0) games,r.last_ranked_at AS last,u.banned
        FROM users u LEFT JOIN ranked_players r ON u.id=r.user_id AND r.season_id=${season.id}
        WHERE u.id=${id}`,
    );
    const games = account?.games ?? 0;
    const qualified = games >= WHR_SETTINGS.placementGames;
    const inactive = !!account?.last && +now - +account.last >= inactivityMs;
    const open = season.mode === "ranked" && !season.ended && season.started <= now;
    return {
        seasonId: season.id,
        games,
        placements: Math.min(games, WHR_SETTINGS.placementGames),
        lastRankedAt: account?.last ?? null,
        qualified,
        inactive,
        ranked: open && qualified && !inactive && !!account && !account.banned,
    };
}
