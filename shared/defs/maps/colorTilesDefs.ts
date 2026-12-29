import { ColorTilesConfig } from "../../deathmatch/colorTiles";
import { util } from "../../utils/util";
import type { MapDef } from "../mapDefs";
import { Main, type PartialMapDef } from "./baseDefs";

const ColorTilesMapDef: PartialMapDef = {
    desc: {
        name: "Color Tiles",
        icon: "img/gui/color-tiles.svg",
        buttonCss: "btn-mode-cobalt",
        buttonText: "COLOR TILES",
        backgroundImg: "img/main_splash.png",
    },
    gameMode: {
        maxPlayers: 30,
        killLeaderEnabled: false,
        disableGas: true,
    },
    assets: {
        atlases: ["gradient", "loadout", "shared", "main"],
    },
    gameConfig: {
        planes: {
            timings: [],
            crates: [],
        },
    },
    mapGen: {
        map: {
            baseWidth: ColorTilesConfig.mapSize,
            baseHeight: ColorTilesConfig.mapSize,
            scale: { small: 1, large: 1 },
            extension: 0,
            shoreInset: 8,
            grassInset: 6,
            rivers: {
                lakes: [],
                weights: [],
                smoothness: 0,
                masks: [],
                spawnCabins: false,
            },
        },
        places: [],
        customSpawnRules: { locationSpawns: [], placeSpawns: [] },
        densitySpawns: [{}],
        fixedSpawns: [{}],
        randomSpawns: [],
        spawnReplacements: [{}],
        importantSpawns: [],
    },
};

export const DeathmatchColorTiles = util.mergeDeep({}, Main, ColorTilesMapDef) as MapDef;
