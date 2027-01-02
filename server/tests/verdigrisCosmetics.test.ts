import assert from "node:assert/strict";
import test from "node:test";
import { FeaturedBundleDefs } from "../../shared/defs/gameObjects/featuredBundleDefs";
import { OutfitDefs } from "../../shared/defs/gameObjects/outfitDefs";
import { isSkinLocked, UnlockDefs } from "../../shared/defs/gameObjects/unlockDefs";
import { Rarity } from "../../shared/gameConfig";
import {
    getBundleMinPrice,
    getFeaturedBundleOffers,
} from "../../shared/utils/featuredBundles";
import { loadout } from "../../shared/utils/loadout";
import {
    getAuctionPriceBounds,
    getMarketPriceBounds,
} from "../../shared/utils/marketPricing";
import { getWeeklyMeleeOffer } from "../../shared/utils/weeklyVault";
import { VerdigrisOutfit, VerdigrisStyleId } from "../../shared/verdigrisQuestRules";

const styles = ([1, 2, 3, 4, 5, 6] as const).map(VerdigrisStyleId);
const melees = ["dagger_judgement", "pipe_wrench", "bayonet_gilded"];
const outfits = [
    ...styles,
    "outfitVeilHaazareth",
    "outfitLatverianSoverign",
    "outfitLifeTroll3",
];

test("only Verdigris 6 shares The Ascendant's final gold emitter", () => {
    const gold = OutfitDefs.outfitAscendantStage5.moveEmitter;
    assert.equal(gold, "paladinParticle");
    for (const [index, style] of styles.entries()) {
        assert.equal(OutfitDefs[style].moveEmitter, index === 5 ? gold : undefined);
    }
});

test("new cosmetics are absent from default inventory and require an owned item to equip", () => {
    const defaults = new Set([
        ...loadout.getUserAvailableItems([]).map((item) => item.type),
        ...UnlockDefs.unlock_new_account.unlocks,
    ]);
    for (const type of [...melees, ...outfits]) {
        assert.equal(defaults.has(type), false, type);
        const slot = melees.includes(type) ? "melee" : "outfit";
        const request = { ...loadout.defaultLoadout(), [slot]: type };
        assert.notEqual(loadout.validateWithAvailableItems(request, [])[slot], type);
        assert.equal(loadout.validateWithAvailableItems(request, [{ type }])[slot], type);
    }
});

test("Life Troll 3 stays outside the shop and resale listings", () => {
    const id = "outfitLifeTroll3";
    assert.equal(isSkinLocked(id), true);
    assert.equal(getMarketPriceBounds(id), null);
    assert.equal(getAuctionPriceBounds(id), null);
    assert.equal(UnlockDefs.unlock_featured_bundles.unlocks.includes(id), false);
    for (const set of Object.values(FeaturedBundleDefs)) {
        assert.equal(set.items.includes(id), false, set.name);
    }
});

test("the featured offer costs the two rarity prices and includes only the base and bayonet", () => {
    const set = FeaturedBundleDefs.bundle_verdigris_mecha;
    assert.deepEqual(set.items, [VerdigrisOutfit, "bayonet_gilded"]);
    assert.equal(getBundleMinPrice(VerdigrisOutfit), 1500);
    assert.equal(getBundleMinPrice("bayonet_gilded"), 750);
    assert.equal(set.price, 2250);
    assert.equal(set.discount, 0);
    const inventory = set.items.map((type) => ({ type }));
    const selection = {
        ...loadout.defaultLoadout(),
        outfit: VerdigrisOutfit,
        melee: "bayonet_gilded",
    };
    const equipped = loadout.validateWithAvailableItems(selection, inventory);
    assert.equal(equipped.outfit, VerdigrisOutfit);
    assert.equal(equipped.melee, "bayonet_gilded");
    for (const outfit of styles.slice(1)) {
        const attempt = loadout.validateWithAvailableItems(
            { ...selection, outfit },
            inventory,
        );
        assert.notEqual(attempt.outfit, outfit);
    }
    for (let i = 0; i < 4 * 90; i++) {
        const at = Date.UTC(2027, 0, 1, i * 6);
        const offer = getFeaturedBundleOffers(at).offers.find((item) =>
            item.id.endsWith("bundle_verdigris_mecha"),
        );
        if (!offer) continue;
        assert.deepEqual(offer.itemTypes, set.items);
        assert.equal(offer.price, 2250);
        assert.equal(offer.discountPercent, 0);
        return;
    }
    assert.fail("Verdigris Mecha did not enter the featured rotation");
});

test("new Epic melees cost 750 GP in the paid weekly rotation without changing existing weeks", () => {
    assert.equal(
        getWeeklyMeleeOffer(Date.UTC(2026, 11, 28))?.id,
        "2026-12-28-huntsman_rugged",
    );
    const expected = new Set(["dagger_judgement", "pipe_wrench"]);
    for (let i = 0; i < 104 && expected.size; i++) {
        const offer = getWeeklyMeleeOffer(Date.UTC(2027, 0, 4 + 7 * i));
        if (!offer || !expected.delete(offer.itemType)) continue;
        assert.equal(offer.rarity, Rarity.Epic);
        assert.equal(offer.price, 750);
    }
    assert.equal(expected.size, 0);
});
