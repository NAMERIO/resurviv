import { sql } from "drizzle-orm";
import { WHR_SETTINGS } from "../../../../shared/types/competitive";
import type { Season } from "./matches";
import { inactivityMs, type Standing, standings } from "./qualification";
import { rows, type Tx } from "./store";

const prizes = { daily: [200, 100, 50], final: [5000, 2500, 1000] } as const;
type Period = { period: string; cutoff: Date };

async function distribute(
    tx: Tx,
    season: Season,
    kind: keyof typeof prizes,
    period: string,
    cutoff: Date,
    list: Standing[],
) {
    const [claimed] = await rows(
        tx,
        sql`INSERT INTO ranked_reward_runs(season_id,kind,period,cutoff)
        VALUES(${season.id},${kind},${period},${cutoff.toISOString()}) ON CONFLICT DO NOTHING RETURNING season_id`,
    );
    if (!claimed) return;
    // standings locked the eligible users. A failure rolls back the entire period,
    // including its claim, the ledger and all GP credits.
    for (const player of list.slice(0, 3)) {
        const amount = prizes[kind][player.rank - 1];
        if (
            !amount ||
            player.games < WHR_SETTINGS.placementGames ||
            +cutoff - Date.parse(player.lastRankedAt) >= inactivityMs ||
            Date.parse(player.lastRankedAt) > +cutoff
        )
            throw new Error("Invalid Ranked reward candidate.");
        const [credited] = await rows(
            tx,
            sql`UPDATE users SET gp_balance=gp_balance+${amount}
           WHERE id=${player.userId} AND NOT banned RETURNING id`,
        );
        if (!credited) throw new Error("Ranked reward eligibility changed.");
        await tx.execute(sql`INSERT INTO ranked_rewards(season_id,kind,period,user_id,place,gp,rating,games,last_ranked_at)
          VALUES(${season.id},${kind},${period},${player.userId},${player.rank},${amount},${player.rating},${player.games},${player.lastRankedAt})`);
    }
}

/**
 * Every competitive writer drains closed days BEFORE updating ratings. The worker
 * uses that same transaction lock. Cache misses, downtime and concurrent workers
 * cannot use a later match to pay an earlier period. Backdates never repay a day.
 * Account bans and deletions are checked at settlement.
 */
export async function settleDays(tx: Tx, season: Season, now: Date) {
    if (season.mode !== "ranked" || season.ended) return 0;
    const days = await rows<Period>(
        tx,
        sql`WITH days AS (
        SELECT to_char(d,'YYYY-MM-DD') AS period,
          (d+interval '1 day') AT TIME ZONE 'America/Chicago' AS cutoff
        FROM generate_series(
            date_trunc('day',${season.started.toISOString()}::timestamptz AT TIME ZONE 'America/Chicago'),
            date_trunc('day',${now.toISOString()}::timestamptz AT TIME ZONE 'America/Chicago')-interval '1 day',
            interval '1 day') d
    ) SELECT period,cutoff FROM days WHERE cutoff<=${now.toISOString()}
        AND NOT EXISTS(SELECT 1 FROM ranked_reward_runs r WHERE r.kind='daily' AND r.season_id=${season.id} AND r.period=days.period)
        ORDER BY cutoff`,
    );
    for (const day of days) {
        const leaders = await standings(tx, season, day.cutoff, true, true);
        await distribute(tx, season, "daily", day.period, day.cutoff, leaders);
    }
    return days.length;
}

export function settleFinal(tx: Tx, season: Season, now: Date, final: Standing[]) {
    if (season.mode !== "ranked" || season.ended) return;
    return distribute(tx, season, "final", "final", now, final);
}
