import { randomInt } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { WHR_SETTINGS } from "../../../../shared/types/competitive";
import type { Season } from "./matches";
import { resolvePlayers } from "./players";
import { fail, rows, type Tx } from "./store";

type Seat = {
    id: string;
    slug: string;
    rating: number;
    offline: boolean;
    banned: boolean;
    played: number;
};
type Room = {
    id: string;
    name: string;
    season_id: number;
    version: number;
    host: string;
    size: number;
    closed_at: Date | null;
};
type Round = {
    id: string;
    teams: string[][];
    session_id: string;
    started_at: Date;
    finished_at: Date | null;
    team_totals: number[];
};
const slug = z.string().trim().min(1).max(100);
const command = z.object({
    requestId: z.uuid(),
    executorId: z.string().regex(/^\d{10,25}$/),
});
const change = command.extend({
    sessionId: z.uuid(),
    version: z.number().int().nonnegative(),
});
export const sessionRequest = z.discriminatedUnion("action", [
    command.extend({
        action: z.literal("create"),
        name: z.string().trim().min(1).max(80),
        size: z.number().int().min(1).max(4),
    }),
    change.extend({ action: z.literal("join"), players: z.array(slug).min(1).max(64) }),
    change.extend({ action: z.literal("leave"), player: slug }),
    change.extend({ action: z.literal("substitute"), player: slug, replacement: slug }),
    change.extend({ action: z.literal("disconnect"), player: slug }),
    change.extend({ action: z.literal("reconnect"), player: slug }),
    change.extend({
        action: z.literal("start"),
        players: z.array(slug).min(2).max(8).optional(),
    }),
    change.extend({
        action: z.literal("cancel"),
        reason: z.string().trim().min(3).max(300),
    }),
    change.extend({ action: z.literal("close") }),
]);
type Person = { id: string; rating: number };

function shuffled<T>(source: T[], pick: (n: number) => number) {
    const shuffled = [...source];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = pick(i + 1);
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
}

/** At most 70 equal-size splits for eight players. Include both side orientations. */
export function balance(players: Person[], pick: (n: number) => number = randomInt) {
    const n = players.length;
    if (
        n < 2 ||
        n > 8 ||
        n % 2 ||
        new Set(players.map((p) => p.id)).size !== n ||
        players.some((p) => !Number.isFinite(p.rating) || p.rating < 0)
    )
        fail("Supply two equal teams of one to four unique players.", 400);
    let best = Infinity;
    const candidates: { teams: string[][]; totals: number[] }[] = [];
    for (let mask = 1; mask < 1 << n; mask++) {
        const teams: string[][] = [[], []];
        const totals = [0, 0];
        for (let i = 0; i < n; i++) {
            const side = (mask >> i) & 1;
            teams[side].push(players[i].id);
            totals[side] += players[i].rating;
        }
        if (teams[0].length !== n / 2) continue;
        const difference = Math.abs(totals[0] - totals[1]);
        if (difference < best - 1e-8) {
            best = difference;
            candidates.length = 0;
        }
        if (Math.abs(difference - best) < 1e-8) candidates.push({ teams, totals });
    }
    const selected = candidates[pick(candidates.length)];
    return {
        teams: selected.teams.map((t) => shuffled(t, pick)),
        totals: selected.totals,
    };
}

