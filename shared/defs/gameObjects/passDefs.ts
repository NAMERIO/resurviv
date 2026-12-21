export interface PassDef {
    readonly type: "pass";
    xp: number[];
    items: PassRewardDef[];
    premiumItems?: PassRewardDef[];
    premiumPrice?: number;
    unlockAllPrice?: number;
    overflowReward?: {
        xp: number;
        gp: number;
    };
}

export type PassRewardDef =
    | {
          level: number;
          item: string;
          gp?: number;
      }
    | {
          level: number;
          gp: number;
      };

export const CurrentPassType = "pass_survivr5";

export const PassDefs: Record<string, PassDef> = {
    pass_survivr1: {
        type: "pass",
        xp: [
            50, 50, 50, 50, 50, 50, 50, 50, 75, 75, 75, 75, 75, 75, 100, 100, 100, 125,
            125, 150, 75, 75, 75,
        ],
        items: [
            {
                level: 2,
                item: "outfitThePro",
            },
            {
                level: 3,
                item: "fist_shinyJello",
            },
            {
                level: 4,
                item: "emote_bandagedface",
            },
            {
                level: 5,
                item: "outfitToxicBarrel",
            },
            {
                level: 6,
                item: "emote_nooblet",
            },
            {
                level: 7,
                item: "outfitTirelessly",
            },
            {
                level: 8,
                item: "emote_rainbow",
            },
            {
                level: 9,
                item: "outfitSplotchfest",
            },
            {
                level: 10,
                item: "emote_pooface",
            },
            {
                level: 11,
                item: "knuckles_rusted",
            },
            {
                level: 12,
                item: "outfitToontooine",
            },
            {
                level: 13,
                item: "emote_ghost_base",
            },
            {
                level: 14,
                item: "outfitJuleVerny",
            },
            {
                level: 15,
                item: "fist_theOtherPong",
            },
            {
                level: 16,
                item: "karambit_rugged",
            },
            {
                level: 17,
                item: "outfitKingGalaxy",
            },
            {
                level: 18,
                item: "emote_rip",
            },
            {
                level: 19,
                item: "emote_rainbow",
            },
            {
                level: 20,
                item: "outfitMagmatic",
            },
            {
                level: 21,
                item: "knuckles_heroic",
            },
            {
                level: 30,
                item: "outfitFireball",
            },
            {
                level: 50,
                item: "bayonet_rugged",
            },
            {
                level: 95,
                item: "bayonet_woodland",
            },
            {
                level: 99,
                gp: 1500,
            },
        ],
        premiumPrice: 1500,
        premiumItems: [
            {
                level: 2,
                item: "fist_golden_lobster",
            },
            {
                level: 10,
                item: "emote_golden_bullet",
            },
            {
                level: 20,
                item: "fist_goldDrops",
            },
        ],
    },
    pass_survivr2: {
        type: "pass",
        premiumPrice: 1500,
        unlockAllPrice: 3000,
        xp: [
            50, 50, 50, 50, 50, 50, 50, 50, 75, 75, 75, 75, 75, 75, 100, 100, 100, 125,
            125, 150, 75, 75, 75,
        ],
        items: [
            {
                level: 2,
                item: "outfitSunriseBlvd",
            },
            {
                level: 3,
                item: "fist_pixelDots",
            },
            {
                level: 4,
                item: "emote_picassoface",
            },
            {
                level: 5,
                gp: 25,
            },
            {
                level: 6,
                item: "outfitRetroSunset",
            },
            {
                level: 7,
                item: "emote_gogo",
            },
            {
                level: 8,
                item: "fist_rafflesia",
            },
            {
                level: 9,
                item: "outfitColorPalette",
            },
            {
                level: 10,
                gp: 50,
            },
            {
                level: 11,
                item: "emote_starstruck",
            },
            {
                level: 12,
                item: "outfitStreetArt",
            },
            {
                level: 13,
                item: "fist_retrhorizon",
            },
            {
                level: 14,
                item: "emote_rad",
            },
            {
                level: 15,
                gp: 50,
            },
            {
                level: 16,
                item: "outfitBlueZone",
            },
            {
                level: 17,
                item: "fist_meteorNite",
            },
            {
                level: 18,
                item: "emote_logometeor",
            },
            {
                level: 19,
                item: "outfitStarryNight",
            },
            {
                level: 20,
                gp: 75,
            },
            {
                level: 21,
                item: "karambit_prismatic",
            },
            {
                level: 30,
                item: "outfitEventHorizon",
            },
            {
                level: 50,
                gp: 200,
            },
            {
                level: 65,
                item: "fist_ghostPoke",
            },
            {
                level: 80,
                item: "outfitHotMagma",
            },
        ],
        premiumItems: [
            {
                level: 2,
                item: "emote_rainy_day",
            },
            {
                level: 3,
                gp: 100,
            },
            {
                level: 5,
                item: "outfitGaudisque",
            },
            {
                level: 6,
                gp: 120,
            },
            {
                level: 7,
                item: "outfitAstronaut",
            },
            {
                level: 9,
                item: "outfitMeow",
            },
            {
                level: 10,
                gp: 130,
            },
            {
                level: 12,
                item: "emote_buuurn",
            },
            {
                level: 14,
                item: "huntsman_blackwater",
            },
            {
                level: 15,
                gp: 140,
            },
            {
                level: 17,
                item: "fist_frostpunch",
            },
            {
                level: 20,
                item: "outfitDiamondy",
                gp: 100,
            },
            {
                level: 30,
                item: "death_toon_blast",
                gp: 100,
            },
            {
                level: 65,
                gp: 150,
            },
            {
                level: 80,
                item: "outfitBlueMecha",
                gp: 300,
            },
        ],
    },
    pass_survivr3: {
        type: "pass",
        premiumPrice: 1500,
        unlockAllPrice: 3000,
        xp: [
            50, 50, 50, 50, 50, 50, 50, 50, 75, 75, 75, 75, 75, 75, 100, 100, 100, 125,
            125, 150, 75, 75, 75,
        ],
        items: [
            {
                level: 2,
                item: "outfitWhiteDay",
            },
            {
                level: 3,
                item: "fist_milkshaked",
            },
            {
                level: 4,
                item: "emote_chimpion",
            },
            {
                level: 5,
                gp: 25,
            },
            {
                level: 6,
                item: "outfitUrbanGlitch",
            },
            {
                level: 7,
                item: "emote_son",
            },
            {
                level: 8,
                item: "fist_vitaminC",
            },
            {
                level: 9,
                item: "outfitPython",
            },
            {
                level: 10,
                gp: 50,
            },
            {
                level: 11,
                item: "emote_stop",
            },
            {
                level: 12,
                item: "outfitCyberpunk",
            },
            {
                level: 13,
                item: "fist_watermelon",
            },
            {
                level: 14,
                item: "emote_tuff",
            },
            {
                level: 15,
                gp: 50,
            },
            {
                level: 16,
                item: "outfitEnergyWave",
            },
            {
                level: 17,
                item: "fist_cocoNut",
            },
            {
                level: 19,
                item: "outfitSolarAegis",
            },
            {
                level: 20,
                gp: 75,
            },
            {
                level: 21,
                item: "karambit_drowned",
            },
            {
                level: 30,
                item: "outfitAuresis",
            },
            {
                level: 40,
                item: "fist_inkyBusiness",
            },
            {
                level: 50,
                gp: 200,
            },
            {
                level: 65,
                item: "mosin_gilded",
            },
            {
                level: 80,
                item: "outfitIgris",
            },
        ],
        premiumItems: [
            {
                level: 2,
                item: "emote_sad_boffy",
            },
            {
                level: 3,
                gp: 100,
            },
            {
                level: 5,
                item: "outfitVoidcore",
            },
            {
                level: 6,
                gp: 120,
            },
            {
                level: 7,
                item: "outfitArchaicCrown",
            },
            {
                level: 9,
                item: "outfitBee",
            },
            {
                level: 10,
                gp: 130,
            },
            {
                level: 12,
                item: "emote_wilted_rose",
            },
            {
                level: 14,
                item: "guthook_woodland",
            },
            {
                level: 15,
                gp: 140,
            },
            {
                level: 17,
                item: "fist_fritterPunch",
            },
            {
                level: 20,
                item: "outfitCupcake",
            },
            {
                level: 30,
                gp: 145,
            },
            {
                level: 40,
                item: "death_billionaire",
            },
            {
                level: 65,
                gp: 150,
            },
            {
                level: 80,
                item: "outfitBeru",
            },
        ],
    },
    pass_survivr4: {
        type: "pass",
        premiumPrice: 1500,
        unlockAllPrice: 3000,
        xp: [
            50, 50, 50, 50, 50, 50, 50, 50, 75, 75, 75, 75, 75, 75, 100, 100, 100, 125,
            125, 150, 75, 75, 75,
        ],
        items: [
            {
                level: 2,
                item: "outfitItsMeCoin",
            },
            {
                level: 3,
                item: "fist_candyCorn",
            },
            {
                level: 4,
                item: "emote_facepalm",
            },
            {
                level: 5,
                gp: 25,
            },
            {
                level: 6,
                item: "outfitHazard",
            },
            {
                level: 7,
                item: "emote_wifail",
            },
            {
                level: 8,
                item: "fist_skeleton",
            },
            {
                level: 9,
                item: "outfitAutumnSweater",
            },
            {
                level: 10,
                gp: 50,
            },
            {
                level: 11,
                item: "emote_friend_ghost",
            },
            {
                level: 12,
                item: "outfitMummy",
            },
            {
                level: 13,
                item: "fist_acorn",
            },
            {
                level: 14,
                item: "emote_loot_bones",
            },
            {
                level: 15,
                gp: 50,
            },
            {
                level: 16,
                item: "outfitForestPlaid",
            },
            {
                level: 17,
                item: "fist_mapleLeaves",
            },
            {
                level: 19,
                item: "outfitStickySituation",
            },
            {
                level: 20,
                gp: 75,
            },
            {
                level: 21,
                item: "carvingfork",
            },
            {
                level: 30,
                item: "outfitPie",
            },
            {
                level: 40,
                item: "fist_ovenMitts",
            },
            {
                level: 50,
                gp: 200,
            },
            {
                level: 65,
                item: "spas16_jackolantern",
            },
            {
                level: 70,
                item: "outfitGobble",
            },
            {
                level: 75,
                gp: 250,
            },
            {
                level: 80,
                item: "outfitCrimsonOni",
            },
        ],
        premiumItems: [
            {
                level: 2,
                item: "emote_eyebags",
            },
            {
                level: 3,
                gp: 100,
            },
            {
                level: 5,
                item: "outfitAutumnForest",
            },
            {
                level: 6,
                gp: 120,
            },
            {
                level: 7,
                item: "outfitGhost",
            },
            {
                level: 9,
                item: "death_halloween_treats",
            },
            {
                level: 10,
                gp: 130,
            },
            {
                level: 12,
                item: "emote_victory",
            },
            {
                level: 14,
                item: "knife_bone",
            },
            {
                level: 15,
                gp: 140,
            },
            {
                level: 17,
                item: "fist_pumpkin",
            },
            {
                level: 20,
                item: "outfitCandy",
            },
            {
                level: 30,
                gp: 145,
            },
            {
                level: 40,
                item: "death_maple_leaves",
            },
            {
                level: 65,
                item: "outfitEclipse",
            },
            {
                level: 70,
                gp: 150,
            },
            {
                level: 80,
                item: "outfitPlaqueDoctor",
            },
        ],
    },
    pass_survivr5: {
        type: "pass",
        premiumPrice: 1500,
        unlockAllPrice: 10000,
        overflowReward: {
            xp: 100,
            gp: 150,
        },
        xp: [
            50, 50, 50, 50, 50, 50, 50, 50, 75, 75, 75, 75, 75, 75, 100, 100, 100, 125,
            125, 150, 75, 75, 75,
        ],
        items: [
            {
                level: 3,
                item: "outfitMushroom",
            },
            {
                level: 5,
                gp: 25,
            },
            {
                level: 6,
                item: "emote_hotcocoa",
            },
            {
                level: 7,
                item: "candy_cane",
            },
            {
                level: 9,
                item: "emote_freezing",
            },
            {
                level: 10,
                gp: 50,
            },
            {
                level: 12,
                item: "outfitPenguin",
            },
            {
                level: 14,
                item: "emote_uno_2_4",
            },
            {
                level: 15,
                gp: 50,
            },
            {
                level: 17,
                item: "mp220_candycane",
            },
            {
                level: 20,
                item: "emote_gingerbread",
            },
            {
                level: 25,
                item: "nunchucks",
            },
            {
                level: 30,
                gp: 75,
            },
            {
                level: 35,
                item: "emote_inLove",
            },
            {
                level: 40,
                item: "outfitNutcracker",
            },
            {
                level: 45,
                item: "guitar",
            },
            {
                level: 50,
                gp: 200,
            },
            {
                level: 55,
                item: "outfitSugarRush",
            },
            {
                level: 60,
                item: "vector_kitsune",
            },
            {
                level: 65,
                item: "outfitArchmage",
            },
            {
                level: 70,
                gp: 250,
            },
            {
                level: 75,
                item: "outfitKitsune",
            },
            {
                level: 80,
                gp: 150,
            },
            {
                level: 85,
                item: "outfitReindeer",
            },
            {
                level: 88,
                gp: 300,
            },
            {
                level: 95,
                gp: 150,
            },
            {
                level: 100,
                item: "outfitSanta",
            },
        ],
        premiumItems: [
            {
                level: 3,
                gp: 100,
            },
            {
                level: 5,
                item: "outfitGiftWrapped",
            },
            {
                level: 6,
                gp: 120,
            },
            {
                level: 7,
                item: "outfitAscendant",
            },
            {
                level: 9,
                item: "death_snow_burst",
            },
            {
                level: 10,
                gp: 130,
            },
            {
                level: 14,
                item: "icicle",
            },
            {
                level: 15,
                gp: 140,
            },
            {
                level: 20,
                item: "outfitHeadliner",
            },
            {
                level: 25,
                item: "mosin_frostbite",
            },
            {
                level: 30,
                gp: 145,
            },
            {
                level: 40,
                item: "butterfly_zero",
            },
            {
                level: 45,
                item: "death_ornament_shatter",
            },
            {
                level: 50,
                gp: 160,
            },
            {
                level: 60,
                item: "outfitYeti",
            },
            {
                level: 65,
                gp: 150,
            },
            {
                level: 75,
                item: "scar_pharaoh",
            },
            {
                level: 80,
                gp: 150,
            },
            {
                level: 85,
                item: "outfitBlackOps",
            },
            {
                level: 88,
                item: "karambit_pharaoh",
            },
            {
                level: 95,
                gp: 175,
            },
            {
                level: 100,
                item: "outfitSunPharaoh",
            },
        ],
    },
};
