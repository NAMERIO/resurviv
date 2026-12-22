import type { MapDefs } from "../../shared/defs/mapDefs";
import { GameConfig } from "../../shared/gameConfig";
import { util } from "../../shared/utils/util";
import { v2 } from "../../shared/utils/v2";
import loadout from "./ui/loadouts";
import type { Locale } from "./ui/localization";

export const debugToolsConfig = {
    enabled: false,

    zoomEnabled: false,
    zoom: GameConfig.scopeZoomRadius.desktop["1xscope"],

    speedEnabled: false,
    speed: GameConfig.player.moveSpeed,

    mapSeed: 0,

    loot: "",
    npc: "motherShip",
    role: "",

    noClip: false,
    godMode: false,
    teleportToPings: false,
    invisible: false,
    infiniteThrowables: false,
    infiniteStreak: false,
    throwFast: false,
    shootFast: false,
    reloadFast: false,
    punchFast: false,
    showPlayerHealth: false,
    moveObjs: false,
    explosionDecalBrush: false,
    kothHillEditor: false,
    kothHillX: 0,
    kothHillY: 0,
};

export const debugRenderConfig = {
    enabled: false,
    players: false,
    obstacles: false,
    loot: false,
    explosions: false,
    rivers: false,
    buildings: {
        buildingBounds: false,
        obstacleBounds: false,
        bridge: false,
        waterEdge: false,
        ceiling: false,
        floors: false,
    },
    structures: {
        buildingBounds: false,
        obstacleBounds: false,
        bridge: false,
        waterEdge: false,
        stairs: false,
    },
};

export const debugHUDConfig = {
    enabled: false,
    position: false,
    objectPools: false,
    fps: {
        show: false,
        showGraph: false,
    },
    ping: {
        show: false,
        showGraph: false,
    },
    netIn: {
        show: false,
        showGraph: false,
    },
};

export type DebugRenderOpts = typeof debugRenderConfig;

export const BuildingEditorConfig = {
    zoom: 1,
    pos: v2.create(0, 0),
    object: "house_red_01",
    map: "main" as keyof typeof MapDefs,
    grid: true,
};

const defaultConfig = {
    muteAudio: false,
    masterVolume: 1,
    soundVolume: 1,
    musicVolume: 1,
    highResTex: true,
    performanceMode: false,
    fpsCap: 0,
    interpolation: true,
    movementPrediction: false,
    /** overridden by ?transport= */
    netTransport: "auto" as "auto" | "websocket" | "webtransport",
    /** Ctrl+Shift+N or ?netstats=1 */
    netStatsOverlay: false,
    localRotation: true,
    screenShake: true,
    controllerDeadZone: 0.18,
    controllerAimSensitivity: 1,
    controllerScopedSensitivity: 0.7,
    controllerAimGuide: true,
    anonPlayerNames: false,
    showClanTags: false,
    touchMoveStyle: "anywhere" as "locked" | "anywhere",
    touchAimStyle: "anywhere" as "locked" | "anywhere",
    touchAimLine: true,
    profile: null as {
        slug: string;
        canUseDeveloper?: boolean;
        canManageNews?: boolean;
    } | null,
    playerName: "",
    region: "na",
    gameModeIdx: 2,
    teamAutoFill: true,
    teamInviteHidden: false,
    language: "en" as Locale,
    prerollGamesPlayed: 0,
    totalGamesPlayed: 0,
    promptAppRate: true,
    regionSelected: false,
    lastNewsTimestamp: 0,
    perkModeRole: "",
    perkModePerk: "",

    serverPerkMode: false,
    loadout: loadout.defaultLoadout(),
    emoteWheelSlots: 8 as 4 | 6 | 8,
    emoteWheelRotated: false,
    sessionCookie: "" as string | null,
    binds: "",
    cachedBgImg: "img/main_splash_surviv.jpg",
    version: 1,
    debugTools: debugToolsConfig,
    debugRenderer: debugRenderConfig,
    debugHUD: debugHUDConfig,
    buildingEditor: BuildingEditorConfig,
};

export type ConfigType = typeof defaultConfig;
export type ConfigKey = keyof ConfigType;

export class ConfigManager {
    loaded = false;
    localStorageAvailable = true;
    config = {} as ConfigType;
    onModifiedListeners: Array<(key?: string) => void> = [];

    load(onLoadCompleteCb: () => void) {
        const onLoaded = (strConfig: string) => {
            let data = {};
            try {
                data = JSON.parse(strConfig);
            } catch (_e) {}
            this.config = util.mergeDeep({}, defaultConfig, data);
            this.checkUpgradeConfig();
            this.onModified();
            this.loaded = true;
            onLoadCompleteCb();
        };
        let storedConfig: string | null = "{}";
        try {
            storedConfig = localStorage.getItem("surviv_config")!;
        } catch (_err) {
            this.localStorageAvailable = false;
        }
        onLoaded(storedConfig);
    }

    store() {
        const strData = JSON.stringify(this.config);
        if (this.localStorageAvailable) {
            // In browsers, like Safari, localStorage setItem is
            // disabled in private browsing mode.
            // This try/catch is here to handle that situation.
            try {
                localStorage.setItem("surviv_config", strData);
            } catch (_e) {}
        }
    }

    set<T extends ConfigKey>(key: T, value: ConfigType[T]) {
        if (!key) {
            return;
        }
        const path = key.split(".");

        let elem = this.config;
        while (path.length > 1) {
            // @ts-expect-error bleh
            elem = elem[path.shift()];
        }
        // @ts-expect-error bleh
        elem[path.shift()] = value;

        this.store();
        this.onModified(key);
    }

    get<T extends ConfigKey>(key: T): ConfigType[T] | undefined {
        if (!key) {
            return undefined;
        }

        const path = key.split(".");
        let elem = this.config as any;
        for (let i = 0; i < path.length; i++) {
            elem = elem[path[i]];
        }
        return elem;
    }

    addModifiedListener(e: (key?: string) => void) {
        this.onModifiedListeners.push(e);
    }

    onModified(key?: string) {
        for (let i = 0; i < this.onModifiedListeners.length; i++) {
            this.onModifiedListeners[i](key);
        }
    }

    checkUpgradeConfig() {
        // validation logic
        this.config.loadout = loadout.validate(this.config.loadout);

        // seem not to be implemeted yet
        // this.get("version");
        // // @TODO: Put upgrade code here
        // this.set("version", 1);
    }
}