function roster(tx: Tx, id: string) {
    return rows<Seat>(
        tx,
        sql`WITH participation AS (
        SELECT player.value AS pid,count(*)::int AS games
        FROM ranked_rounds r INNER JOIN competitive_matches m ON m.id=r.match_id AND m.voided_at IS NULL CROSS JOIN LATERAL jsonb_array_elements(r.teams) team
          CROSS JOIN LATERAL jsonb_array_elements_text(team.value) player
        WHERE r.session_id=${id} AND r.match_id IS NOT NULL GROUP BY player.value
    )
    SELECT s.user_id id,coalesce(u.slug,s.user_id) slug,s.offline,coalesce(u.banned,true) banned,
        coalesce(m.rating,${WHR_SETTINGS.mean}) rating,coalesce(g.games,0) played
    FROM ranked_seats s LEFT JOIN users u ON s.user_id=u.id
        LEFT JOIN mmr_players m ON s.user_id=m.user_id LEFT JOIN participation g ON s.user_id=g.pid
    WHERE s.session_id=${id} ORDER BY s.joined_at,s.user_id`,
    );
}
async function room(tx: Tx, id: string) {
    const [s] = await rows<Room>(tx, sql`SELECT * FROM ranked_sessions WHERE id=${id}`);
    if (!s) fail("Session not found.", 404);
    const [round] = await rows<Round>(
        tx,
        sql`SELECT * FROM ranked_rounds WHERE session_id=${id} AND finished_at IS NULL`,
    );
    return { s, round };
}
export async function inspectSession(tx: Tx, id: string) {
    const { s, round } = await room(tx, id);
    const players = await roster(tx, id);
    const slugs = new Map(players.map((p) => [p.id, p.slug]));
    return {
        session: s,
        players,
        round: round
            ? {
                  ...round,
                  slugs: round.teams.map((t) => t.map((user) => slugs.get(user) ?? user)),
              }
            : null,
    };
}

export async function sessionAction(
    tx: Tx,
    season: Season,
    now: Date,
    input: z.infer<typeof sessionRequest>,
) {
    const q = sessionRequest.parse(input);
    if (season.mode !== "ranked" || season.ended) fail("Ranked is closed.");
    const [prior] = await rows<{
        session_id: string;
        actor: string;
        season_id: number;
        same: boolean;
    }>(
        tx,
        sql`
        SELECT session_id,actor,s.season_id,details=${JSON.stringify(q)}::jsonb AS same FROM ranked_session_events e
        JOIN ranked_sessions s ON e.session_id=s.id WHERE request_id=${q.requestId}`,
    );
    if (prior) {
        if (!prior.same || prior.actor !== q.executorId || prior.season_id !== season.id)
            fail("Request already used.");
        return inspectSession(tx, prior.session_id);
    }
    let id: string;
    if (q.action === "create") {
        const [session] = await rows<{ id: string }>(
            tx,
            sql`INSERT INTO ranked_sessions(season_id,name,host,size,opened_at)
            VALUES(${season.id},${q.name},${q.executorId},${q.size},${now.toISOString()}) RETURNING id`,
        );
        id = session.id;
    } else {
        id = q.sessionId;
        const { s, round } = await room(tx, id);
        if (s.closed_at || s.season_id !== season.id) fail("Session is closed.");
        if (s.version !== q.version) fail("Session changed. Refresh before continuing.");
        const players = await roster(tx, id);
        if (round && !["disconnect", "reconnect", "cancel"].includes(q.action))
            fail("Resolve or cancel the current round before changing the roster.");
        if ("player" in q) {
            const user = players.find((u) => u.slug === q.player);
            if (!user) fail("Player is not in this session.", 400);
            if (q.action === "disconnect" || q.action === "reconnect") {
                if (q.action === "reconnect" && user.banned) fail("Account unavailable.");
                await tx.execute(
                    sql`UPDATE ranked_seats SET offline=${q.action === "disconnect"} WHERE user_id=${user.id}`,
                );
            } else {
                if (q.action === "substitute" && q.replacement === q.player)
                    fail("Select a different substitute.", 400);
                await tx.execute(sql`DELETE FROM ranked_seats WHERE user_id=${user.id}`);
            }
        }
        if (q.action === "join" || q.action === "substitute") {
            const slugs = q.action === "join" ? q.players : [q.replacement];
            const found = await resolvePlayers(tx, slugs);
            if (found.size !== slugs.length) fail("Duplicate participant.", 400);
            for (const { id: userId } of found.values()) {
                const [joined] = await rows(
                    tx,
                    sql`INSERT INTO ranked_seats(user_id,session_id)
                    VALUES(${userId},${id}) ON CONFLICT DO NOTHING RETURNING user_id`,
                );
                if (!joined) fail("A player is already seated in a session.");
            }
        } else if (q.action === "start") {
            const available = players.filter((p) => !p.banned && !p.offline);
            const preferred = q.players;
            const selected = preferred
                ? available.filter((p) => preferred.includes(p.slug))
                : shuffled(available, randomInt)
                      .sort((a, b) => a.played - b.played)
                      .slice(0, s.size * 2);
            if (
                selected.length !== s.size * 2 ||
                (preferred && selected.length !== preferred.length)
            )
                fail("Choose a full roster of distinct, available accounts.");
            await resolvePlayers(
                tx,
                selected.map((p) => p.slug),
            );
            const { teams, totals } = balance(selected);
            await tx.execute(sql`INSERT INTO ranked_rounds(session_id,teams,team_totals,started_at)
                VALUES(${id},${JSON.stringify(teams)}::jsonb,${JSON.stringify(totals)}::jsonb,${now.toISOString()})`);
        } else if (q.action === "cancel") {
            if (!round) fail("There is no active round.");
            await tx.execute(
                sql`UPDATE ranked_rounds SET finished_at=${now.toISOString()},cancellation=${q.reason} WHERE id=${round.id}`,
            );
        } else if (q.action === "close") {
            await tx.execute(
                sql`UPDATE ranked_sessions SET closed_at=${now.toISOString()} WHERE id=${id}`,
            );
            await tx.execute(sql`DELETE FROM ranked_seats WHERE session_id=${id}`);
        }
        await tx.execute(
            sql`UPDATE ranked_sessions SET version=version+1 WHERE id=${id}`,
        );
    }
    await tx.execute(sql`INSERT INTO ranked_session_events(request_id,session_id,actor,details)
        VALUES(${q.requestId},${id},${q.executorId},${JSON.stringify(q)}::jsonb)`);
    return inspectSession(tx, id);
}

