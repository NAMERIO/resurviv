import { isBotDuelMiniGame, type PrivateLobbyMiniGame } from "./miniGame";

export const PrivateLobbyMapSizes = [
    { id: "normal", name: "Normal", scale: 1 },
    { id: "small", name: "Mid", scale: 0.7 },
    { id: "tiny", name: "Tiny", scale: 0.5 },
    { id: "battle_royale", name: "Battle Royale", scale: 1 },
] as const;

export type PrivateLobbyMapSize = (typeof PrivateLobbyMapSizes)[number]["id"];

export const PrivateLobbyMapSizeIds = PrivateLobbyMapSizes.map((size) => size.id) as [
    PrivateLobbyMapSize,
    ...PrivateLobbyMapSize[],
];

export interface PrivateLobbyMapSettings {
    size: PrivateLobbyMapSize;
}

const MapSizeMiniGames: readonly PrivateLobbyMiniGame[] = [
    "gun_game",
    "pvp",
    "zone_deathmatch",
    "infected",
];

export function privateLobbyMiniGameUsesMapSettings(
    miniGame: PrivateLobbyMiniGame | undefined,
) {
    return (
        isBotDuelMiniGame(miniGame) || (!!miniGame && MapSizeMiniGames.includes(miniGame))
    );
}

export function defaultMapSettings(): PrivateLobbyMapSettings {
    return { size: "normal" };
}

export function normalizeMapSettings(value: unknown): PrivateLobbyMapSettings {
    const size = (value as Partial<PrivateLobbyMapSettings> | undefined)?.size;
    return {
        size: PrivateLobbyMapSizeIds.includes(size as PrivateLobbyMapSize)
            ? (size as PrivateLobbyMapSize)
            : "normal",
    };
}

export function mapSettingsKey(settings: PrivateLobbyMapSettings | undefined) {
    return settings?.size ?? "";
}

export function hasCustomMapSettings(settings: PrivateLobbyMapSettings | undefined) {
    return !!settings && settings.size !== "normal";
}

export function getMapSizeScale(size: PrivateLobbyMapSize | undefined) {
    return PrivateLobbyMapSizes.find((entry) => entry.id === size)?.scale ?? 1;
}

export function isBattleRoyaleMapSize(size: PrivateLobbyMapSize | undefined) {
    return size === "battle_royale";
}

export function getMapSizeName(size: PrivateLobbyMapSize | undefined) {
    return PrivateLobbyMapSizes.find((entry) => entry.id === size)?.name ?? "Normal";
}
