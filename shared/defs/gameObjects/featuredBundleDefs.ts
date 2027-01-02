export type FeaturedBundleSize = "small" | "large";

export interface FeaturedBundleDef {
    name: string;
    size: FeaturedBundleSize;
    items: string[];
    price: number;
    discount?: number;
    durationDays: number;
    seasonal?: {
        start: string;
        end: string;
    };
}

export const PinnedFeaturedBundles: Record<FeaturedBundleSize, string[]> = {
    large: [
        "bundle_onepiece",
        "bundle_batman_catwoman",
        "bundle_superman_wonderwoman",
        "bundle_greenlantern_flash",
    ],
    small: [],
};

export const FeaturedBundleDefs: Record<string, FeaturedBundleDef> = {
    // bundle_galaxy: {
    //     name: "Living Galaxy Set",
    //     size: "small",
    //     items: ["outfitLivingGalaxy", "fist_living_galaxy"],
    //     price: 5000,
    //     durationDays: 7,
    // },

    bundle_bitplosion: {
        name: "Bitplosion Set",
        size: "small",
        items: ["outfitBitplosion", "karambit_blazing"],
        price: 1250,
        durationDays: 7,
    },

    bundle_amethyst: {
        name: "Amethyst Set",
        size: "small",
        items: ["outfitAmethystDisk", "karambit_amethyst"],
        price: 1250,
        durationDays: 7,
    },

    bundle_eventhorizon: {
        name: "Event Horizon Set",
        size: "small",
        items: ["outfitEventHorizon", "karambit_amethyst"],
        price: 2000,
        durationDays: 7,
    },

    bundle_kakashi: {
        name: "Kakashi Set",
        size: "small",
        items: ["outfitKakashi", "katana_kakashi"],
        price: 1550,
        durationDays: 7,
        discount: 0,
    },

    bundle_henchman: {
        name: "Henchman Set",
        size: "small",
        items: ["outfitHenchman", "mallet_harley"],
        price: 2250,
        durationDays: 7,
        discount: 0,
    },

    bundle_christmas1: {
        name: "Christmas Set",
        size: "small",
        items: ["outfitSnowman", "fist_bePresent"],
        price: 2250,
        durationDays: 7,
        discount: 0,
    },

    bundle_christmas2: {
        name: "Christmas Set",
        size: "large",
        items: ["outfitGrinch", "fist_pineFury", "outfitChristmasTree"],
        price: 3250,
        durationDays: 7,
        discount: 0,
    },

    bundle_vitaminD: {
        name: "Vitamin D Set",
        size: "small",
        items: ["outfitVitaminD", "fist_flamingNucleus"],
        price: 850,
        durationDays: 7,
    },

    bundle_dino: {
        name: "Dino Set",
        size: "small",
        items: ["outfitGreenTeaRex", "fist_dinoclaws"],
        price: 1500,
        durationDays: 7,
    },

    bundle_dinos: {
        name: "Dino Set",
        size: "small",
        items: ["outfitGreenTeaRex", "fist_dinoclaws", "outfitDisasteroid"],
        price: 2350,
        durationDays: 7,
    },

    bundle_neondisk: {
        name: "Neon Disk Set",
        size: "small",
        items: ["outfitLasrDisk", "fist_scifi"],
        price: 900,
        durationDays: 7,
    },

    bundle_checkmate: {
        name: "Checkmate Set",
        size: "small",
        items: ["outfitCheckmate", "fist_checkmate"],
        price: 1350,
        durationDays: 7,
    },

    bundle_yinyang: {
        name: "Yin-Yang Set",
        size: "small",
        items: ["outfitYinYang", "fist_checkmate"],
        price: 1350,
        durationDays: 7,
    },

    bundle_yinyangs: {
        name: "Yin-Yangs Set",
        size: "small",
        items: ["outfitYinYang", "outfitYinyangTakeover"],
        price: 950,
        durationDays: 7,
    },

    bundle_wolf: {
        name: "Wolf Set",
        size: "small",
        items: ["outfitWolf", "fist_paws"],
        price: 1350,
        durationDays: 7,
    },

    bundle_dragon: {
        name: "Dragon Set",
        size: "small",
        items: ["outfitDragonTails", "huntsman_bloodmoon"],
        price: 1350,
        durationDays: 7,
    },

    bundle_grunge: {
        name: "Grunge Set",
        size: "small",
        items: ["outfitRiotPlaid", "karambit_rugged"],
        price: 1550,
        durationDays: 7,
    },

    bundle_sirloin: {
        name: "Sir Loin Set",
        size: "small",
        items: ["outfitSirLoin", "fist_cattleBattle"],
        price: 1225,
        durationDays: 7,
    },

    bundle_juleverny: {
        name: "Jule Verny Set",
        size: "small",
        items: ["outfitJuleVerny", "fist_golden_lobster"],
        price: 1350,
        durationDays: 7,
    },

    bundle_prince: {
        name: "Prince Set",
        size: "small",
        items: ["outfitLustrousPaladin", "bayonet_gilded"],
        price: 1250,
        durationDays: 7,
    },

    bundle_pixel: {
        name: "Pixel Attack Set",
        size: "large",
        items: ["outfitMaxAttack", "outfitBitplosion", "fist_squareyCerry"],
        price: 2850,
        durationDays: 7,
    },

    bundle_mask: {
        name: "Mask Set",
        size: "large",
        items: ["outfitMachoLucha2", "outfitCalaca", "outfitTribeMask"],
        price: 2000,
        durationDays: 7,
    },

    bundle_bugcat: {
        name: "Bugcat Set",
        size: "large",
        items: ["outfitBugcat", "fist_paws", "emote_happyghost"],
        price: 2250,
        durationDays: 7,
    },

    bundle_dinner: {
        name: "Dinner Set",
        size: "large",
        items: ["outfitEggnite", "outfitAvocadoh", "outfitBrontoChop"],
        price: 2450,
        durationDays: 7,
    },

    bundle_ninja: {
        name: "Ninja Set",
        size: "large",
        items: [
            "outfitVillageNinja",
            "fist_dreidel",
            "fist_getdowntonite",
            "huntsman_blackwater",
        ],
        price: 3250,
        durationDays: 7,
    },

    bundle_love: {
        name: "Love Set",
        size: "small",
        items: ["outfitILavaYou", "fist_rafflesia"],
        price: 1750,
        durationDays: 7,
        seasonal: {
            start: "02-01",
            end: "02-14",
        },
    },

    bundle_void: {
        name: "Vast Void Set",
        size: "large",
        items: ["outfitEventHorizon", "fist_blackholes", "death_black_hole"],
        price: 1800,
        durationDays: 7,
    },

    bundle_jjk: {
        name: "JJK Set",
        size: "large",
        items: ["outfitGojo", "outfitMahoraga", "knife_toji"],
        price: 2850,
        durationDays: 7,
    },

    bundle_lightning: {
        name: "Lightning Set",
        size: "large",
        items: ["outfitCosmicBlue", "fist_milestones", "emote_radical_ray"],
        price: 1750,
        durationDays: 7,
    },

    bundle_psychadelic: {
        name: "Psychadelic Set",
        size: "small",
        items: ["outfitPsychadelia", "karambit_blazing"],
        price: 1250,
        durationDays: 7,
    },

    bundle_verdigris_mecha: {
        name: "Verdigris Mecha Set",
        size: "small",
        items: ["outfitVerdigrisMecha", "bayonet_gilded"],
        price: 2250,
        discount: 0,
        durationDays: 7,
    },

    bundle_judgement: {
        name: "Reign of Judgment Set",
        size: "large",
        items: ["outfitLatverianSoverign", "outfitVeilHaazareth", "dagger_judgement"],
        price: 2500,
        durationDays: 7,
    },

    bundle_hxh: {
        name: "HxH Set",
        size: "large",
        items: [
            "outfitGon",
            "outfitChrollo",
            "outfitMeruem",
            "outfitHisoka",
            "knife_ben",
        ],
        price: 3750,
        durationDays: 7,
    },

    bundle_flame: {
        name: "Flame Enthuasist Set",
        size: "large",
        items: ["outfitToxicFire", "outfitGhoulFire", "emote_buuurn"],
        price: 3000,
        durationDays: 7,
    },

    bundle_turtle: {
        name: "Turtle Set",
        size: "small",
        items: ["outfitDigiturt", "fist_firstTool"],
        price: 950,
        durationDays: 7,
    },

    bundle_gridflag: {
        name: "Grid Flag Set",
        size: "small",
        items: ["outfitGridflag", "fist_qFist"],
        price: 750,
        durationDays: 7,
    },

    bundle_camo: {
        name: "Camo Set",
        size: "large",
        items: ["outfitMilitary", "karambit_camo", "mosin_camo"],
        price: 1800,
        durationDays: 7,
    },

    bundle_gpdude: {
        name: "GP Dude Set",
        size: "large",
        items: ["outfitGoldenPotatoDude", "karambit_gilded", "spas16_gilded"],
        price: 3000,
        durationDays: 7,
    },

    bundle_pastel: {
        name: "Pastel Set",
        size: "large",
        items: ["outfitMellow", "outfitBlush", "outfitSortaBlue"],
        price: 1100,
        durationDays: 7,
    },

    bundle_floral: {
        name: "Floral Set",
        size: "small",
        items: ["outfitCrimsonHibiscus", "fist_rafflesia"],
        price: 950,
        durationDays: 7,
    },

    bundle_pink: {
        name: "Pink Set",
        size: "small",
        items: ["outfitCrimsonHibiscus", "karambit_bubblegum"],
        price: 1200,
        durationDays: 7,
    },

    bundle_crimson: {
        name: "Crimson Set",
        size: "small",
        items: ["outfitScarletRex", "spas16_crimson", "huntsman_bloodmoon"],
        price: 2500,
        durationDays: 7,
    },

    bundle_donut: {
        name: "Donut Set",
        size: "small",
        items: ["outfitDonut", "fist_fritterPunch"],
        price: 950,
        durationDays: 7,
    },

    bundle_bullseye: {
        name: "Bullseye Set",
        size: "small",
        items: ["outfitItJustMist", "fist_tawget"],
        price: 700,
        durationDays: 7,
    },

    bundle_sakura: {
        name: "Sakura Set",
        size: "large",
        items: ["outfitHopelessRamentic", "outfitCrimsonHibiscus", "kunai_shadow"],
        price: 2150,
        durationDays: 7,
    },

    bundle_farmer: {
        name: "Farmers Set",
        size: "small",
        items: ["outfitHoldinHide", "sickle_farmer"],
        price: 700,
        durationDays: 7,
    },

    bundle_jester: {
        name: "Jester Set",
        size: "small",
        items: ["outfitJinglyJester", "m9bayonet_pink"],
        price: 1700,
        durationDays: 7,
    },

    bundle_gotham: {
        name: "Joker & Harley Set",
        size: "large",
        items: [
            "outfitJoker",
            "outfitHarleyQuinn",
            "knife_joker",
            "bat_harley",
            "death_joker_cards",
        ],
        price: 4500,
        durationDays: 7,
        discount: 0,
    },

    bundle_rainbow: {
        name: "Rainbow Set",
        size: "small",
        items: ["outfitHuedini", "fist_rainbowhands"],
        price: 750,
        durationDays: 7,
    },

    bundle_spooky: {
        name: "Spooky Set",
        size: "large",
        items: ["outfitFrankenMonster", "outfitSpider", "fist_caughtYou"],
        price: 2250,
        durationDays: 7,
        seasonal: {
            start: "10-01",
            end: "10-31",
        },
    },

    bundle_kinggalaxy: {
        name: "King Galaxy Set",
        size: "small",
        items: ["outfitKingGalaxy", "fist_bloody"],
        price: 1250,
        durationDays: 7,
    },

    bundle_desert: {
        name: "Desert Set",
        size: "large",
        items: ["outfitDesertCamo", "outfitCaptnCactus", "outfitTheySeeMeRolling"],
        price: 950,
        durationDays: 7,
    },

    bundle_solarsytem: {
        name: "Solar System Set",
        size: "large",
        items: ["outfitTerra", "outfitLuna", "outfitVitaminD"],
        price: 1750,
        durationDays: 7,
    },

    bundle_geometry: {
        name: "Geometry Set",
        size: "small",
        items: ["outfitGeometric", "fliptechnical_rugged"],
        price: 950,
        durationDays: 7,
    },

    bundle_coffee: {
        name: "Coffee Break Set",
        size: "small",
        items: ["outfitMugnificent", "outfitDonut"],
        price: 1250,
        durationDays: 7,
    },

    bundle_art: {
        name: "Artistic Set",
        size: "small",
        items: ["outfitMondrian", "outfitPaintSplat"],
        price: 850,
        durationDays: 7,
    },

    bundle_watermelon: {
        name: "Watermelon Set",
        size: "small",
        items: ["outfitMelonWater", "fist_watermelon"],
        price: 1000,
        durationDays: 7,
    },

    bundle_poinsetee: {
        name: "Poinsetee Set",
        size: "small",
        items: ["outfitPoinsetee", "fist_leaf"],
        price: 1050,
        durationDays: 7,
    },

    bundle_iceage: {
        name: "Stone Age Set",
        size: "small",
        items: ["outfitCavePaintings", "outfitMultiTusking"],
        price: 1000,
        durationDays: 7,
    },

    bundle_chiikawa: {
        name: "Chiikawa Set",
        size: "small",
        items: ["outfitHachiware", "outfitUnagi"],
        price: 1750,
        durationDays: 7,
    },

    bundle_ref: {
        name: "Referee Set",
        size: "small",
        items: ["outfitReferee", "emote_whistle"],
        price: 1250,
        durationDays: 7,
    },

    bundle_naruto: {
        name: "Naruto Set",
        size: "large",
        items: ["outfitNaruto", "outfitSakura", "outfitSasuke", "kunai_shadow"],
        price: 3750,
        durationDays: 7,
    },

    bundle_onepiece: {
        name: "One Piece Set",
        size: "large",
        items: ["outfitLuffy", "outfitZoro", "outfitNami", "outfitSanji", "outfitAce"],
        price: 4750,
        durationDays: 7,
    },

    bundle_batman_catwoman: {
        name: "Batman & Catwoman Set",
        size: "large",
        items: [
            "outfitBatman",
            "outfitCatwoman",
            "batarang",
            "bat_catwoman",
            "emote_unimpressed",
            "emote_purrfect",
        ],
        price: 4750,
        durationDays: 7,
    },

    bundle_superman_wonderwoman: {
        name: "Superman & Wonder Woman Set",
        size: "large",
        items: [
            "outfitSuperman",
            "outfitWonderWoman",
            "fist_solar",
            "emote_heatvision",
            "emote_starstruck_wonder",
        ],
        price: 4750,
        durationDays: 7,
    },

    bundle_greenlantern_flash: {
        name: "Green Lantern & Flash Set",
        size: "large",
        items: [
            "outfitGreenLantern",
            "outfitFlash",
            "saber_lantern",
            "fist_velocity",
            "emote_charged",
            "emote_too_fast",
        ],
        price: 4750,
        durationDays: 7,
    },

    bundle_custom: {
        name: "Custom Set",
        size: "large",
        items: ["outfitDiamond", "outfitBullyGear", "outfitStepz"],
        price: 2000,
        durationDays: 7,
    },
};
