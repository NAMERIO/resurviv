import { coldet } from "../utils/coldet";
import { math } from "../utils/math";
import type { Vec2 } from "../utils/v2";

export enum DeadlyTrailsPhase {
    Ready,
    Open,
    Shrink,
    Hold,
}

export const DeadlyTrailsColors = [
    { name: "Red", color: 0xff3b30 },
    { name: "Blue", color: 0x2f7bff },
    { name: "Green", color: 0x2ee64d },
    { name: "Yellow", color: 0xffe62e },
    { name: "Magenta", color: 0xff3df2 },
    { name: "Cyan", color: 0x22e6ff },
    { name: "Orange", color: 0xff8a1f },
    { name: "White", color: 0xffffff },
    { name: "Purple", color: 0x9b4dff },
    { name: "Lime", color: 0xb4ff2b },
    { name: "Pink", color: 0xff9ecb },
    { name: "Teal", color: 0x12b8a0 },
    { name: "Brown", color: 0xb5703a },
    { name: "Mint", color: 0xa6ffd0 },
    { name: "Gold", color: 0xd1a300 },
    { name: "Crimson", color: 0xb3123f },
    { name: "Sky", color: 0x9fd4ff },
    { name: "Olive", color: 0x8a9a2b },
    { name: "Lavender", color: 0xd3b5ff },
    { name: "Salmon", color: 0xff8f7d },
    { name: "Forest", color: 0x1f8f3f },
    { name: "Peach", color: 0xffd0a1 },
    { name: "Slate", color: 0x8396ad },
    { name: "Plum", color: 0x8f2f8f },
    { name: "Aqua", color: 0x6ff0dd },
    { name: "Rust", color: 0xc2481d },
    { name: "Cobalt", color: 0x1f4fd1 },
    { name: "Rose", color: 0xff5c8d },
    { name: "Cream", color: 0xfff3b8 },
    { name: "Jade", color: 0x4fc98a },
    { name: "Steel", color: 0xc3ccd6 },
    { name: "Indigo", color: 0x5a5cff },
] as const;

export const DeadlyTrailsConfig = {
    mapSize: 208,
    arenaHalfSize: 80,
    wallThickness: 1.5,
    scope: "8xscope" as const,
    vehicle: "motorcycle01",
    minSpeed: 13,
    spawnRadius: 60,
    minSpawnDistance: 6,
    readyTime: 3,
    openTime: 60,
    shrinkTime: 10,
    holdTime: 10,
    zoneHalfSizes: [62, 48, 36, 26, 17, 9, 0],
    outsideTime: 2,
    trailLifetime: 3.5,
    trailSpacing: 1,
    trailSendInterval: 0.05,
    trailTailOffset: 1.5,
    trailHalfWidth: 0.35,
    ownTrailGraceTime: 0.6,
    hitFront: 3.1,
    hitBack: 2.2,
    hitRadius: 0.75,
    roundEndDelay: 5,
    maxTiebreakRounds: 3,
};

export function getDeadlyTrailsZoneHalfSize(zone: {
    phase: DeadlyTrailsPhase;
    timeLeft: number;
    phaseTime: number;
    zoneFrom: number;
    zoneTo: number;
}): number {
    if (zone.phase !== DeadlyTrailsPhase.Shrink || zone.phaseTime <= 0) {
        return zone.zoneFrom;
    }
    return math.lerp(1 - zone.timeLeft / zone.phaseTime, zone.zoneFrom, zone.zoneTo);
}

export function isOutsideDeadlyTrailsZone(
    pos: Vec2,
    center: Vec2,
    halfSize: number,
): boolean {
    return Math.max(Math.abs(pos.x - center.x), Math.abs(pos.y - center.y)) > halfSize;
}

export function getDeadlyTrailsSpawnTurn(slot: number): number {
    let turn = 0;
    let step = 0.5;
    for (let n = slot; n > 0; n >>= 1) {
        if (n & 1) turn += step;
        step /= 2;
    }
    return turn;
}

export function segmentsWithin(
    a0: Vec2,
    a1: Vec2,
    b0: Vec2,
    b1: Vec2,
    distance: number,
): boolean {
    if (
        Math.min(a0.x, a1.x) - distance > Math.max(b0.x, b1.x) ||
        Math.max(a0.x, a1.x) + distance < Math.min(b0.x, b1.x) ||
        Math.min(a0.y, a1.y) - distance > Math.max(b0.y, b1.y) ||
        Math.max(a0.y, a1.y) + distance < Math.min(b0.y, b1.y)
    ) {
        return false;
    }
    if (coldet.intersectSegmentSegment(a0, a1, b0, b1)) return true;
    const distanceSq = distance * distance;
    return (
        math.distToSegmentSq(a0, b0, b1) <= distanceSq ||
        math.distToSegmentSq(a1, b0, b1) <= distanceSq ||
        math.distToSegmentSq(b0, a0, a1) <= distanceSq ||
        math.distToSegmentSq(b1, a0, a1) <= distanceSq
    );
}
