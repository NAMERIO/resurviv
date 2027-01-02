import { and, eq, inArray, sql } from "drizzle-orm";
import { OutfitDefs } from "../../../shared/defs/gameObjects/outfitDefs";
import { CurrentPassType } from "../../../shared/defs/gameObjects/passDefs";
import { VerdigrisOutfit } from "../../../shared/verdigrisQuestRules";
import { Config } from "../config";
import type { db } from "./db";
import {
    auctionListingTable,
    itemsTable,
    type MarketListingTableSelect,
    marketListingTable,
    progressiveOutfitProgressTable as progressTable,
} from "./db/schema";

export function getProgressiveMarketFamily(itemType: string) {
    const progressive = OutfitDefs[itemType]?.progressive;

    if (!progressive) return null;

    const styles = Object.entries(OutfitDefs)
        .filter(
            ([, def]) =>
                def.progressive?.baseOutfit === progressive.baseOutfit &&
                def.progressive?.passType === progressive.passType,
        )
        .sort(([, a], [, b]) => a.progressive!.stage - b.progressive!.stage);

    return {
        baseOutfit: progressive.baseOutfit,
        passType: progressive.passType,
        stage: progressive.stage,
        styles,
        maxKills: Math.max(...styles.map(([, def]) => def.progressive!.requiredKills)),
    };
}

export function isProgressiveMarketSeasonOver(passType: string) {
    if (passType !== CurrentPassType) return true;

    if (!Config.battlePassEndDate) return false;

    const endDate = Date.parse(Config.battlePassEndDate);

    return Number.isFinite(endDate) && Date.now() >= endDate;
}

export function canListProgressiveOutfit(
    itemType: string,
    kills: number,
    complete = false,
) {
    const family = getProgressiveMarketFamily(itemType);

    if (!family) return true;

    if (family.stage !== 1) return false;
    if (family.baseOutfit === VerdigrisOutfit) return complete;

    if (!Number.isInteger(kills) || kills < 0) return false;

    return kills >= family.maxKills || isProgressiveMarketSeasonOver(family.passType);
}
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function lockProgressiveInventory(tx: Transaction, userId: string) {
    await tx.execute(
        sql`SELECT pg_advisory_xact_lock(
            hashtext('progressive_inventory'),
            hashtext(${userId})
        )`,
    );
}

export async function hasProgressiveOwnership(
    tx: Transaction,
    userId: string,
    itemType: string,
) {
    const family = getProgressiveMarketFamily(itemType);
    if (!family) return false;

    const types = family.styles.map(([type]) => type);

    const [owned] = await tx
        .select({ id: itemsTable.id })
        .from(itemsTable)
        .where(and(eq(itemsTable.userId, userId), inArray(itemsTable.type, types)))
        .limit(1);

    if (owned) return true;

    const [listed] = await tx
        .select({ id: marketListingTable.id })
        .from(marketListingTable)
        .where(
            and(
                eq(marketListingTable.sellerUserId, userId),
                inArray(marketListingTable.itemType, types),
                eq(marketListingTable.status, "active"),
            ),
        )
        .limit(1);

    if (listed) return true;

    const [auctioned] = await tx
        .select({ id: auctionListingTable.id })
        .from(auctionListingTable)
        .where(
            and(
                eq(auctionListingTable.sellerUserId, userId),
                inArray(auctionListingTable.itemType, types),
                eq(auctionListingTable.status, "active"),
            ),
        )
        .limit(1);

    return !!auctioned;
}

export async function filterProgressiveRewards(
    tx: Transaction,
    userId: string,
    rewardItems: string[],
) {
    const result: string[] = [];
    const seenFamilies = new Set<string>();

    for (const itemType of rewardItems) {
        const family = getProgressiveMarketFamily(itemType);

        if (!family) {
            result.push(itemType);
            continue;
        }

        if (family.stage !== 1) continue;
        if (seenFamilies.has(family.baseOutfit)) continue;

        if (await hasProgressiveOwnership(tx, userId, itemType)) {
            continue;
        }

        seenFamilies.add(family.baseOutfit);
        result.push(itemType);
    }

    return result;
}

// The listing holds the complete family, including the base. Match eliminations
// are independent of the per-item combat stats shown on the market.
type Snapshot = Pick<MarketListingTableSelect, "progressiveStyles" | "progressiveKills">;
type Listing = Snapshot &
    Pick<
        MarketListingTableSelect,
        "itemId" | "itemType" | "itemMaker" | "itemKills" | "itemWins" | "itemHolders"
    >;

