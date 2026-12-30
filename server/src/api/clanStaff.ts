import { sql } from "drizzle-orm";
import { z } from "zod";
import { seasonId as s } from "./clanActivity";
import { week } from "./clanRules";
import { db } from "./db";

export const staffRequest = z.object({
    actor: z.string().regex(/^\d+$/),
    interaction: z.string().regex(/^\d+$/),
    action: z.enum([
        "enable",
        "disable",
        "open",
        "close",
        "register",
        "unregister",
        "schedule",
        "result",
        "weekly",
        "audit",
        "reverse",
    ]),
    clan: z.string().max(100).optional(),
    opponent: z.string().max(100).optional(),
    representative: z.string().max(80).optional(),
    start: z.string().optional(),
    playoffs: z.string().optional(),
    reference: z
        .string()
        .regex(/^\d{1,18}$/)
        .optional(),
    outcome: z.enum(["home", "away", "draw", "home_absent", "away_absent"]).optional(),
    reason: z.string().max(160).optional(),
});
export function staffClan(q: z.infer<typeof staffRequest>) {
    return db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(9112937)`);
        const once = await tx.execute(
            sql`insert into clan_staff_audit values(${q.interaction},${q.actor},${JSON.stringify(q)}::jsonb,now()) on conflict do nothing returning interaction`,
        );
        if (!once.rows.length) return "Already processed.";
        const policy = (
            await tx.execute(sql`select * from clan_policy where season=${s} for update`)
        ).rows[0];
        if (!policy) return "Activity service is starting.";
        const when = Date.parse(q.start ?? "");
        const playoffs = Date.parse(q.playoffs ?? "");
        const action = q.action;
        await tx.execute(sql`set local time zone 'UTC'`);
        if (action === "enable") {
            if (!(playoffs > when + week && playoffs > Date.now()))
                return "Supply ISO dates with playoffs more than one week after the start.";
            await tx.execute(
                sql`update clan_policy set enabled=true,registration=false,starts=${new Date(when).toISOString()},playoffs=${new Date(playoffs).toISOString()} where season=${s}`,
            );
            return "Competitive season enabled. Use /clan competitive open to begin registration.";
        }
        if (action === "disable" || action === "open" || action === "close") {
            if (
                action === "open" &&
                (!policy.enabled ||
                    Date.now() >= new Date(String(policy.playoffs)).getTime() - week)
            )
                return "Registration unavailable.";
            await tx.execute(
                sql`update clan_policy set enabled=${action !== "disable" && !!policy.enabled},registration=${action === "open"} where season=${s}`,
            );
            return "Season settings updated.";
        }
        if (action === "weekly") {
            const report = await tx.execute(
                sql`select c.slug,count(f.id) as booked,count(f.outcome) as reported from clan_entries e join clans c on c.id=e.clan_id left join clan_fixtures f on f.season=e.season and (f.home=e.clan_id or f.away=e.clan_id) and date_trunc('week',f.scheduled)=date_trunc('week',now()) where e.season=${s} group by c.slug order by c.slug`,
            );
            return (
                report.rows
                    .map(
                        (r) =>
                            `${r.slug} · ${r.booked}/2 scheduled · ${r.reported} reported${Number(r.booked) === 0 ? " · needs a war" : ""}`,
                    )
                    .join("\n") || "No competitive clans."
            );
        }
        const find = async (name?: string) =>
            String(
                (
                    await tx.execute(
                        sql`select id from clans where archived_season is null and (slug=${name ?? ""} or id::text=${name ?? ""}) order by id limit 1`,
                    )
                ).rows[0]?.id ?? "",
            );
        const id = await find(q.clan);
        if (action === "audit") {
            if (!id) return "Unknown clan slug.";
            const rows = await tx.execute(
                sql`select id,user_id,amount,kind,created,reference from clan_credits where clan_id=${id} and season=${s} order by id desc limit 12`,
            );
            return (
                rows.rows
                    .map(
                        (r) =>
                            `#${r.id} ${r.kind} ${r.user_id ?? "team"} ${Number(r.amount) / 10000} CGP ${r.reference ? `reverses #${r.reference}` : ""}`,
                    )
                    .join("\n") || "No credits."
            );
        }
        if (action === "reverse") {
            if (!q.reference || !q.reason?.trim())
                return "Supply a match credit ID and reason.";
            const r = (
                await tx.execute(
                    sql`select * from clan_credits where id=${q.reference} and kind='match' and season=${s} for update`,
                )
            ).rows[0];
            if (!r) return "Unknown match credit.";
            const applied =
                await tx.execute(sql`insert into clan_credits(clan_id,season,user_id,amount,kind,actor,reference,credited,kills,wins)
 values(${r.clan_id},${s},${r.user_id},${-Number(r.amount)},'reversal',${q.actor},${q.reference},${r.credited},${-Number(r.kills)},${-Number(r.wins)}) on conflict do nothing returning id`);
            if (!applied.rows.length) return "Already reversed.";
            const change = await tx.execute(
                sql`update clan_member_stats set kills=kills-${r.kills},wins=wins-${r.wins},kill_cgp_milli=kill_cgp_milli-${r.kill_amount},win_cgp_milli=win_cgp_milli-${r.win_amount} where clan_id=${r.clan_id} and user_id=${r.user_id} and game_mode=${r.mode} and season=${s} returning user_id`,
            );
            if (!change.rows.length) throw Error("Stats unavailable");
            return "Match credit reversed and audited.";
        }
        if (!policy.enabled) return "Competitive play is disabled.";
        if (action === "result") {
            if (!q.reference || !q.outcome) return "Supply fixture number and result.";
            const f = (
                await tx.execute(
                    sql`select * from clan_fixtures where id=${q.reference} and season=${s} and scheduled<=now() and outcome is null for update`,
                )
            ).rows[0];
            if (!f) return "Unknown, future or completed fixture.";
            const absent =
                q.outcome === "home_absent"
                    ? f.home
                    : q.outcome === "away_absent"
                      ? f.away
                      : null;
            let result = q.outcome as string;
            if (absent) {
                const past = (
                    await tx.execute(
                        sql`select exists(select from clan_fixtures where season=${s} and scheduled>=date_trunc('week',${f.scheduled}::timestamptz)-interval '7 days' and scheduled<date_trunc('week',${f.scheduled}::timestamptz) and ((home=${absent} and outcome in ('home_absent','home_forfeit')) or (away=${absent} and outcome in ('away_absent','away_forfeit')))) as missed`,
                    )
                ).rows[0];
                if (past.missed) result = result.replace("absent", "forfeit");
                await tx.execute(
                    sql`insert into clan_log(clan_id,season,label,warning) values(${absent},${s},${past.missed ? "Clan war forfeit" : "Missed war warning"},true)`,
                );
            }
            for (const side of ["home", "away"]) {
                const club = f[side];
                const opponent = side === "home" ? f.away : f.home;
                const team = (
                    await tx.execute(sql`select name from clans where id=${opponent}`)
                ).rows[0];
                const outcome =
                    result === "draw"
                        ? "Draw"
                        : absent
                          ? absent === club
                              ? result.endsWith("forfeit")
                                  ? "Forfeit"
                                  : "Absent"
                              : "Opponent absent"
                          : side === result
                            ? "Win"
                            : "Loss";
                await tx.execute(
                    sql`insert into clan_log(clan_id,season,label) values(${club},${s},${`War #${q.reference} vs ${team?.name ?? "deleted clan"} · ${outcome}`})`,
                );
            }
            await tx.execute(
                sql`update clan_fixtures set outcome=${result} where id=${q.reference}`,
            );
            return `Recorded #${q.reference} ${result}. Use existing Discord CGP commands for awards. ${result.endsWith("absent") ? "Absent clan receives zero, opponent receives 50%." : ""}`;
        }
        if (!id) return "Supply a valid clan slug.";
        if (action === "register" || action === "unregister") {
            if (Date.now() >= new Date(String(policy.playoffs)).getTime() - week)
                return "Rosters locked.";
            if (action === "unregister") {
                await tx.execute(
                    sql`delete from clan_entries where clan_id=${id} and season=${s}`,
                );
                return "Removed from competitive play.";
            }
            if (!policy.registration || !q.representative?.trim())
                return "Open registration and a Discord representative are required.";
            const registered = await tx.execute(
                sql`insert into clan_entries select ${id}::uuid,${s}::int,${q.representative}::text where (select count(*) from clan_members where clan_id=${id})>=5 on conflict do nothing returning clan_id`,
            );
            return registered.rows.length
                ? "Registered."
                : "Already registered or fewer than five members.";
        }
        const other = await find(q.opponent);
        if (
            !other ||
            other === id ||
            !(
                when >= Math.max(Date.now(), new Date(String(policy.starts)).getTime()) &&
                when < new Date(String(policy.playoffs)).getTime()
            )
        )
            return "Choose two different clans and a future date within the regular season.";
        const stamp = new Date(when).toISOString();
        for (const team of [id, other]) {
            const ok = await tx.execute(
                sql`select 1 from clan_entries where clan_id=${team} and season=${s} and (select count(*) from clan_members where clan_id=${team})>=5 and not exists(select from clan_activity where clan_id=${team} and season=${s} and suspended) and (select count(*) from clan_fixtures where season=${s} and (home=${team} or away=${team}) and date_trunc('week',scheduled)=date_trunc('week',${stamp}::timestamptz))<2`,
            );
            if (!ok.rows.length)
                return "One clan is ineligible or has two scheduled wars this week.";
        }
        const row = (
            await tx.execute(
                sql`insert into clan_fixtures(season,home,away,scheduled,staff) values(${s},${id},${other},${stamp},${q.actor}) returning id`,
            )
        ).rows[0];
        for (const team of [id, other])
            await tx.execute(
                sql`insert into clan_log(clan_id,season,label) values(${team},${s},${`War #${row.id} · ${q.clan} vs ${q.opponent} · ${stamp}`})`,
            );
        return `Scheduled #${row.id} for ${stamp}. Home is ${q.clan}.`;
    });
}
