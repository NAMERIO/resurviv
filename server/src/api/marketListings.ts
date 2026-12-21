import { and, eq, inArray, or, sql } from "drizzle-orm";
import { isSkinLocked, lockedSkins } from "../../../shared/defs/gameObjects/unlockDefs";
import { marketListingDurationMs } from "../../../shared/utils/marketPricing";
import {
    auctionListingTable,
    itemsTable,
    marketListingTable,
    usersTable,
} from "./db/schema";
import { deliverMarketItem, recipientOwnsFamily } from "./progressiveMarketplace";

export async function expireMarketListings(tx: any, targetUserId?: string) {
    const cutoff = new Date(Date.now() - marketListingDurationMs);
    const expiredNow = await tx
        .update(marketListingTable)
        .set({
            status: "expired",
            canceledAt: new Date(),
        })
        .where(
            and(
                eq(marketListingTable.status, "active"),
                or(
                    sql`${marketListingTable.createdAt} <= ${cutoff}`,
                    inArray(marketListingTable.itemType, [...lockedSkins]),
                ),
            ),
        )
        .returning({
            sellerUserId: marketListingTable.sellerUserId,
            itemId: marketListingTable.itemId,
            itemType: marketListingTable.itemType,
            itemMaker: marketListingTable.itemMaker,
            itemKills: marketListingTable.itemKills,
            itemWins: marketListingTable.itemWins,
            itemHolders: marketListingTable.itemHolders,
            progressiveStyles: marketListingTable.progressiveStyles,
            progressiveKills: marketListingTable.progressiveKills,
        });

    if (expiredNow.length === 0) {
        return [];
    }

    for (const listing of expiredNow) {
        if (listing.progressiveStyles) {
            await deliverMarketItem(tx, listing, listing.sellerUserId, "Item expired");
        }
    }
    const ordinary = expiredNow.filter((listing: any) => !listing.progressiveStyles);
    if (ordinary.length)
        await tx
            .insert(itemsTable)
            .values(
                ordinary.map(
                    (listing: {
                        sellerUserId: string;
                        itemId: string;
                        itemType: string;
                        itemMaker: string;
                        itemKills: number;
                        itemWins: number;
                        itemHolders: number;
                    }) => ({
                        id: listing.itemId,
                        userId: listing.sellerUserId,
                        type: listing.itemType,
                        maker: listing.itemMaker,
                        kills: listing.itemKills,
                        wins: listing.itemWins,
                        holders: listing.itemHolders,
                        source: "Item expired",
                        timeAcquired: Date.now(),
                    }),
                ),
            )
            .onConflictDoNothing();

    if (!targetUserId) {
        return [];
    }

    return expiredNow
        .filter(
            (listing: { sellerUserId: string; itemType: string }) =>
                listing.sellerUserId === targetUserId,
        )
        .map((listing: { sellerUserId: string; itemType: string }) => listing.itemType);
}

export async function expireAuctionListings(tx: any) {
    const cutoff = new Date(Date.now() - marketListingDurationMs);
    const expiredAuctions = await tx
        .select()
        .from(auctionListingTable)
        .where(
            and(
                eq(auctionListingTable.status, "active"),
                or(
                    sql`${auctionListingTable.createdAt} <= ${cutoff}`,
                    inArray(auctionListingTable.itemType, [...lockedSkins]),
                ),
            ),
        )
        .for("update");

    for (const auction of expiredAuctions) {
        // The winner may have acquired this outfit since placing their bid.
        const locked =
            isSkinLocked(auction.itemType) ||
            (!!auction.highestBidUserId &&
                (await recipientOwnsFamily(
                    tx,
                    auction.highestBidUserId,
                    auction.itemType,
                )));
        const sold = !locked && !!auction.highestBidUserId && auction.highestBid > 0;
        await tx
            .update(auctionListingTable)
            .set({
                status: locked ? "cancelled" : sold ? "sold" : "expired",
                soldAt: sold ? new Date() : auction.soldAt,
                canceledAt: !sold ? new Date() : auction.canceledAt,
            })
            .where(eq(auctionListingTable.id, auction.id));

        if (sold) {
            await deliverMarketItem(tx, auction, auction.highestBidUserId, "auction_win");

            await tx
                .update(usersTable)
                .set({
                    gpBalance: sql`${usersTable.gpBalance} + ${auction.highestBid}`,
                })
                .where(eq(usersTable.id, auction.sellerUserId));
        } else {
            if (locked && auction.highestBidUserId && auction.highestBid > 0) {
                await tx
                    .update(usersTable)
                    .set({
                        gpBalance: sql`${usersTable.gpBalance} + ${auction.highestBid}`,
                    })
                    .where(eq(usersTable.id, auction.highestBidUserId));
            }
            await deliverMarketItem(
                tx,
                auction,
                auction.sellerUserId,
                locked ? "auction_cancel" : "auction_expired",
            );
        }
    }
}

