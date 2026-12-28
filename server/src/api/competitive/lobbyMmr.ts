import { sql } from "drizzle-orm";
import { WHR_SETTINGS } from "../../../../shared/types/competitive";
import { inactivityMs } from "./qualification";
import { rows, type Tx } from "./store";

/** Null means Ranked is closed; a null entry means an unranked player. */
export type LobbyMmrSnapshot = ReadonlyMap<string, number | null> | null;

/** Read only the authenticated occupants, and only in an open Ranked season. */
export async function readLobbyMmr(
    tx: Tx,
    userIds: readonly string[],
    now = new Date(),
): Promise<LobbyMmrSnapshot> {
    const ids = [...new Set(userIds)];
    const result = await rows<{ userId: string | null; rating: number | null }>(
        tx,
        sql`
        SELECT u.id AS "userId",
            CASE WHEN NOT u.banned AND r.games >= ${WHR_SETTINGS.placementGames}
                AND r.last_ranked_at > ${new Date(+now - inactivityMs).toISOString()}
                AND r.last_ranked_at <= ${now.toISOString()}
                THEN m.rating ELSE NULL END AS rating
        FROM competitive_seasons s
        LEFT JOIN users u ON u.id IN (
            SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)
        )
        LEFT JOIN ranked_players r ON r.user_id=u.id AND r.season_id=s.id
        LEFT JOIN mmr_players m ON m.user_id=u.id
        WHERE s.mode='ranked' AND s.ended_at IS NULL
            AND s.created_at <= ${now.toISOString()}`,
    );
    if (!result.length) return null;
    const ratings = new Map<string, number | null>(ids.map((id) => [id, null]));
    for (const row of result) {
        if (row.userId && typeof row.rating === "number" && Number.isFinite(row.rating)) {
            ratings.set(row.userId, Math.round(row.rating));
        }
    }
    return ratings;
}

/** Internal-only exact lifetime ratings for team balancing. Never serialize this
 * map to a lobby client: unqualified players still have a permanent rating. */
export async function readLobbyShuffleRatings(
    tx: Tx,
    userIds: readonly string[],
    now = new Date(),
): Promise<ReadonlyMap<string, number> | null> {
    const ids = [...new Set(userIds)];
    const result = await rows<{ userId: string | null; rating: number | null }>(
        tx,
        sql`
        SELECT u.id AS "userId", m.rating
        FROM competitive_seasons s
        LEFT JOIN users u ON NOT u.banned AND u.id IN (
            SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)
        )
        LEFT JOIN mmr_players m ON m.user_id=u.id
        WHERE s.mode='ranked' AND s.ended_at IS NULL
            AND s.created_at <= ${now.toISOString()}`,
    );
    if (!result.length) return null;
    const ratings = new Map<string, number>();
    for (const row of result) {
        if (
            row.userId &&
            row.rating !== null &&
            Number.isFinite(row.rating) &&
            row.rating >= 0
        ) {
            ratings.set(row.userId, row.rating);
        }
    }
    return ratings;
}

// Hide old ratings immediately after a transition in this API process.
// Periodic refresh covers changes made by another process.
const seasonListeners = new Set<() => void>();
export function onLobbyMmrSeasonChange(listener: () => void) {
    seasonListeners.add(listener);
    return () => seasonListeners.delete(listener);
}
export function notifyLobbyMmrSeasonChange() {
    for (const listener of seasonListeners) {
        try {
            listener();
        } catch {
            // A disconnected lobby must not make a committed transition fail.
        }
    }
}

export function lobbyMmrValue(
    snapshot: LobbyMmrSnapshot,
    userId: string | null,
    occupiesTeamSlot: boolean,
): number | null | undefined {
    if (!snapshot || !occupiesTeamSlot) return undefined;
    return userId ? (snapshot.get(userId) ?? null) : null;
}

/** Standard team state is never blocked by a slow or failed rating query. */
export class LobbyMmrRefresh {
    private revision = 0;
    private pending = false;
    private running = false;
    private lastPoll = -Infinity;
    private lastKey = "hidden";

    constructor(
        private readonly occupants: () => readonly string[] | null,
        private readonly read: (ids: readonly string[]) => Promise<LobbyMmrSnapshot>,
        private readonly publish: (snapshot: LobbyMmrSnapshot) => void,
        private readonly intervalMs = 5000,
        private readonly timeoutMs = 2000,
    ) {}

    stateChanged() {
        this.revision++;
        this.lastKey = "hidden";
        this.publish(null);
        this.pending = this.occupants() !== null;
        this.refresh();
    }

    poll(now: number) {
        if (
            !this.running &&
            now - this.lastPoll >= this.intervalMs &&
            this.occupants() !== null
        ) {
            this.pending = true;
            this.refresh();
        }
    }

    private refresh() {
        if (this.running || !this.pending) return;
        this.pending = false;
        const ids = this.occupants();
        if (ids === null) return;
        this.running = true;
        this.lastPoll = Date.now();
        const revision = this.revision;
        let expired = false;
        const apply = (snapshot: LobbyMmrSnapshot) => {
            if (revision !== this.revision || this.occupants() === null) return;
            const key =
                snapshot === null ? "hidden" : JSON.stringify([...snapshot].sort());
            if (key === this.lastKey) return;
            this.lastKey = key;
            this.publish(snapshot);
        };
        const timer = setTimeout(() => {
            expired = true;
            apply(null);
        }, this.timeoutMs);
        void Promise.resolve()
            .then(() => this.read(ids))
            .then((snapshot) => {
                if (!expired) apply(snapshot);
            })
            .catch(() => apply(null))
            .finally(() => {
                clearTimeout(timer);
                this.running = false;
                this.refresh();
            });
    }
}