export async function reserveMarketItem(
    tx: Transaction,
    userId: string,
    itemId: string,
    itemType: string,
): Promise<Snapshot | null> {
    const family = getProgressiveMarketFamily(itemType);
    if (!family) {
        const removed = await tx
            .delete(itemsTable)
            .where(
                and(
                    eq(itemsTable.id, itemId),
                    eq(itemsTable.userId, userId),
                    eq(itemsTable.type, itemType),
                    eq(itemsTable.ticketLocked, false),
                ),
            )
            .returning({ id: itemsTable.id });
        return removed.length
            ? { progressiveStyles: null, progressiveKills: null }
            : null;
    }
    if (family.stage !== 1) return null;
    await lockProgressiveInventory(tx, userId);
    const whereProgress = and(
        eq(progressTable.userId, userId),
        eq(progressTable.baseOutfit, family.baseOutfit),
        eq(progressTable.passType, family.passType),
    );
    const [progress] = await tx
        .select()
        .from(progressTable)
        .where(whereProgress)
        .for("update");
    const kills = progress?.kills ?? 0;

    const rows = await tx
        .select()
        .from(itemsTable)
        .where(
            and(
                eq(itemsTable.userId, userId),
                inArray(
                    itemsTable.type,
                    family.styles.map(([type]) => type),
                ),
            ),
        )
        .for("update");
    const expected = family.styles.filter(
        ([, def]) => def.progressive!.requiredKills <= kills,
    );
    // Every style must be present and transferable in the locked inventory.
    const complete =
        family.styles.length === 6 &&
        family.styles.every(([type]) => rows.some((row) => row.type === type));
    if (!canListProgressiveOutfit(itemType, kills, complete) || kills > family.maxKills)
        return null;
    if (
        rows.length !== expected.length ||
        rows.some((row) => row.ticketLocked) ||
        !rows.some((row) => row.id === itemId && row.type === itemType) ||
        !expected.every(([type]) => rows.some((row) => row.type === type))
    )
        return null;

    await tx.delete(itemsTable).where(
        inArray(
            itemsTable.id,
            rows.map((row) => row.id),
        ),
    );
    await tx.delete(progressTable).where(whereProgress);
    return {
        progressiveKills: kills,
        progressiveStyles: rows.map(
            ({
                id,
                type,
                maker,
                kills,
                wins,
                holders,
                timeAcquired,
                source,
                status,
                ticketLocked,
            }) => ({
                id,
                type,
                maker,
                kills,
                wins,
                holders,
                timeAcquired,
                source,
                status,
                ticketLocked,
            }),
        ),
    };
}

export async function recipientOwnsFamily(
    tx: Transaction,
    userId: string,
    itemType: string,
) {
    if (!OutfitDefs[itemType]?.progressive) return false;
    await lockProgressiveInventory(tx, userId);
    return hasProgressiveOwnership(tx, userId, itemType);
}

// Call after claiming the listing in the same transaction. A failure must
// roll the claim and any balance changes back together.
export async function deliverMarketItem(
    tx: Transaction,
    listing: Listing,
    userId: string,
    source: string,
) {
    const family = getProgressiveMarketFamily(listing.itemType);
    const timeAcquired = Date.now();
    if (!family) {
        if (listing.progressiveStyles != null)
            throw new Error("Unknown progressive outfit");
        await tx.insert(itemsTable).values({
            id: listing.itemId,
            userId,
            type: listing.itemType,
            maker: listing.itemMaker,
            kills: listing.itemKills,
            wins: listing.itemWins,
            holders: listing.itemHolders,
            source,
            timeAcquired,
        });
        return;
    }

    const { progressiveStyles: rows, progressiveKills: kills } = listing;
    if (
        family.stage !== 1 ||
        !Array.isArray(rows) ||
        kills == null ||
        !Number.isInteger(kills) ||
        kills < 0 ||
        kills > family.maxKills ||
        !rows.some((row) => row.id === listing.itemId && row.type === family.baseOutfit)
    ) {
        throw new Error("Invalid progressive listing");
    }
    const expected = family.styles.filter(
        ([, def]) => def.progressive!.requiredKills <= kills,
    );
    if (
        rows.length !== expected.length ||
        !expected.every(([type]) => rows.some((row) => row.type === type)) ||
        (await recipientOwnsFamily(tx, userId, listing.itemType))
    ) {
        throw new Error("Progressive inventory conflict");
    }
    const purchased = source === "market_buy" || source === "auction_win";
    await tx.insert(itemsTable).values(
        rows.map((row) => ({
            ...row,
            userId,
            maker: row.id === listing.itemId && purchased ? listing.itemMaker : row.maker,
            source: purchased ? source : row.source,
            timeAcquired: purchased ? timeAcquired : row.timeAcquired,
            status: purchased ? undefined : row.status,
        })),
    );
    await tx
        .insert(progressTable)
        .values({
            userId,
            baseOutfit: family.baseOutfit,
            passType: family.passType,
            kills,
        })
        .onConflictDoUpdate({
            target: [
                progressTable.userId,
                progressTable.baseOutfit,
                progressTable.passType,
            ],
            set: { kills, updatedAt: new Date() },
        });
}
