const DAY_MS = 24 * 60 * 60 * 1000;

export const WINTER_GIFTS_START_AT = Date.UTC(2026, 11, 25, 5);
export const WINTER_GIFTS_END_AT = Date.UTC(2027, 0, 1, 5);
export const WINTER_GIFT_COUNT = 5;

export function isWinterGiftsActive(now = Date.now()) {
    return now >= WINTER_GIFTS_START_AT && now < WINTER_GIFTS_END_AT;
}

export function getWinterGiftUnlockTime(day: number) {
    return WINTER_GIFTS_START_AT + (day - 1) * DAY_MS;
}

export function getWinterGiftSchedule() {
    return Array.from({ length: WINTER_GIFT_COUNT }, (_, i) => ({
        day: i + 1,
        unlocksAt: getWinterGiftUnlockTime(i + 1),
    }));
}

export function getWinterGiftError(day: number, now = Date.now()) {
    if (!isWinterGiftsActive(now)) return "gifts_ended" as const;
    if (now < getWinterGiftUnlockTime(day)) return "gift_locked" as const;
    return null;
}
