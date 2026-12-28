import { sql } from "drizzle-orm";
import {
    type CompetitiveBoard,
    canonicalOfficialKind,
    type OfficialKind,
    officialMatchLabel,
    WHR_SETTINGS,
} from "../../../../shared/types/competitive";
import type { Season } from "./matches";
import { standings } from "./qualification";
import { active, describe, publicPlayer } from "./seasons";
import { fail, rows, type Tx } from "./store";

type Feed = {
    id: string;
    reference: string;
    played_on: string;
    played_at: Date | null;
    round_id: string | null;
    teams: string[][];
    slugs: string[][];
    scores: number[] | null;
    winner_team: number | null;
    note: string;
    kind: OfficialKind | "legacy";
};
export async function board(
    tx: Tx,
    id?: number,
    matchOffset = 0,
): Promise<CompetitiveBoard> {
    const s =
        id === undefined
            ? await active(tx)
            : (
                  await rows<Season>(
                      tx,
                      sql`SELECT id,name,mode,created_at AS started,ended_at AS ended FROM competitive_seasons WHERE id=${id}`,
                  )
              )[0];
    if (!s) fail("Competitive season not found.", 404);
    const [time] = await rows<{ at: Date; updated_at: Date | null }>(
        tx,
        sql`SELECT now() AS at,updated_at FROM competitive_seasons WHERE id=${s.id}`,
    );
    let players: CompetitiveBoard["players"] = [];
    if (s.ended || s.mode === "legacy") {
        const [archive] = await rows<{ standings: CompetitiveBoard["players"] }>(
            tx,
            sql`SELECT standings FROM ranked_archives WHERE season_id=${s.id}`,
        );
        players = archive?.standings ?? [];
    } else if (s.mode === "ranked") {
        players = (await standings(tx, s, time.at)).map(publicPlayer);
    }
    const history = await rows<Feed>(
        tx,
        sql`SELECT m.id,m.reference,m.played_on,m.played_at, (SELECT r.id FROM ranked_rounds r WHERE r.match_id=m.id) AS round_id,m.teams,m.slugs,m.scores,m.winner_team,m.note,m.kind FROM competitive_matches m
        WHERE season_id=${s.id} AND voided_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM mmr_review f WHERE f.match_id=m.id)
        AND NOT EXISTS (SELECT 1 FROM mmr_excluded x WHERE x.match_id=m.id)
        ORDER BY played_on DESC,created_at DESC,id DESC LIMIT 26 OFFSET ${matchOffset}`,
    );
    const ids = history.flatMap((m) => m.teams.flat());
    const users = await rows<{ id: string; slug: string }>(
        tx,
        sql`SELECT id,slug FROM users WHERE id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))`,
    );
    const slugs = new Map(users.map((u) => [u.id, u.slug]));
    return {
        season: describe(s),
        updatedAt: time.updated_at?.toISOString() ?? null,
        placementGames: WHR_SETTINGS.placementGames,
        // Public standings display only the top 15. Full standings remain archived in the database.
        players: players
            .filter((p) => p.rank !== null)
            .sort((a, b) => a.rank! - b.rank!)
            .slice(0, 15),
        matches: history.slice(0, 25).map((m) => ({
            id: m.id,
            reference: m.reference,
            playedOn: m.played_on,
            playedAt: m.played_at?.toISOString() ?? null,
            roundId: m.round_id,
            kind: m.kind === "legacy" ? "legacy" : canonicalOfficialKind(m.kind),
            kindLabel:
                m.kind === "legacy" ? "Historical result" : officialMatchLabel(m.kind),
            teams: m.teams.map((team, i) =>
                team.map((p, j) => slugs.get(p) ?? m.slugs[i][j]),
            ),
            scores: m.scores,
            winnerTeam: m.winner_team,
            note: m.note,
            voidReason: null,
        })),
        matchOffset,
        hasMoreMatches: history.length > 25,
    };
}
