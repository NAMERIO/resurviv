import { and, eq, gt, inArray } from "drizzle-orm";
import {
    FreeFallTicket,
    isFreeFallTicketLive,
} from "../../../../shared/defs/gameObjects/freeFallTicketDefs";
import type { FreeFallTicketState } from "../../../../shared/types/user";
import { logFreeFallTicketToDiscord } from "../../utils/shopLogging";
import { db } from "../db";
import {
    freeFallTicketRedemptionsTable,
    freeFallTicketsTable,
    usersTable,
} from "../db/schema";

export async function grantFreeFallTickets(params: {
    finderUserId: string;
    gameId: string;
    recipientUserIds: string[];
}) {
    if (!isFreeFallTicketLive()) return [];

    const { finderUserId, gameId, recipientUserIds } = params;
    const recipients = await db
        .select({ id: usersTable.id, slug: usersTable.slug })
        .from(usersTable)
        .where(
            and(inArray(usersTable.id, recipientUserIds), eq(usersTable.banned, false)),
        );

    if (recipients.length === 0) return [];

    const granted = await db
        .insert(freeFallTicketsTable)
        .values(
            recipients.map((recipient) => ({
                userId: recipient.id,
                finderUserId,
                gameId,
                expiresAt: new Date(FreeFallTicket.expiresAt),
            })),
        )
        .onConflictDoNothing({ target: freeFallTicketsTable.userId })
        .returning({ userId: freeFallTicketsTable.userId });

    const grantedUserIds = granted.map((row) => row.userId);
    if (grantedUserIds.length > 0) {
        const grantedSet = new Set(grantedUserIds);
        void logFreeFallTicketToDiscord({
            finderSlug:
                recipients.find((recipient) => recipient.id === finderUserId)?.slug ??
                finderUserId,
            recipientSlugs: recipients
                .filter((recipient) => grantedSet.has(recipient.id))
                .map((recipient) => recipient.slug),
        });
    }
    return grantedUserIds;
}

export function getActiveTicket(tx: any, userId: string) {
    return tx.query.freeFallTicketsTable.findFirst({
        where: and(
            eq(freeFallTicketsTable.userId, userId),
            gt(freeFallTicketsTable.expiresAt, new Date()),
        ),
        columns: { userId: true, expiresAt: true },
    }) as Promise<{ userId: string; expiresAt: Date } | undefined>;
}

export async function getFreeFallTicketState(
    userId: string,
): Promise<FreeFallTicketState | null> {
    const ticket = await getActiveTicket(db, userId);
    if (!ticket) return null;

    return { expiresAt: ticket.expiresAt.getTime() };
}

export async function recordRedemption(
    tx: any,
    redemption: {
        userId: string;
        kind: "bundle";
        referenceId: string;
    },
) {
    await tx.insert(freeFallTicketRedemptionsTable).values(redemption);
}
