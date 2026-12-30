import { sql } from "drizzle-orm";
import { ClanConstants } from "../../../shared/types/clan";
import { Config } from "../config";
import {
    type ActivityState,
    advance,
    initialState,
    month,
    recover,
    week,
} from "./clanRules";
import { db } from "./db";

const millis = (v: unknown) => (v instanceof Date ? v.getTime() : Date.parse(String(v)));
export const seasonId = ClanConstants.CurrentSeason;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export async function setPause(paused: boolean) {
    await db.execute(sql`insert into clan_policy(season,paused_at) values(${seasonId},case when ${paused} then now() end)
 on conflict(season) do update set frozen=clan_policy.frozen+case when excluded.paused_at is null then coalesce(now()-clan_policy.paused_at,interval '0') else interval '0' end,
 paused_at=case when excluded.paused_at is not null then coalesce(clan_policy.paused_at,now()) end`);
}
export async function games(user: string) {
    const row = (
        await db.execute(
            sql`select count(distinct game_id)::int as n from match_data where user_id=${user}`,
        )
    ).rows[0];
    return Number(row.n);
}
export async function gate(user: string, clan?: string) {
    const row = (
        await db.execute(sql`select exists(select from clan_leave_history where user_id=${user} and left_at>now()-interval '72 hours') as waiting,
 exists(select from clan_entries e join clan_policy p using(season) where e.season=${seasonId} and p.enabled and e.clan_id=${clan ?? null}::uuid and now()>=p.playoffs-interval '7 days') as locked`)
    ).rows[0];
    if (row.waiting) return "cooldown_active";
    if (row.locked) return "clan_joins_locked";
    if ((await games(user)) < (clan ? 50 : 100)) return "games_required";
}
export async function archiveClan(tx: Tx, id: string) {
    await tx.execute(sql`select id from clans where id=${id} for update`);
    await tx.execute(
        sql`update clan_season_members set left_at=now() where clan_id=${id} and season=${seasonId} and left_at is null`,
    );
    await tx.execute(sql`delete from clan_members where clan_id=${id}`);
    await tx.execute(sql`delete from clan_join_requests where clan_id=${id}`);
    await tx.execute(sql`delete from clan_messages where clan_id=${id}`);
    await tx.execute(
        sql`delete from clan_entries where clan_id=${id} and season=${seasonId}`,
    );
    await tx.execute(
        sql`delete from clan_activity where clan_id=${id} and season=${seasonId}`,
    );
    await tx.execute(
        sql`update clans set archived_season=${seasonId} where id=${id} and archived_season is null`,
    );
}
async function refresh(tx: Tx, id: string) {
    const row = (
        await tx.execute(sql`select c.created_at,p.launch,extract(epoch from p.frozen)*1000 as shift_ms,p.paused_at,clan_clock(p.season) as clock,a.state
 from clans c join clan_policy p on p.season=${seasonId} left join clan_activity a on a.clan_id=c.id and a.season=p.season
 where c.id=${id} and c.archived_season is null for update of c`)
    ).rows[0];
    if (!row) return;
    // Read the state again after acquiring the clan lock.
    const current = (
        await tx.execute(
            sql`select state from clan_activity where clan_id=${id} and season=${seasonId} for update`,
        )
    ).rows[0];
    const now = millis(row.clock),
        created = millis(row.created_at);
    const start =
        created <= millis(row.launch)
            ? millis(row.launch)
            : Math.min(now, created - Number(row.shift_ms));
    if (!Number.isFinite(now + start + created)) throw Error("Invalid clan timestamps");
    const state: ActivityState =
        (current?.state as ActivityState | undefined) ??
        initialState(start, created <= millis(row.launch) ? created : start);
    const previous = JSON.stringify(state);
    const since =
        state.strikes >= 2 ? now - month : Math.min(state.next - week, now - month);
    const rows = await tx.execute(
        sql`select credited,amount from clan_credits where clan_id=${id} and season=${seasonId} and credited>=${new Date(since).toISOString()}::timestamptz`,
    );
    const info = advance(
        state,
        now,
        rows.rows.map((r) => ({ at: millis(r.credited), amount: Number(r.amount) })),
    );
    if (info.expired && !row.paused_at && !Config.pauseClanStats) {
        await tx.execute(
            sql`insert into clan_log(clan_id,season,label) values(${id},${seasonId},'Deleted due to inactivity')`,
        );
        await archiveClan(tx, id);
        return;
    }
    for (const event of info.events) {
        if (event === "Activity restored")
            await tx.execute(
                sql`update clan_log set resolved=now() where clan_id=${id} and season=${seasonId} and label='Inactivity warning' and resolved is null`,
            );
        await tx.execute(
            sql`insert into clan_log(clan_id,season,label,warning) values(${id},${seasonId},${event},${event !== "Activity restored"})`,
        );
    }
    if (!current || previous !== JSON.stringify(state) || info.events.length)
        await save(tx, id, state);
    return {
        state,
        now,
        weekly: info.weekly,
        monthly: info.monthly,
        paused: !!row.paused_at,
    };
}
async function save(tx: Tx, id: string, state: ActivityState) {
    await tx.execute(sql`insert into clan_activity(clan_id,season,state,suspended) values(${id},${seasonId},${JSON.stringify(state)}::jsonb,${state.strikes >= 2})
 on conflict(clan_id,season) do update set state=excluded.state,suspended=excluded.suspended`);
}
export async function sweep() {
    const ids = await db.execute(sql`select id from clans where archived_season is null`);
    for (const r of ids.rows) await db.transaction((tx) => refresh(tx, String(r.id)));
}
export function startActivity() {
    if (!Config.database.enabled) return;
    let running = false,
        ready = false;
    const run = async () => {
        if (running) return;
        running = true;
        try {
            if (!ready) {
                await setPause(!!Config.pauseClanStats);
                ready = true;
            }
            await sweep();
        } catch (error) {
            console.error("Clan activity check failed", error);
        } finally {
            running = false;
        }
    };
    void run();
    setInterval(() => void run(), 60000).unref();
}
export function pay(user: string, id: string, expected: number) {
    return db.transaction(async (tx) => {
        const a = await refresh(tx, id);
        if (!a) return "Clan unavailable.";
        const role = await tx.execute(
            sql`select m.user_id from clan_members m join clans c on c.id=m.clan_id where c.id=${id} and m.user_id=${user} and (m.role in ('admin','mod') or c.owner_id=m.user_id) for update of m`,
        );
        if (!role.rows.length) return "Permission denied.";
        const cost = recover(a.state, a.now);
        if (!cost || cost !== expected) return "Status changed. Refresh your clan.";
        const debit = await tx.execute(
            sql`update users set gp_balance=gp_balance-${cost} where id=${user} and gp_balance>=${cost} and not shop_banned returning id`,
        );
        if (!debit.rows.length) return "Insufficient GP or purchases unavailable.";
        await save(tx, id, a.state);
        await tx.execute(
            sql`update clan_log set resolved=now() where clan_id=${id} and season=${seasonId} and warning and label in ('Pending deletion','Inactivity warning','Leaderboard suspended') and resolved is null`,
        );
        await tx.execute(
            sql`insert into clan_log(clan_id,season,label,actor,cost) values(${id},${seasonId},${cost === 750 ? "Clan recovered" : "Leaderboard restored"},${user},${cost})`,
        );
        return "Restored";
    });
}
export async function activityDetails(
    id: string,
    season: number,
    authorized: boolean,
    owner?: string,
) {
    const a =
        authorized && season === seasonId
            ? await db.transaction((tx) => refresh(tx, id))
            : undefined;
    const logs = (
        await db.execute(
            sql`select id,label,created,resolved,warning,seen_by from clan_log where clan_id=${id} and season=${season} order by id desc limit 50`,
        )
    ).rows;
    const notice =
        owner && a
            ? logs.find((l) => l.warning && !l.resolved && l.seen_by !== owner)
            : undefined;
    return {
        logs: logs.map((l) => ({
            label: String(l.label),
            createdAt: millis(l.created),
            resolved: !!l.resolved,
        })),
        activity: a
            ? {
                  weekly: a.weekly,
                  monthly: a.monthly,
                  bank: a.state.bank / ClanConstants.CgpScale,
                  paused: a.paused,
                  strikes: a.state.strikes,
                  reset: a.state.next - a.now,
                  grace: Math.max(0, a.state.first - a.now),
                  deadline: a.state.deadline ? Math.max(1, a.state.deadline - a.now) : 0,
                  notice: notice
                      ? { id: String(notice.id), label: String(notice.label) }
                      : undefined,
              }
            : undefined,
    };
}