export async function cancelSellerListings(tx: any, sellerUserId: string) {
    const canceledListings = await tx
        .update(marketListingTable)
        .set({
            status: "cancelled",
            canceledAt: new Date(),
        })
        .where(
            and(
                eq(marketListingTable.sellerUserId, sellerUserId),
                eq(marketListingTable.status, "active"),
            ),
        )
        .returning({
            itemId: marketListingTable.itemId,
            itemType: marketListingTable.itemType,
            itemMaker: marketListingTable.itemMaker,
            itemKills: marketListingTable.itemKills,
            itemWins: marketListingTable.itemWins,
            itemHolders: marketListingTable.itemHolders,
            progressiveStyles: marketListingTable.progressiveStyles,
            progressiveKills: marketListingTable.progressiveKills,
        });

    const canceledAuctions = await tx
        .update(auctionListingTable)
        .set({
            status: "cancelled",
            canceledAt: new Date(),
        })
        .where(
            and(
                eq(auctionListingTable.sellerUserId, sellerUserId),
                eq(auctionListingTable.status, "active"),
            ),
        )
        .returning({
            itemId: auctionListingTable.itemId,
            itemType: auctionListingTable.itemType,
            itemMaker: auctionListingTable.itemMaker,
            itemKills: auctionListingTable.itemKills,
            itemWins: auctionListingTable.itemWins,
            itemHolders: auctionListingTable.itemHolders,
            progressiveStyles: auctionListingTable.progressiveStyles,
            progressiveKills: auctionListingTable.progressiveKills,
            highestBid: auctionListingTable.highestBid,
            highestBidUserId: auctionListingTable.highestBidUserId,
        });

    for (const auction of canceledAuctions) {
        if (auction.highestBidUserId && auction.highestBid > 0) {
            await tx
                .update(usersTable)
                .set({
                    gpBalance: sql`${usersTable.gpBalance} + ${auction.highestBid}`,
                })
                .where(eq(usersTable.id, auction.highestBidUserId));
        }
    }

    const returnedItems = [
        ...canceledListings.map((listing: any) => ({
            ...listing,
            source: "market_cancel",
        })),
        ...canceledAuctions.map((auction: any) => ({
            ...auction,
            source: "auction_cancel",
        })),
    ];

    for (const item of returnedItems) {
        if (item.progressiveStyles) {
            await deliverMarketItem(tx, item, sellerUserId, item.source);
        }
    }
    const ordinary = returnedItems.filter((item) => !item.progressiveStyles);
    if (ordinary.length > 0) {
        await tx
            .insert(itemsTable)
            .values(
                ordinary.map((item) => ({
                    id: item.itemId,
                    userId: sellerUserId,
                    type: item.itemType,
                    maker: item.itemMaker,
                    kills: item.itemKills,
                    wins: item.itemWins,
                    holders: item.itemHolders,
                    source: item.source,
                    timeAcquired: Date.now(),
                })),
            )
            .onConflictDoNothing();
    }

    return {
        listings: canceledListings.length,
        auctions: canceledAuctions.length,
    };
}
