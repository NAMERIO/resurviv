import {
    type ArenaTeam,
    isBotDuelMiniGame,
    isFreeForAllMiniGame,
    type PrivateLobbyMiniGame,
} from "../../../shared/defs/miniGame";
import type { InventoryItem } from "../../../shared/gameConfig";

export interface PrivateLobbyMiniGameWeaponOverride {
    primary?: string;
    secondary?: string;
}

export interface HideAndSeekSettings {
    hiderTeam: "A";
    seekerTeam: "B";
    hiderPrimaryWeapon: string;
    hiderSecondaryWeapon: string;
    seekerPrimaryWeapon: string;
    seekerSecondaryWeapon?: string;
    hiderBlindThrowable: string;
    hiderBlindThrowableCount: number;
    hunterReleaseDelay: number;
    propSwitchLimit: number;
    seekerWrongPropDamage: number;
    seekerWrongPropDamageCooldown: number;
    hiderNoiseInterval: number;
    hiderNoisePing: string;
    hiderNoisePingOffsetRadius: number;
    hiderNoiseWeapon: string;
    hiderNoiseShotAlt: boolean;
    seekerSpeedMultiplier: number;
    nearMissRadius: number;
    nearMissSlowDuration: number;
    nearMissSpeedMultiplier: number;
    stationaryZoneSpeedMultiplier: number;
    conversionCutoffSeconds: number;
    conversionRespawnSeconds: number;
    seekerRemovedSpawnItems: InventoryItem[];
    seekerSpawnItems: Partial<Record<InventoryItem, number>>;
    seekerAdrenalineHeals: boolean;
}

export interface InfectedSettings {
    zombieTeam: "A";
    humanTeam: "B";
    humanPrimaryWeapon: string;
    zombieOutfit: string;
    humanOutfit: string;
    humanNoiseInterval: number;
    humanNoisePing: string;
    humanNoisePingOffsetRadius: number;
    humanNoiseWeapon: string;
    humanNoiseShotAlt: boolean;
    zombieSpeedMultiplier: number;
    zombieDamageReduction: number;
    zombieRespawnCooldown: number;
}

export interface CaptureTheFlagSettings {
    redTeam: "A";
    blueTeam: "B";
    captureScore: number;
    scoreLimit: number;
    matchDuration: number;
    droppedFlagReturnTime: number;
}

export interface KingOfTheHillSettings {
    redTeam: "A";
    blueTeam: "B";
    scoreLimit: number;
    pointsPerSecond: number;
    hillDuration: number;
    nextHillDelay: number;
    matchDuration: number;
}

export interface DominationSettings {
    redTeam: "A";
    blueTeam: "B";
    scoreLimit: number;
    pointsPerSecond: number;
    neutralCaptureTime: number;
    enemyCaptureTime: number;
    resetDelay: number;
    resetDuration: number;
    matchDuration: number;
}

export interface BedWarSettings {
    respawnCooldown: number;
    matchDuration: number;
    grenadeDamageMultiplier: number;
    revealPingInterval: number;
}

export interface PlantTheBombSettings {
    totalRounds: number;
    attackRoundsPerTeam: number;
    roundDuration: number;
    plantDuration: number;
    defuseDuration: number;
    bombDuration: number;
    roundEndDelay: number;
}

export interface ZoneDeathmatchSettings {
    respawnDelay: number;
    noGasRespawnWindow: number;
    roundEndDelay: number;
    killHalfPoints: number;
    winHalfPoints: number;
}

interface PrivateLobbyMiniGameServerSettings {
    hideAndSeek?: HideAndSeekSettings;
    infected?: InfectedSettings;
    captureTheFlag?: CaptureTheFlagSettings;
    kingOfTheHill?: KingOfTheHillSettings;
    domination?: DominationSettings;
    bedWar?: BedWarSettings;
    plantTheBomb?: PlantTheBombSettings;
    getWeaponOverride?: (
        arenaTeam: ArenaTeam | undefined,
    ) => PrivateLobbyMiniGameWeaponOverride | undefined;
}

export const HideAndSeekSettings: HideAndSeekSettings = {
    hiderTeam: "A",
    seekerTeam: "B",
    hiderPrimaryWeapon: "prop_o_matic",
    hiderSecondaryWeapon: "bugle",
    seekerPrimaryWeapon: "awc",
    hiderBlindThrowable: "flashbang",
    hiderBlindThrowableCount: 1,
    hunterReleaseDelay: 60,
    propSwitchLimit: 20,
    seekerWrongPropDamage: 20,
    seekerWrongPropDamageCooldown: 0.5,
    hiderNoiseInterval: 60,
    hiderNoisePing: "ping_hide_and_seek_noise",
    hiderNoisePingOffsetRadius: 16,
    hiderNoiseWeapon: "bugle",
    hiderNoiseShotAlt: false,
    seekerSpeedMultiplier: 1.2,
    nearMissRadius: 5,
    nearMissSlowDuration: 3,
    nearMissSpeedMultiplier: 0.7,
    stationaryZoneSpeedMultiplier: 0.8,
    conversionCutoffSeconds: 60,
    conversionRespawnSeconds: 3,
    seekerRemovedSpawnItems: ["bandage", "healthkit", "soda", "painkiller"],
    seekerSpawnItems: { bandage: 10 },
    seekerAdrenalineHeals: false,
};