/** A session never rates a game automatically. Only the staff result transaction can finish one. */
export async function confirmRound(
    tx: Tx,
    season: Season,
    now: Date,
    teams: string[][],
    kind: string,
    at: Date,
    matchId: string,
    actor: string,
    roundId?: string,
    originalId?: string,
) {
    const [linked] = originalId
        ? await rows<Round>(
              tx,
              sql`SELECT * FROM ranked_rounds WHERE match_id=${originalId}`,
          )
        : [];
    if (originalId && roundId && roundId !== linked?.id)
        fail("Corrections cannot move between rounds.");
    if (!roundId && !linked) {
        if (kind === "ranked" && !originalId) {
            const [seated] = await rows(
                tx,
                sql`SELECT 1 FROM ranked_seats WHERE user_id IN
              (SELECT jsonb_array_elements_text(${JSON.stringify(teams.flat())}::jsonb)) LIMIT 1`,
            );
            if (seated) fail("Supply the active Ranked round for seated players.");
        }
        return;
    }
    const [round] = linked
        ? [linked]
        : await rows<Round>(tx, sql`SELECT * FROM ranked_rounds WHERE id=${roundId}`);
    if (kind !== "ranked" || !round || (!linked && round.finished_at))
        fail("Unknown or finished Ranked round.");
    const { s } = await room(tx, round.session_id);
    if (!linked && (s.season_id !== season.id || s.closed_at))
        fail("Wrong session season.");
    if (at < round.started_at || (linked?.finished_at && at > linked.finished_at))
        fail("Play time outside this round.");
    if (
        teams.length !== round.teams.length ||
        teams.some(
            (team, i) =>
                team.length !== round.teams[i].length ||
                team.some((p) => !round.teams[i].includes(p)),
        )
    )
        fail("Use the confirmed roster and team order.");
    if (!linked) {
        const players = await roster(tx, s.id);
        if (
            teams
                .flat()
                .some(
                    (id) => !players.some((p) => p.id === id && !p.offline && !p.banned),
                )
        )
            fail("Reconnect the player or cancel this round without rating it.");
    }
    await tx.execute(
        sql`UPDATE ranked_rounds SET match_id=${matchId},finished_at=coalesce(finished_at,${now.toISOString()}) WHERE id=${round.id}`,
    );
    await tx.execute(sql`UPDATE ranked_sessions SET version=version+1 WHERE id=${s.id}`);
    await tx.execute(sql`INSERT INTO ranked_session_events(request_id,session_id,actor,details)
        VALUES(${`result:${matchId}`},${s.id},${actor},${JSON.stringify({ action: "result", roundId: round.id, matchId })}::jsonb)`);
}
