import { describe, expect, test } from "vitest";
import {
    getWinterGiftRewardKey,
    winterGiftRewardKeys,
    winterGiftRewards,
} from "../../server/src/api/winterGiftRewards";
import { GameObjectDefs } from "../../shared/defs/gameObjectDefs";
import { zOpenWinterGiftRequest } from "../../shared/types/user";
import {
    getWinterGiftError,
    getWinterGiftSchedule,
    isWinterGiftsActive,
    WINTER_GIFT_COUNT,
    WINTER_GIFTS_END_AT,
    WINTER_GIFTS_START_AT,
} from "../../shared/utils/winterGifts";

describe("winter gifts", () => {
    test("every day has a unique cosmetic or a GP amount", () => {
        expect(winterGiftRewards).toHaveLength(WINTER_GIFT_COUNT);
        const items = winterGiftRewards.flatMap((reward) =>
            "item" in reward ? [reward.item] : [],
        );
        expect(new Set(items).size).toBe(items.length);
        for (const item of items) {
            expect(GameObjectDefs[item], item).toBeDefined();
        }
        for (const reward of winterGiftRewards) {
            if ("gp" in reward) expect(reward.gp).toBeGreaterThan(0);
        }
    });

    test("claim keys are unique per day", () => {
        expect(new Set(winterGiftRewardKeys).size).toBe(WINTER_GIFT_COUNT);
        expect(winterGiftRewardKeys[0]).toBe(getWinterGiftRewardKey(1));
    });

    test("one gift unlocks per day and stays open until the event ends", () => {
        for (const { day, unlocksAt } of getWinterGiftSchedule()) {
            expect(getWinterGiftError(day, unlocksAt)).toBeNull();
            expect(getWinterGiftError(day, WINTER_GIFTS_END_AT - 1)).toBeNull();
            if (day > 1) {
                expect(getWinterGiftError(day, unlocksAt - 1)).toBe("gift_locked");
            }
        }
    });

    test("nothing opens outside the event", () => {
        expect(isWinterGiftsActive(WINTER_GIFTS_START_AT - 1)).toBe(false);
        expect(isWinterGiftsActive(WINTER_GIFTS_END_AT)).toBe(false);
        expect(getWinterGiftError(1, WINTER_GIFTS_START_AT - 1)).toBe("gifts_ended");
        expect(getWinterGiftError(1, WINTER_GIFTS_END_AT)).toBe("gifts_ended");
    });

    test("invalid days are rejected", () => {
        for (const day of [0, -1, 1.5, WINTER_GIFT_COUNT + 1, "1"]) {
            expect(zOpenWinterGiftRequest.safeParse({ day }).success).toBe(false);
        }
    });
});
