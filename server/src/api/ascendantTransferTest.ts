import { strict as assert } from "node:assert";
import { eq, sql } from "drizzle-orm";
import { CurrentPassType, PassDefs } from "../../../shared/defs/gameObjects/passDefs";
import { Config } from "../config";
import type { SaveGameBody } from "../utils/types";
import { db } from "./db";
import {
    auctionListingTable as auctions,
    itemsTable as items,
    marketListingTable as market,
    progressiveOutfitProgressTable as progress,
} from "./db/schema";
import {
    cancelSellerListings,
    expireAuctionListings,
    expireMarketListings,
} from "./marketListings";
import {
    canListProgressiveOutfit,
    deliverMarketItem,
    filterProgressiveRewards,
    recipientOwnsFamily,
    reserveMarketItem,
} from "./progressiveMarketplace";
import { updateProgressiveOutfits } from "./progressiveOutfits";

const base = "outfitAscendant";
const seller = "test-seller";
const buyer = "test-buyer";
const rollback = new Error("Rollback test fixtures");
const original = Config.battlePassEndDate;

async function run() {
    const rewards = PassDefs.pass_survivr5!.premiumItems!;
    assert.equal(rewards.filter((r) => "item" in r && r.item === base).length, 1);
    assert(rewards.some((r) => r.level === 7 && "item" in r && r.item === base));
    await db.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL search_path TO pg_temp, pg_catalog`);
        for (const name of [
            "items",
            "progressive_outfit_progress",
            "market_listing",
            "auction_listing",
        ]) {
            const table = sql.identifier(name);
            await tx.execute(
                sql`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL) ON COMMIT DROP`,
            );
        }
        await tx.execute(
            sql`CREATE TEMP TABLE users (id text PRIMARY KEY, gp_balance integer) ON COMMIT DROP`,
        );
        await tx.execute(sql`INSERT INTO users VALUES (${seller}, 0), (${buyer}, 0)`);
        const now = Date.now();
        const active = new Date(now + 86400000).toISOString();
        const ended = new Date(now - 1000).toISOString();
        const old = new Date(now - 172800000);
        const owned = (id: string) => tx.select().from(items).where(eq(items.userId, id));
        async function check(id: string, count: number, kills?: number) {
            const rows = await owned(id);
            assert.equal(rows.length, count);
            assert.equal(new Set(rows.map((row) => row.type)).size, count);
            const stats = await tx.select().from(progress).where(eq(progress.userId, id));
            assert.equal(stats[0]?.kills, kills);
        }
        async function earn(kills: number) {
            await updateProgressiveOutfits(tx, [
                {
                    userId: seller,
                    kills,
                    matchStartedAt: now - 5000,
                    matchEndedAt: now - 2000,
                },
            ] as SaveGameBody["matchData"]);
        }
        async function reserve() {
            const row = (await owned(seller)).find((r) => r.type === base)!;
            const snapshot = await reserveMarketItem(tx, seller, row.id, base);
            assert(snapshot);
            await check(seller, 0);
            return {
                ...snapshot,
                sellerUserId: seller,
                itemId: row.id,
                itemType: base,
                itemMaker: "tester",
                itemKills: 11,
                itemWins: 2,
                itemHolders: 1,
            };
        }
        Config.battlePassEndDate = active;
        await tx
            .insert(items)
            .values({ userId: seller, type: base, timeAcquired: now - 10000, kills: 11 });
        await earn(820);
        await check(seller, 3, 820);
        const first = (await owned(seller)).find((row) => row.type === base)!;
        assert.equal(await reserveMarketItem(tx, seller, first.id, base), null);
        Config.battlePassEndDate = ended;
        assert(canListProgressiveOutfit(base, 0));
        assert(!canListProgressiveOutfit(`${base}Stage2`, 1500));
        await tx
            .insert(market)
            .values({ ...(await reserve()), price: 100, createdAt: old });
        assert.deepEqual(await filterProgressiveRewards(tx, seller, [base]), []);
        await expireMarketListings(tx);
        await check(seller, 3, 820);
        await tx.insert(auctions).values({ ...(await reserve()), startPrice: 100 });
        await cancelSellerListings(tx, seller);
        await check(seller, 3, 820);
        const partial = await reserve();
        await deliverMarketItem(tx, partial, buyer, "market_buy");
        await check(buyer, 3, 820);
        assert(await recipientOwnsFamily(tx, buyer, base));
        assert.equal((await owned(buyer)).find((row) => row.id === first.id)?.kills, 11);

        Config.battlePassEndDate = active;
        assert.equal(CurrentPassType, "pass_survivr5");
        await tx
            .insert(items)
            .values({ userId: seller, type: base, timeAcquired: now - 10000 });
        await earn(1499);
        await check(seller, 4, 1499);
        assert(!canListProgressiveOutfit(base, 1499));
        await earn(1);
        await check(seller, 5, 1500);
        const auction = {
            startPrice: 100,
            createdAt: old,
            highestBid: 110,
            highestBidUserId: buyer,
        };
        await tx.insert(auctions).values({ ...(await reserve()), ...auction });
        await expireAuctionListings(tx);
        await check(seller, 5, 1500);
        await check(buyer, 3, 820);
        await tx.execute(
            sql`DO $$ BEGIN IF (SELECT gp_balance FROM users WHERE id = 'test-buyer') IS DISTINCT FROM 110 THEN RAISE EXCEPTION 'Missing refund'; END IF; END $$`,
        );
        await tx.delete(items).where(eq(items.userId, buyer));
        await tx.delete(progress).where(eq(progress.userId, buyer));
        await tx.insert(auctions).values({ ...(await reserve()), ...auction });
        await expireAuctionListings(tx);
        await expireAuctionListings(tx);
        await check(seller, 0);
        await check(buyer, 5, 1500);
        await tx.execute(
            sql`DO $$ BEGIN IF (SELECT gp_balance FROM users WHERE id = 'test-seller') IS DISTINCT FROM 110 THEN RAISE EXCEPTION 'Wrong payout'; END IF; END $$`,
        );
        throw rollback;
    });
}

run()
    .catch((error) => {
        if (error !== rollback) throw error;
        console.log("Ascendant transfer checks passed. Temporary data rolled back.");
    })
    .finally(() => {
        Config.battlePassEndDate = original;
    })
    .then(
        () => process.exit(0),
        (error) => {
            console.error(error);
            process.exit(1);
        },
    );