export const InfectedSettings: InfectedSettings = {
    zombieTeam: "A",
    humanTeam: "B",
    humanPrimaryWeapon: "m9",
    zombieOutfit: "outfitBraaains",
    humanOutfit: "outfitBase",
    humanNoiseInterval: 60,
    humanNoisePing: "ping_hide_and_seek_noise",
    humanNoisePingOffsetRadius: 16,
    humanNoiseWeapon: "bugle",
    humanNoiseShotAlt: false,
    zombieSpeedMultiplier: 1.2,
    zombieDamageReduction: 0.4,
    zombieRespawnCooldown: 5,
};

export const CaptureTheFlagSettings: CaptureTheFlagSettings = {
    redTeam: "A",
    blueTeam: "B",
    captureScore: 20,
    scoreLimit: 100,
    matchDuration: 600,
    droppedFlagReturnTime: 5,
};

export const KingOfTheHillSettings: KingOfTheHillSettings = {
    redTeam: "A",
    blueTeam: "B",
    scoreLimit: 200,
    pointsPerSecond: 1,
    hillDuration: 60,
    nextHillDelay: 10,
    matchDuration: 600,
};

export const DominationSettings: DominationSettings = {
    redTeam: "A",
    blueTeam: "B",
    scoreLimit: 700,
    pointsPerSecond: 1,
    neutralCaptureTime: 5,
    enemyCaptureTime: 8,
    resetDelay: 0,
    resetDuration: 3,
    matchDuration: 600,
};

export const BedWarSettings: BedWarSettings = {
    respawnCooldown: 5,
    matchDuration: 600,
    grenadeDamageMultiplier: 0.1,
    revealPingInterval: 10,
};

export const PlantTheBombSettings: PlantTheBombSettings = {
    totalRounds: 10,
    attackRoundsPerTeam: 5,
    roundDuration: 120,
    plantDuration: 5,
    defuseDuration: 7,
    bombDuration: 45,
    roundEndDelay: 5,
};

export const ZoneDeathmatchSettings: ZoneDeathmatchSettings = {
    respawnDelay: 3,
    noGasRespawnWindow: 300,
    roundEndDelay: 5,
    killHalfPoints: 1,
    winHalfPoints: 2,
};

export const PrivateLobbyMiniGameServerSettings: Record<
    PrivateLobbyMiniGame,
    PrivateLobbyMiniGameServerSettings
> = {
    pvp: {},
    bot_duel_easy: {},
    bot_duel_medium: {},
    bot_duel_hard: {},
    bot_duel_toxic: {},
    gun_game: {},
    battle_royale: {},
    hide_and_seek: {
        hideAndSeek: HideAndSeekSettings,
        getWeaponOverride: (arenaTeam) => {
            if (arenaTeam === HideAndSeekSettings.hiderTeam) {
                return {
                    primary: HideAndSeekSettings.hiderPrimaryWeapon,
                    secondary: HideAndSeekSettings.hiderSecondaryWeapon,
                };
            }

            if (arenaTeam === HideAndSeekSettings.seekerTeam) {
                return {
                    primary: HideAndSeekSettings.seekerPrimaryWeapon,
                    secondary: HideAndSeekSettings.seekerSecondaryWeapon,
                };
            }

            return undefined;
        },
    },
    infected: {
        infected: InfectedSettings,
        getWeaponOverride: (arenaTeam) => {
            if (arenaTeam === InfectedSettings.humanTeam) {
                return {
                    primary: InfectedSettings.humanPrimaryWeapon,
                    secondary: "",
                };
            }

            if (arenaTeam === InfectedSettings.zombieTeam) {
                return {
                    primary: "",
                    secondary: "",
                };
            }

            return undefined;
        },
    },
    among_us: {},
    capture_the_flag: {
        captureTheFlag: CaptureTheFlagSettings,
    },
    king_of_the_hill: {
        kingOfTheHill: KingOfTheHillSettings,
    },
    domination: {
        domination: DominationSettings,
    },
    bed_war: {
        bedWar: BedWarSettings,
    },
    plant_the_bomb: {
        plantTheBomb: PlantTheBombSettings,
    },
    zone_deathmatch: {},
    color_tiles: {},
    deadly_trails: {},
};

export function getPrivateLobbyMiniGameMapName(
    miniGame: PrivateLobbyMiniGame | undefined,
) {
    if (isBotDuelMiniGame(miniGame)) return "main";
    if (miniGame === "gun_game") return "gun_game";
    if (miniGame === "color_tiles") return "color_tiles";
    if (miniGame === "deadly_trails") return "deadly_trails";
    if (miniGame === "among_us") return "among_us";
    if (miniGame === "capture_the_flag") return "capture_the_flag";
    if (miniGame === "king_of_the_hill") return "capture_the_flag";
    if (miniGame === "domination") return "capture_the_flag";
    if (miniGame === "bed_war") return "bed_war";
    if (miniGame === "plant_the_bomb") return "bed_war";
    return undefined;
}

