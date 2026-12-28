import { sql } from "drizzle-orm";
import { z } from "zod";
import {
    CLAN_WAR_MIN_TEAM_SIZE,
    canonicalOfficialKind,
    type zAddCompetitiveMatch,
    zCompetitiveResult,
    zOfficialKind,
    type zVoidCompetitiveMatch,
} from "../../../../shared/types/competitive";
import { resolvePlayers } from "./players";
import { refreshQualification } from "./qualification";
import { replay } from "./ratings";
import { confirmRound } from "./sessions";
import { fail, rows, type Tx } from "./store";

type Result = z.infer<typeof zAddCompetitiveMatch>;
type Options = { seasonId?: number; replacesMatchId?: string };
export type Season = {
    id: number;
    name: string;
    mode: string;
    started: Date;
    ended: Date | null;
};
type Saved = {
    id: string;
    season_id: number;
    reference: string;
    note: string;
    teams: string[][];
    voided_at: Date | null;
    kind: string;
    played_at: Date | null;
    played_on: string;
};

async function find(tx: Tx, id: string) {
    const [m] = await rows<Saved>(
        tx,
        sql`SELECT * FROM competitive_matches WHERE id=${id}`,
    );
    if (!m || m.season_id <= 0) fail("Rated match not found.", 404);
    return m;
}
async function markVoid(tx: Tx, id: string, actor: string, reason: string) {
    await tx.execute(
        sql`UPDATE competitive_matches SET voided_at=clock_timestamp(),void_reason=${reason},voided_by=${actor} WHERE id=${id}`,
    );
}

