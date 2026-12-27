import { sql } from "drizzle-orm";
import { WHR_SETTINGS } from "../../../../shared/types/competitive";
import type {
    DiscordRankedPlayer,
    DiscordRatingChange,
} from "../../../../shared/types/rankedDiscord";
import { db } from "../db";
import { qualification } from "./qualification";
import { historyFor } from "./ratings";
import { active } from "./seasons";
import { readSnapshot, rows } from "./store";

type HistoryRow = {
    id: string;
    action: DiscordRatingChange["action"];
    occurred_at: Date;
    played_on: string | null;
    kind: DiscordRatingChange["kind"];
    direct: boolean;
    before_rating: number;
    after_rating: number;
};

/** The parent private API authenticates the trusted bot. Resolve its caller's
 * Discord identity server-side and never accept a target slug for self reads. */
export function discordRankedPlayer(
    discordId: string,
    view: "status" | "history",
    before?: string,
): Promise<DiscordRankedPlayer> {
    return readSnapshot(db, async (tx) => {
        const [user] = await rows<{
            id: string;
            slug: string;
            username: string;
            banned: boolean;
        }>(
            tx,
            sql`SELECT u.id,u.slug,u.username,u.banned FROM user_auth_identity i
                JOIN users u ON u.id=i.user_id
                WHERE i.provider='discord' AND i.auth_id=${discordId}`,
        );
        if (!user)
            return {
                ok: false,
                message: "Connect your Discord account to a Resurviv account first.",
            };
        if (user.banned)
            return { ok: false, message: "Your game account is unavailable." };
        const season = await active(tx);
        const identity = {
            ok: true as const,
            slug: user.slug,
            username: user.username || user.slug,
            seasonName: season.name,
        };
        if (season.mode !== "ranked" || season.ended)
            return { ...identity, hidden: true };
        const [time] = await rows<{ at: Date }>(tx, sql`SELECT now() AS at`);
        const status = await qualification(tx, season, user.id, time.at);
        const [mmr] = await rows<{ rating: number; games: number }>(
            tx,
            sql`SELECT rating,games FROM mmr_players WHERE user_id=${user.id}`,
        );
        const history =
            view === "history"
                ? ((await historyFor(tx, user.id, before)) as HistoryRow[])
                : [];
        const page = history.slice(0, 15);
        return {
            ...identity,
            hidden: false,
            rating: mmr?.rating ?? WHR_SETTINGS.mean,
            lifetimeGames: mmr?.games ?? 0,
            status: {
                placements: status.placements,
                games: status.games,
                ranked: status.ranked,
                qualified: status.qualified,
                inactive: status.inactive,
                lastRankedAt: status.lastRankedAt?.toISOString() ?? null,
            },
            changes: page.map((h) => ({
                id: String(h.id),
                action: h.action,
                occurredAt: h.occurred_at.toISOString(),
                playedOn: h.played_on,
                kind: h.kind,
                direct: h.direct,
                before: h.before_rating,
                after: h.after_rating,
            })),
            nextBefore: history.length > page.length ? String(page.at(-1)!.id) : null,
        };
    });
}