export function isZoneDeathmatchMiniGame(miniGame: PrivateLobbyMiniGame | undefined) {
    return miniGame === "zone_deathmatch";
}

export function isAmongUsMiniGame(miniGame: PrivateLobbyMiniGame | undefined) {
    return miniGame === "among_us";
}

export function isSingleTeamMiniGame(miniGame: PrivateLobbyMiniGame | undefined) {
    return (
        isBotDuelMiniGame(miniGame) ||
        isAmongUsMiniGame(miniGame) ||
        isFreeForAllMiniGame(miniGame)
    );
}

export function isBattleRoyaleMiniGame(miniGame: PrivateLobbyMiniGame | undefined) {
    return miniGame === "battle_royale";
}

export function getPrivateLobbyMiniGameWeaponOverride(
    miniGame: PrivateLobbyMiniGame | undefined,
    arenaTeam: ArenaTeam | undefined,
): PrivateLobbyMiniGameWeaponOverride | undefined {
    if (!miniGame) return undefined;
    return PrivateLobbyMiniGameServerSettings[miniGame].getWeaponOverride?.(arenaTeam);
}

export function getHideAndSeekSettings(
    miniGame: PrivateLobbyMiniGame | undefined,
): HideAndSeekSettings | undefined {
    if (!miniGame) return undefined;
    return PrivateLobbyMiniGameServerSettings[miniGame].hideAndSeek;
}

export function getInfectedSettings(
    miniGame: PrivateLobbyMiniGame | undefined,
): InfectedSettings | undefined {
    if (!miniGame) return undefined;
    return PrivateLobbyMiniGameServerSettings[miniGame].infected;
}

export function getCaptureTheFlagSettings(
    miniGame: PrivateLobbyMiniGame | undefined,
): CaptureTheFlagSettings | undefined {
    if (!miniGame) return undefined;
    return PrivateLobbyMiniGameServerSettings[miniGame].captureTheFlag;
}

export function isCaptureTheFlagMiniGame(miniGame: PrivateLobbyMiniGame | undefined) {
    return miniGame === "capture_the_flag";
}

export function getKingOfTheHillSettings(
    miniGame: PrivateLobbyMiniGame | undefined,
): KingOfTheHillSettings | undefined {
    if (!miniGame) return undefined;
    return PrivateLobbyMiniGameServerSettings[miniGame].kingOfTheHill;
}

export function isKingOfTheHillMiniGame(miniGame: PrivateLobbyMiniGame | undefined) {
    return miniGame === "king_of_the_hill";
}

export function getDominationSettings(
    miniGame: PrivateLobbyMiniGame | undefined,
): DominationSettings | undefined {
    if (!miniGame) return undefined;
    return PrivateLobbyMiniGameServerSettings[miniGame].domination;
}

export function isDominationMiniGame(miniGame: PrivateLobbyMiniGame | undefined) {
    return miniGame === "domination";
}

export function getBedWarSettings(
    miniGame: PrivateLobbyMiniGame | undefined,
): BedWarSettings | undefined {
    if (!miniGame) return undefined;
    return PrivateLobbyMiniGameServerSettings[miniGame].bedWar;
}

export function isBedWarMiniGame(miniGame: PrivateLobbyMiniGame | undefined) {
    return miniGame === "bed_war";
}

export function getPlantTheBombSettings(
    miniGame: PrivateLobbyMiniGame | undefined,
): PlantTheBombSettings | undefined {
    if (!miniGame) return undefined;
    return PrivateLobbyMiniGameServerSettings[miniGame].plantTheBomb;
}

export function isPlantTheBombMiniGame(miniGame: PrivateLobbyMiniGame | undefined) {
    return miniGame === "plant_the_bomb";
}

export function isHideAndSeekHider(
    miniGame: PrivateLobbyMiniGame | undefined,
    arenaTeam: ArenaTeam | undefined,
) {
    const settings = getHideAndSeekSettings(miniGame);
    return !!settings && arenaTeam === settings.hiderTeam;
}

export function isHideAndSeekSeeker(
    miniGame: PrivateLobbyMiniGame | undefined,
    arenaTeam: ArenaTeam | undefined,
) {
    const settings = getHideAndSeekSettings(miniGame);
    return !!settings && arenaTeam === settings.seekerTeam;
}

export function isInfectedZombie(
    miniGame: PrivateLobbyMiniGame | undefined,
    arenaTeam: ArenaTeam | undefined,
) {
    const settings = getInfectedSettings(miniGame);
    return !!settings && arenaTeam === settings.zombieTeam;
}

export function isInfectedHuman(
    miniGame: PrivateLobbyMiniGame | undefined,
    arenaTeam: ArenaTeam | undefined,
) {
    const settings = getInfectedSettings(miniGame);
    return !!settings && arenaTeam === settings.humanTeam;
}
