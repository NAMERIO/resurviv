import { WINTER_GIFT_COUNT } from "../../../shared/utils/winterGifts";

const REWARD_KEY_PREFIX = "winter_gift_2026";

export const winterGiftRewards: readonly string[] = [
    "fist_gift_punch",
    "fist_santa",
    "death_gingerbread_crumble",
    "outfitGingerbread",
    "outfitSnowyClaus",
];

export function getWinterGiftRewardKey(day: number) {
    return `${REWARD_KEY_PREFIX}:${day}`;
}

export const winterGiftRewardKeys = Array.from({ length: WINTER_GIFT_COUNT }, (_, i) =>
    getWinterGiftRewardKey(i + 1),
);
