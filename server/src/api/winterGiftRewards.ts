import type { WinterGiftReward } from "../../../shared/types/user";
import { WINTER_GIFT_COUNT } from "../../../shared/utils/winterGifts";

const REWARD_KEY_PREFIX = "winter_gift_2026_skins";

export const winterGiftRewards: readonly WinterGiftReward[] = [
    { item: "outfitHotCocoa" },
    { item: "fist_gingerbread" },
    { gp: 1000 },
    { item: "fist_jingle" },
    { item: "outfitHollyOwl" },
];

export function getWinterGiftRewardKey(day: number) {
    return `${REWARD_KEY_PREFIX}:${day}`;
}

export const winterGiftRewardKeys = Array.from({ length: WINTER_GIFT_COUNT }, (_, i) =>
    getWinterGiftRewardKey(i + 1),
);
