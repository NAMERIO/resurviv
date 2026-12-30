import { DeadlyTrailsConfig } from "../../deathmatch/deadlyTrails";
import { util } from "../../utils/util";
import type { MapDef } from "../mapDefs";
import { Main, type PartialMapDef } from "./baseDefs";

const DeadlyTrailsMapDef: PartialMapDef = {
    desc: {
        name: "Deadly Trails",
        icon: "img/gui/deadly-trails.svg",
        buttonCss: "btn-mode-cobalt",
        buttonText: "DEADLY TRAILS",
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
            baseWidth: DeadlyTrailsConfig.mapSize,
            baseHeight: DeadlyTrailsConfig.mapSize,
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

export const DeathmatchDeadlyTrails = util.mergeDeep(
    {},
    Main,
    DeadlyTrailsMapDef,
) as MapDef;
