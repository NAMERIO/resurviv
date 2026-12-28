import { sql } from "drizzle-orm";
import type {
    CompetitiveEditorReview,
    CompetitiveEditorRewards,
    CompetitiveEditorRound,
} from "../../../../shared/types/competitive";
import { db } from "../db";
import { active } from "./seasons";
import { readSnapshot, rows } from "./store";

export function getEditorRounds(): Promise<CompetitiveEditorRound[]> {
    return readSnapshot(db, async (tx) => {
        const s = await active(tx);
        if (s.mode !== "ranked") return [];
        const rounds = await rows<{
            id: string;
            sessionName: string;
            startedAt: Date;
            teams: string[][];
            ready: boolean;
        }>(
            tx,
            sql`SELECT r.id,s.name AS "sessionName",r.started_at AS "startedAt",r.teams,
            NOT EXISTS (
                SELECT 1 FROM jsonb_array_elements(r.teams) AS side(t)
                CROSS JOIN LATERAL jsonb_array_elements_text(side.t) AS member(uid)
                LEFT JOIN users u ON u.id=member.uid
                LEFT JOIN ranked_seats seat ON seat.user_id=member.uid AND seat.session_id=s.id
                WHERE u.id IS NULL OR u.banned OR seat.user_id IS NULL OR seat.offline
            ) AS ready
            FROM ranked_rounds r JOIN ranked_sessions s ON s.id=r.session_id
            WHERE s.season_id=${s.id} AND s.closed_at IS NULL AND r.finished_at IS NULL
            ORDER BY r.started_at,r.id`,
        );
        const ids = rounds.flatMap((r) => r.teams.flat());
        const players = await rows<{ id: string; slug: string }>(
            tx,
            sql`SELECT id,slug FROM users WHERE id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))`,
        );
        const byId = new Map(players.map((p) => [p.id, p.slug]));
        return rounds.map((r) => ({
            id: r.id,
            sessionName: r.sessionName,
            startedAt: r.startedAt.toISOString(),
            ready: r.ready,
            teams: r.teams.map((team) => team.map((id) => byId.get(id) ?? "")),
        }));
    });
}

export function getEditorReview(
    seasonId: number,
    offset: number,
): Promise<CompetitiveEditorReview> {
    return readSnapshot(db, async (tx) => {
        const entries = await rows<{
            id: string;
            reference: string;
            playedOn: string;
            playedAt: Date | null;
            teams: unknown;
            scores: unknown;
            winnerTeam: number | null;
            reason: string;
        }>(
            tx,
            sql`SELECT m.id,m.reference,m.played_on AS "playedOn",m.played_at AS "playedAt",
            m.slugs AS teams,m.scores,m.winner_team AS "winnerTeam",r.reason
            FROM mmr_review r JOIN competitive_matches m ON m.id=r.match_id
            WHERE m.season_id=${seasonId} AND m.voided_at IS NULL
            ORDER BY m.played_on,m.id LIMIT 51 OFFSET ${offset}`,
        );
        return {
            entries: entries.slice(0, 50).map((entry) => ({
                ...entry,
                playedAt: entry.playedAt?.toISOString() ?? null,
            })),
            offset,
            hasMore: entries.length > 50,
        };
    });
}

export function getEditorRewards(
    seasonId: number,
    offset: number,
): Promise<CompetitiveEditorRewards> {
    return readSnapshot(db, async (tx) => {
        const entries = await rows<{
            period: string;
            kind: string;
            place: number;
            gp: number;
            slug: string | null;
            paidAt: Date;
        }>(
            tx,
            sql`SELECT r.period,r.kind,r.place,r.gp,u.slug,r.paid_at AS "paidAt"
            FROM ranked_rewards r LEFT JOIN users u ON u.id=r.user_id
            WHERE r.season_id=${seasonId}
            ORDER BY r.paid_at DESC,r.period DESC,r.place LIMIT 51 OFFSET ${offset}`,
        );
        return {
            entries: entries.slice(0, 50).map((r) => ({
                ...r,
                paidAt: r.paidAt.toISOString(),
            })),
            offset,
            hasMore: entries.length > 50,
        };
    });
}
