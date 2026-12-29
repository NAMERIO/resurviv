import type { Vec2 } from "../utils/v2";

export enum ColorTilesPhase {
    Ready,
    Call,
    Drop,
}

export const ColorTilesColors = [
    { name: "Red", color: 0xe5383b },
    { name: "Orange", color: 0xff8c1a },
    { name: "Yellow", color: 0xffe033 },
    { name: "Green", color: 0x2fb344 },
    { name: "Blue", color: 0x2563eb },
    { name: "Purple", color: 0x8b3fd9 },
    { name: "Pink", color: 0xff7ac6 },
    { name: "White", color: 0xf5f5f5 },
] as const;

export const ColorTilesConfig = {
    mapSize: 128,
    gridSize: 8,
    tileSize: 7,
    wallThickness: 1.5,
    spawnMargin: 3,
    minSpawnDistance: 4,
    standTolerance: 0.5,
    scope: "4xscope" as const,
    readyTime: 4,
    callTime: 5,
    callTimeMult: 0.92,
    minCallTime: 1.5,
    dropTime: 1.2,
    dropGraceTime: 0.35,
    minSafeTiles: 3,
    callsPerSafeTileLoss: 2,
    roundEndDelay: 5,
    maxTiebreakRounds: 3,
};

export const ChargedPunchConfig = {
    chargeTime: 1,
    cooldown: 0.4,
    minSpeed: 12,
    maxSpeed: 38,
    minDuration: 0.18,
    maxDuration: 0.42,
    minRandomMult: 0.7,
    maxRandomMult: 1.35,
    maxRandomAngle: Math.PI / 6,
};

export const ColorTilesArenaHalfSize =
    (ColorTilesConfig.gridSize * ColorTilesConfig.tileSize) / 2;

export function getColorTilesCallTime(callNumber: number): number {
    return Math.max(
        ColorTilesConfig.minCallTime,
        ColorTilesConfig.callTime *
            ColorTilesConfig.callTimeMult ** Math.max(0, callNumber - 1),
    );
}

export function getColorTilesSafeTileCount(callNumber: number): number {
    const evenShare = Math.floor(
        ColorTilesConfig.gridSize ** 2 / ColorTilesColors.length,
    );
    return Math.max(
        ColorTilesConfig.minSafeTiles,
        evenShare -
            Math.floor(
                Math.max(0, callNumber - 1) / ColorTilesConfig.callsPerSafeTileLoss,
            ),
    );
}

export function getColorTileDistance(pos: Vec2, center: Vec2, tileIdx: number): number {
    const { gridSize, tileSize } = ColorTilesConfig;
    const minX = center.x - ColorTilesArenaHalfSize + (tileIdx % gridSize) * tileSize;
    const minY =
        center.y - ColorTilesArenaHalfSize + Math.floor(tileIdx / gridSize) * tileSize;
    return Math.hypot(
        Math.max(minX - pos.x, 0, pos.x - minX - tileSize),
        Math.max(minY - pos.y, 0, pos.y - minY - tileSize),
    );
}

export function getColorTileIndex(pos: Vec2, center: Vec2): number {
    const { gridSize, tileSize } = ColorTilesConfig;
    const x = Math.floor((pos.x - center.x + ColorTilesArenaHalfSize) / tileSize);
    const y = Math.floor((pos.y - center.y + ColorTilesArenaHalfSize) / tileSize);
    if (x < 0 || y < 0 || x >= gridSize || y >= gridSize) return -1;
    return y * gridSize + x;
}