export async function record(
    tx: Tx,
    season: Season,
    now: Date,
    input: Result,
    options: Options = {},
) {
    const [retry] = await rows<{
        id: string;
        reference: string;
        submitted_by: string;
        same: boolean;
    }>(
        tx,
        sql`SELECT m.id,m.reference,m.submitted_by,
          (m.slugs=${JSON.stringify(input.teams)}::jsonb AND m.played_on=${input.playedOn}
          AND m.scores IS NOT DISTINCT FROM ${input.scores ? JSON.stringify(input.scores) : null}::jsonb
          AND m.winner_team IS NOT DISTINCT FROM ${input.winnerTeam ?? null}::int
          AND m.replaces_id IS NOT DISTINCT FROM ${options.replacesMatchId ?? null}::uuid
          AND (${input.kind ?? null}::text IS NULL OR (CASE WHEN m.kind='rated_scrim' THEN 'ranked' ELSE m.kind END)=${input.kind === "rated_scrim" ? "ranked" : (input.kind ?? null)})
          AND (${input.playedAt ?? null}::text IS NULL OR m.played_at=${input.playedAt ?? null}::timestamptz)
          AND (${options.seasonId ?? null}::int IS NULL OR m.season_id=${options.seasonId ?? null}::int)
          AND (m.replaces_id IS NOT NULL OR m.reference=${input.reference})) AS same
          FROM competitive_matches m WHERE request_id=${input.requestId}`,
    );
    if (retry) {
        if (!retry.same || retry.submitted_by !== input.executorId)
            fail("Request identifier in use.");
        return { id: retry.id, reference: retry.reference, duplicate: true };
    }
    const result = zCompetitiveResult.safeParse(input);
    if (!result.success) fail(result.error.issues[0].message, 400);
    if (input.forfeit !== undefined && input.forfeit !== false)
        fail("Forfeits are unrated.", 400);
    const original = options.replacesMatchId
        ? await find(tx, options.replacesMatchId)
        : null;
    if (original?.voided_at) fail("Already voided or replaced.");
    const seasonId = original?.season_id ?? season.id;
    if (options.seasonId != null && options.seasonId !== seasonId)
        fail("Select the current season and refresh.");
    const kind = zOfficialKind.safeParse(input.kind ?? original?.kind);
    if (!kind.success) fail("Select Ranked Session, Tournament or Clan War.", 400);
    if (
        kind.data === "clan_war" &&
        result.data.teams.some((team) => team.length < CLAN_WAR_MIN_TEAM_SIZE)
    )
        fail("Clan wars require at least 2 players per team (2v2 minimum).", 400);
    const period =
        seasonId === season.id
            ? season
            : (
                  await rows<Season>(
                      tx,
                      sql`SELECT id,name,mode,created_at AS started,ended_at AS ended
        FROM competitive_seasons WHERE id=${seasonId}`,
                  )
              )[0];
    const canonical = canonicalOfficialKind(kind.data);
    // Clan Seasons rate the very same session type but store the legacy non-placement
    // classification. This keeps old histories and inactivity semantics intact.
    const storedKind =
        canonical === "ranked" && period.mode !== "ranked" ? "rated_scrim" : canonical;
    if (canonical === "ranked" && period.mode !== "ranked" && input.roundId)
        fail("Live Ranked round rosters are only available during Ranked Seasons.", 400);
    const exact =
        input.playedAt ??
        (original?.played_on === input.playedOn
            ? original.played_at?.toISOString()
            : undefined);
    if (
        storedKind === "ranked" &&
        !exact &&
        input.playedOn !== now.toISOString().slice(0, 10) &&
        !original
    )
        fail("Supply the exact play time for a backdated Ranked result.", 400);
    // Preserve the original UTC day. Never turn a late submission into activity today.
    const at = new Date(
        exact ??
            (input.playedOn === now.toISOString().slice(0, 10)
                ? now.toISOString()
                : `${input.playedOn}T00:00:00Z`),
    );
    if (
        !z.iso.date().safeParse(input.playedOn).success ||
        !Number.isFinite(at.getTime()) ||
        at > now ||
        at.toISOString().slice(0, 10) !== input.playedOn
    )
        fail("Invalid or future match time.", 400);
    if (!original && (season.ended || season.mode === "legacy"))
        fail("Open a new season first.");
    if (
        period.mode !== "legacy" &&
        (at < period.started || (period.ended && at >= period.ended))
    )
        fail("The play time falls outside the selected season.");
    if (original) {
        const [excluded] = await rows(
            tx,
            sql`SELECT 1 FROM mmr_excluded WHERE match_id=${original.id}`,
        );
        if (excluded) fail("Demo and test records cannot be converted into rated games.");
    }
    const bySlug = await resolvePlayers(tx, result.data.teams.flat());
    const teams = result.data.teams.map((t) => t.map((slug) => bySlug.get(slug)!.id));
    const reference = original?.reference ?? input.reference;
    if (original)
        await markVoid(
            tx,
            original.id,
            input.executorId,
            "Replaced by staff correction.",
        );
    const [dup] = await rows(
        tx,
        sql`SELECT 1 FROM competitive_matches WHERE season_id=${seasonId} AND reference=${reference} AND voided_at IS NULL`,
    );
    if (dup) fail("Reference already recorded. Correct or void the original result.");
    const [saved] = await rows<{ id: string }>(
        tx,
        sql`INSERT INTO competitive_matches
        (season_id,reference,request_id,played_on,played_at,teams,slugs,scores,winner_team,note,submitted_by,kind,replaces_id)
        VALUES (${seasonId},${reference},${input.requestId},${input.playedOn},${at.toISOString()},
        ${JSON.stringify(teams)}::jsonb,${JSON.stringify(result.data.teams)}::jsonb,
        ${input.scores ? JSON.stringify(input.scores) : null}::jsonb,${input.winnerTeam ?? null},${original?.note ?? input.note},
        ${input.executorId},${storedKind},${original?.id ?? null}) RETURNING id`,
    );
    await confirmRound(
        tx,
        season,
        now,
        teams,
        storedKind,
        at,
        saved.id,
        input.executorId,
        input.roundId,
        original?.id,
    );
    const games = await replay(tx, {
        action: original ? "correct" : "add",
        actor: input.executorId,
        matchId: saved.id,
        direct: [
            ...teams.flat(),
            ...(original && Array.isArray(original.teams) ? original.teams.flat() : []),
        ],
    });
    await refreshQualification(tx, games, seasonId);
    return { id: saved.id, reference, duplicate: false };
}

export async function voidResult(tx: Tx, input: z.infer<typeof zVoidCompetitiveMatch>) {
    const original = await find(tx, input.matchId);
    if (original.voided_at) return;
    await markVoid(tx, original.id, input.executorId, input.reason);
    const games = await replay(tx, {
        action: "void",
        actor: input.executorId,
        matchId: original.id,
        direct: Array.isArray(original.teams) ? original.teams.flat() : [],
    });
    await refreshQualification(tx, games, original.season_id);
}
