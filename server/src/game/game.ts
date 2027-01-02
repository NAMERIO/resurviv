import fs from "node:fs";
import path from "node:path";
import type { AmongUsRole } from "../../../shared/defs/amongUsRoleDefs";
import { WeaponTypeToDefs } from "../../../shared/defs/gameObjectDefs";
import type { MapDefs } from "../../../shared/defs/mapDefs";
import {
    type AmongUsImpostorCount,
    type ArenaTeam,
    DefaultAmongUsImpostorCount,
    DefaultPrivateLobbyMiniGame,
    isBotDuelMiniGame,
    isFreeForAllMiniGame,
    normalizeAmongUsImpostorCount,
    privateLobbyMiniGameUsesKnockdowns,
} from "../../../shared/defs/miniGame";
import {
    defaultMapSettings,
    normalizeMapSettings,
    type PrivateLobbyMapSettings,
    privateLobbyMiniGameUsesMapSettings,
} from "../../../shared/defs/privateLobbyMap";
import {
    hasStartingGuns,
    normalizeStartingGuns,
    type PrivateLobbyStartingGuns,
    privateLobbyMiniGameUsesStartingGuns,
    type StartingGunSlot,
} from "../../../shared/defs/startingGuns";
import { GameConfig, TeamMode } from "../../../shared/gameConfig";
import * as net from "../../../shared/net/net";
import { GameModeStatus } from "../../../shared/types/stats";
import type { Loadout } from "../../../shared/utils/loadout";
import { math } from "../../../shared/utils/math";
import { util } from "../../../shared/utils/util";
import { v2 } from "../../../shared/utils/v2";
import { isBattleRoyaleMapName } from "../battleroyale/helpers";
import { Config } from "../config";
import { ServerLogger } from "../utils/logger";
import { apiPrivateRouter, HTTPRateLimit } from "../utils/serverHelpers";
import {
    type FindGamePrivateBody,
    ProcessMsgType,
    type SaveArenaReplayBody,
    type SaveGameBody,
    type ServerGameConfig,
    type UpdateDataMsg,
} from "../utils/types";
import { BedWarManager } from "./bedWarManager";
import { BotDuelController } from "./botDuelController";
import { CaptureTheFlagManager } from "./captureTheFlagManager";
import { ColorTilesManager } from "./colorTilesManager";
import { DeadlyTrailsManager } from "./deadlyTrailsManager";
import { DeathmatchRoundManager } from "./deathmatchRoundManager";
import { DominationManager } from "./dominationManager";
import { FreeFallTicketDrop } from "./freeFallTicketDrop";
import { GameModeManager } from "./gameModeManager";
import { Grid } from "./grid";
import { GunGameManager } from "./gunGameManager";
import { KingOfTheHillManager } from "./kingOfTheHillManager";
import { GameMap } from "./map";
import { MapUpdates } from "./mapUpdates";
import { AirdropBarn } from "./objects/airdrop";
import { BulletBarn } from "./objects/bullet";
import { DeadBodyBarn } from "./objects/deadBody";
import { DecalBarn } from "./objects/decal";
import { ExplosionBarn } from "./objects/explosion";
import { type GameObject, ObjectRegister } from "./objects/gameObject";
import { Gas } from "./objects/gas";
import { LootBarn } from "./objects/loot";
import { MapIndicatorBarn } from "./objects/mapIndicator";
import { NpcBarn } from "./objects/npc";
import { PlaneBarn } from "./objects/plane";
import { PlayerBarn } from "./objects/player";
import { ProjectileBarn } from "./objects/projectile";
import { SmokeBarn } from "./objects/smoke";
import { PlantTheBombManager } from "./plantTheBombManager";
import { PluginManager } from "./pluginManager";
import { Profiler } from "./profiler";
import { Recorder } from "./replay";
import type { RoundPointsManager } from "./roundPointsManager";
import { ZoneDeathmatchManager } from "./zoneDeathmatchManager";

const mergeWeaponStats = (
    left: Record<string, number> = {},
    right: Record<string, number> = {},
): Record<string, number> => {
    const merged = { ...left };
    for (const [weaponType, kills] of Object.entries(right)) {
        merged[weaponType] = (merged[weaponType] ?? 0) + kills;
    }
    return merged;
};

export interface JoinTokenData {
    expiresAt: number;
    userId: string | null;
    clanName?: string | null;
    clanTagColor?: string | null;
    canUseDeveloper: boolean;
    findGameIp: string;
    spectator?: boolean;
    loadout?: Loadout;
    arenaTeam?: ArenaTeam;
    quests?: string[];
    groupData: {
        autoFill: boolean;
        playerCount: number;
        groupHashToJoin: string;
    };
}

const EnemyRevealInterval = 30;
const EnemyRevealFirstDelay = 1;
const EnemyRevealExcludedMiniGames = ["hide_and_seek", "infected", "among_us"];

export class Game {
    started = false;
    stopped = false;
    allowJoin = false;
    battleRoyaleJoinClosed = false;
    over = false;
    startedTime = 0;
    stopTicker = 0;
    emptyTicker = 0;
    id: string;
    teamMode: TeamMode;
    mapName: keyof typeof MapDefs;
    isTeamMode: boolean;
    config: ServerGameConfig;
    arenaPrivate: boolean;
    freeFallTicketDrop = new FreeFallTicketDrop(this);
    miniGame: ServerGameConfig["miniGame"];
    amongUsImpostorCount: AmongUsImpostorCount;
    disableAirstrikes: boolean;
    movingZone: boolean;
    zoneMode: "classic" | "rapid" | "blitz";
    disablePerks: boolean;
    disableLooting: boolean;
    noLoot: boolean;
    knockdowns: boolean;
    showEnemiesOnMap: boolean;
    startingGuns: PrivateLobbyStartingGuns;
    startingGunsEnabled: boolean;
    mapSettings: PrivateLobbyMapSettings;
    startingGunBags: Record<StartingGunSlot, string[]> = { primary: [], secondary: [] };
    startingGunPicks: Record<StartingGunSlot, string[]> = { primary: [], secondary: [] };
    infectedHumansWon = false;
    hideAndSeekHidersWon = false;
    hideAndSeekWinningTeam?: ArenaTeam;
    amongUsWinningRole?: AmongUsRole;
    captureTheFlagManager: CaptureTheFlagManager;
    kingOfTheHillManager: KingOfTheHillManager;
    dominationManager: DominationManager;
    gunGameManager: GunGameManager;
    bedWarManager: BedWarManager;
    plantTheBombManager: PlantTheBombManager;
    deathmatchRoundManager: DeathmatchRoundManager;
    botDuelController: BotDuelController;

    get botDuel() {
        return this.arenaPrivate && isBotDuelMiniGame(this.miniGame);
    }
    zoneDeathmatchManager: ZoneDeathmatchManager;
    colorTilesManager: ColorTilesManager;
    deadlyTrailsManager: DeadlyTrailsManager;
    arenaStartLockTimer = 0;
    arenaLastCountdownSecond = -1;
    arenaGoBroadcasted = false;
    pluginManager = new PluginManager(this);
    modeManager: GameModeManager;
    readonly aprilFoolsGunTypes: string[];

    leaderboard = new Map<
        string,
        {
            kills: number;
            name: string;
        }
    >();
    sortedLeaderboardPlayers: Array<{ name: string; kills: number }> = [];
    leaderboardDirty = false;

    tickTimeWarnThreshold = (1000 / Config.gameTps) * 4;
    gameTickWarnings = 0;

    netSyncWarnThreshold = (1000 / Config.netSyncTps) * 4;
    netSyncWarnings = 0;

    grid: Grid<GameObject>;
    objectRegister: ObjectRegister;

    joinTokens = new Map<string, JoinTokenData>();
    joinSpamRateLimit = new HTTPRateLimit(5, 10000);
    autoBanningIps = new Set<string>();

    get aliveCount(): number {
        return this.playerBarn.livingPlayers.length;
    }

    get trueAliveCount(): number {
        return this.playerBarn.livingPlayers.filter((p) => !p.disconnected).length;
    }

    /**
     * All msgs created this tick that will be sent to all players
     * cached in a single stream
     */
    msgsToSend = new net.MsgStream(new ArrayBuffer(4096));
    pendingStateMsgs = new Map<net.MsgType, net.Msg>();
    /** Big map stats table and quest progress, sent outside the tick update. */
    private readonly mapUpdates = new MapUpdates();

    playerBarn: PlayerBarn;
    lootBarn: LootBarn;
    deadBodyBarn: DeadBodyBarn;
    decalBarn: DecalBarn;
    projectileBarn: ProjectileBarn;
    bulletBarn: BulletBarn;
    smokeBarn: SmokeBarn;
    airdropBarn: AirdropBarn;

    explosionBarn: ExplosionBarn;
    planeBarn: PlaneBarn;
    mapIndicatorBarn: MapIndicatorBarn;
    npcBarn: NpcBarn;

    map: GameMap;
    gas: Gas;

    now!: number;
    tickInterval = 1 / Config.gameTps;

    perfTicker = 0;
    tickTimes: number[] = [];

    logger: ServerLogger;

    start = Date.now();

    profiler = new Profiler();

    recorder?: Recorder;
    readonly arenaLobbyCode: string;

    constructor(
        id: string,
        config: ServerGameConfig,
        readonly sendSocketMsg: (id: string, data: Uint8Array) => void,
        readonly closeSocket: (id: string, reason?: string) => void,
        readonly sendData?: (data: UpdateDataMsg) => void,
    ) {
        this.id = id;
        this.logger = new ServerLogger(`Game #${this.id.substring(0, 4)}`);
        this.logger.info("Creating");

        this.config = config;
        this.arenaPrivate = !!config.arenaPrivate;
        this.arenaLobbyCode = config.groupHash ?? "";
        this.miniGame = config.miniGame ?? DefaultPrivateLobbyMiniGame;
        this.amongUsImpostorCount =
            this.miniGame === "among_us"
                ? normalizeAmongUsImpostorCount(config.amongUsImpostorCount)
                : DefaultAmongUsImpostorCount;
        const bareArena =
            this.miniGame === "color_tiles" || this.miniGame === "deadly_trails";
        this.disableAirstrikes = this.botDuel || bareArena || !!config.disableAirstrikes;
        this.movingZone = !!config.movingZone;
        this.zoneMode = config.zoneMode || "classic";
        this.disablePerks =
            this.botDuel ||
            bareArena ||
            this.miniGame === "gun_game" ||
            !!config.disablePerks;
        this.disableLooting =
            this.botDuel ||
            bareArena ||
            this.miniGame === "gun_game" ||
            !!config.disableLooting;
        this.noLoot = bareArena || (!this.botDuel && !!config.noLoot);
        this.knockdowns =
            this.arenaPrivate &&
            privateLobbyMiniGameUsesKnockdowns(this.miniGame) &&
            !!config.knockdowns;
        this.showEnemiesOnMap = config.showEnemiesOnMap !== false;
        this.startingGuns = normalizeStartingGuns(config.startingGuns);
        this.startingGunsEnabled =
            this.arenaPrivate &&
            privateLobbyMiniGameUsesStartingGuns(this.miniGame) &&
            hasStartingGuns(this.startingGuns);
        this.mapSettings =
            this.arenaPrivate && privateLobbyMiniGameUsesMapSettings(this.miniGame)
                ? normalizeMapSettings(config.mapSettings)
                : defaultMapSettings();

        if (this.arenaPrivate && Config.replays.enabled) {
            this.recorder = new Recorder(this);
        }

        this.teamMode =
            this.botDuel ||
            (isFreeForAllMiniGame(this.miniGame) && this.miniGame !== "zone_deathmatch")
                ? TeamMode.Solo
                : config.teamMode;
        this.mapName = this.botDuel ? "main" : config.mapName;
        this.isTeamMode = this.teamMode !== TeamMode.Solo;

        this.map = new GameMap(this);
        this.aprilFoolsGunTypes = Object.entries(WeaponTypeToDefs.gun)
            .filter(([, def]) => !def.noDrop)
            .map(([type]) => type);
        this.grid = new Grid(this.map.width, this.map.height);
        this.objectRegister = new ObjectRegister(this.grid);

        this.playerBarn = new PlayerBarn(this);
        this.lootBarn = new LootBarn(this);
        this.deadBodyBarn = new DeadBodyBarn(this);
        this.decalBarn = new DecalBarn(this);
        this.projectileBarn = new ProjectileBarn(this);
        this.bulletBarn = new BulletBarn(this);
        this.smokeBarn = new SmokeBarn(this);
        this.airdropBarn = new AirdropBarn(this);
        this.explosionBarn = new ExplosionBarn(this);
        this.planeBarn = new PlaneBarn(this);
        this.explosionBarn = new ExplosionBarn(this);
        this.planeBarn = new PlaneBarn(this);
        this.mapIndicatorBarn = new MapIndicatorBarn();

        this.gas = new Gas(this);
        this.npcBarn = new NpcBarn(this);

        this.captureTheFlagManager = new CaptureTheFlagManager(this);
        this.kingOfTheHillManager = new KingOfTheHillManager(this);
        this.dominationManager = new DominationManager(this);
        this.gunGameManager = new GunGameManager(this);
        this.bedWarManager = new BedWarManager(this);
        this.plantTheBombManager = new PlantTheBombManager(this);
        this.deathmatchRoundManager = new DeathmatchRoundManager(this);
        this.botDuelController = new BotDuelController(this);
        this.zoneDeathmatchManager = new ZoneDeathmatchManager(this);
        this.colorTilesManager = new ColorTilesManager(this);
        this.deadlyTrailsManager = new DeadlyTrailsManager(this);
        this.modeManager = new GameModeManager(this);

        if (
            this.map.factionMode ||
            this.captureTheFlagManager.enabled ||
            this.kingOfTheHillManager.enabled ||
            this.dominationManager.enabled ||
            this.bedWarManager.enabled ||
            this.plantTheBombManager.enabled
        ) {
            const teamCount =
                this.captureTheFlagManager.enabled ||
                this.kingOfTheHillManager.enabled ||
                this.dominationManager.enabled ||
                this.bedWarManager.enabled ||
                this.plantTheBombManager.enabled
                    ? 2
                    : this.map.mapDef.gameMode.factions!;
            for (let i = 1; i <= teamCount; i++) {
                this.playerBarn.addTeam(i);
            }
        }
    }

    getRandomAprilFoolsGunType(excludeType?: string): string {
        if (!this.map.aprilFoolsMode || this.aprilFoolsGunTypes.length === 0) {
            return excludeType ?? "";
        }

        if (this.aprilFoolsGunTypes.length === 1) {
            return this.aprilFoolsGunTypes[0];
        }

        let selected =
            this.aprilFoolsGunTypes[
                util.randomInt(0, this.aprilFoolsGunTypes.length - 1)
            ];

        if (excludeType && selected === excludeType) {
            let guard = 24;
            while (selected === excludeType && guard-- > 0) {
                selected =
                    this.aprilFoolsGunTypes[
                        util.randomInt(0, this.aprilFoolsGunTypes.length - 1)
                    ];
            }
        }

        return selected;
    }

    async init() {
        await this.pluginManager.loadPlugins();
        this.map.init();
        this.npcBarn.init();
        this.captureTheFlagManager.init();
        this.kingOfTheHillManager.init();
        this.dominationManager.init();
        this.bedWarManager.init();
        this.plantTheBombManager.init();
        this.pluginManager.emit("gameCreated", this);

        this.allowJoin = true;
        this.logger.info(`Created in ${Date.now() - this.start} ms`);

        this.updateData();
    }

    getStartingGun(slot: StartingGunSlot, teamSlot: number): string | undefined {
        const pool = this.startingGuns[slot];
        if (!this.startingGunsEnabled || pool.length === 0) return undefined;
        if (pool.length === 1) return pool[0];

        const drawFromBag = () => {
            const bag = this.startingGunBags[slot];
            if (bag.length === 0) {
                bag.push(...pool);
                util.shuffleArray(bag);
            }
            return bag.pop()!;
        };

        if (teamSlot < 0) return drawFromBag();

        const picks = this.startingGunPicks[slot];
        while (picks.length <= teamSlot) {
            picks.push(drawFromBag());
        }
        return picks[teamSlot];
    }

    updateEnemyReveal(dt: number) {
        if (
            !this.arenaPrivate ||
            this.showEnemiesOnMap ||
            !this.started ||
            this.over ||
            this.arenaStartLockTimer > 0 ||
            this.map.amongUsMode ||
            EnemyRevealExcludedMiniGames.includes(this.miniGame ?? "")
        ) {
            for (const player of this.playerBarn.players) {
                player.enemyRevealTicker = EnemyRevealFirstDelay;
            }
            return;
        }

        const livingPlayers = this.playerBarn.livingPlayers;
        for (const player of this.playerBarn.players) {
            if (player.dead || player.spectatorOnly) continue;
            if (player.disconnected || player.awaitingSelection) {
                player.enemyRevealTicker = EnemyRevealFirstDelay;
                continue;
            }

            player.enemyRevealTicker -= dt;
            if (player.enemyRevealTicker > 0) continue;
            player.enemyRevealTicker = EnemyRevealInterval;

            for (const enemy of livingPlayers) {
                if (enemy.teamId === player.teamId || enemy.spectatorOnly) continue;
                this.playerBarn.addEnemyRevealPing(enemy.pos, player.__id);
            }
        }
    }

    update(dt?: number) {
        if (!this.allowJoin) return;
        this.profiler.flush();

        const now = performance.now();
        if (!this.now) this.now = now;
        dt ??= math.clamp((now - this.now) / 1000, 0.001, 1 / 8);
        this.tickInterval += (dt - this.tickInterval) * 0.05;

        this.now = now;

        if (this.arenaPrivate && this.arenaStartLockTimer > 0) {
            const secondsLeft = Math.ceil(this.arenaStartLockTimer);
            if (secondsLeft !== this.arenaLastCountdownSecond) {
                this.arenaLastCountdownSecond = secondsLeft;
                const countdownMsg = new net.ArenaCountdownMsg();
                countdownMsg.seconds = secondsLeft;
                countdownMsg.go = false;
                this.broadcastMsg(net.MsgType.ArenaCountdown, countdownMsg);
            }
            this.arenaStartLockTimer = Math.max(0, this.arenaStartLockTimer - dt);
            if (this.arenaStartLockTimer <= 0 && !this.arenaGoBroadcasted) {
                this.arenaGoBroadcasted = true;
                const countdownMsg = new net.ArenaCountdownMsg();
                countdownMsg.seconds = 0;
                countdownMsg.go = true;
                this.broadcastMsg(net.MsgType.ArenaCountdown, countdownMsg);
            }
        }

        if (this.over) {
            this.stopTicker -= dt;
            if (this.stopTicker <= 0) {
                this.stop();
                return;
            }
        }

        if (this.playerBarn.players.length === 0) {
            this.emptyTicker += dt;
            if (this.emptyTicker >= 60) {
                this.logger.info("No players for 60 seconds, stopping");
                this.stop();
                return;
            }
        } else {
            this.emptyTicker = 0;
        }

        if (!this.started) {
            this.started = this.modeManager.isGameStarted();
            if (this.started) {
                this.recorder?.start();
                if (!this.gunGameManager.enabled) this.gas.advanceGasStage();
            }
        }

        if (this.started) this.startedTime += dt;

        //
        // Update modules
        //
        this.profiler.addSample("gas");
        if (!this.gunGameManager.enabled) this.gas.update(dt);
        this.gunGameManager.update(dt);
        this.profiler.endSample();

        this.profiler.addSample("players");
        if (this.botDuel) this.botDuelController.update(dt);
        this.playerBarn.update(dt);
        this.updateEnemyReveal(dt);
        this.profiler.endSample();

        this.profiler.addSample("npcs");
        this.npcBarn.update(dt);
        this.profiler.endSample();

        this.profiler.addSample("captureTheFlag");
        this.captureTheFlagManager.update(dt);
        this.profiler.endSample();

        this.profiler.addSample("kingOfTheHill");
        this.kingOfTheHillManager.update(dt);
        this.profiler.endSample();

        this.profiler.addSample("domination");
        this.dominationManager.update(dt);
        this.profiler.endSample();

        this.profiler.addSample("bedWar");
        this.bedWarManager.update(dt);
        this.profiler.endSample();

        this.profiler.addSample("plantTheBomb");
        this.plantTheBombManager.update(dt);
        this.deathmatchRoundManager.update(dt);
        this.zoneDeathmatchManager.update(dt);
        this.colorTilesManager.update(dt);
        this.deadlyTrailsManager.update(dt);
        this.profiler.endSample();

        this.profiler.addSample("map");
        this.map.update(dt);
        this.profiler.endSample();

        this.profiler.addSample("loot");
        this.lootBarn.update(dt);
        this.profiler.endSample();

        this.profiler.addSample("bullets");
        this.bulletBarn.update(dt);
        this.profiler.endSample();

        this.profiler.addSample("projectiles");
        this.projectileBarn.update(dt);
        this.profiler.endSample();

        this.profiler.addSample("explosions");
        this.explosionBarn.update();
        this.profiler.endSample();

        this.profiler.addSample("smoke");
        this.smokeBarn.update(dt);
        this.profiler.endSample();

        this.profiler.addSample("airdrops");
        this.airdropBarn.update(dt);
        this.profiler.endSample();

        this.profiler.addSample("deadBodies");
        this.deadBodyBarn.update(dt);
        this.profiler.endSample();

        this.profiler.addSample("decals");
        this.decalBarn.update(dt);
        this.profiler.endSample();

        this.profiler.addSample("planes");
        this.planeBarn.update(dt);
        this.profiler.endSample();

        const tickTime = performance.now() - this.now;

        if (tickTime > 1000) {
            let errString = `Tick took over 1 second! ${tickTime.toFixed(2)}ms\n`;
            errString += "Profiler stats:\n";
            errString += this.profiler.getStats();
            this.logger.error(errString);
        } else if (tickTime > this.tickTimeWarnThreshold) {
            this.logger.warn(
                `Tick took over ${this.tickTimeWarnThreshold}ms! ${tickTime.toFixed(2)}ms`,
            );
            this.gameTickWarnings++;

            if (this.gameTickWarnings > 20) {
                let errString = `Server is overloaded! Increasing tickTimeWarnThreshold.\n`;
                errString += "Profiler stats:\n";
                errString += this.profiler.getStats();
                this.logger.warn(errString);

                this.gameTickWarnings = 0;
                this.tickTimeWarnThreshold *= 2;
            }
        }

        if (Config.logging.debugLogs) {
            this.tickTimes.push(tickTime);

            this.perfTicker += dt;
            if (this.perfTicker >= 15) {
                this.perfTicker = 0;
                const mspt =
                    this.tickTimes.reduce((a, b) => a + b) / this.tickTimes.length;

                this.logger.debug(
                    `Avg ms/tick: ${mspt.toFixed(2)} | Load: ${((mspt / (1000 / Config.gameTps)) * 100).toFixed(1)}%`,
                );
                this.tickTimes = [];
            }
        }
    }

    netSync() {
        if (!this.allowJoin) return;

        const start = performance.now();

        for (const [type, msg] of this.pendingStateMsgs) {
            this.msgsToSend.serializeMsg(type, msg);
        }
        this.pendingStateMsgs.clear();

        // serialize objects and send msgs
        this.objectRegister.serializeObjs();
        this.recorder?.recordTick();
        this.playerBarn.sendMsgs();
        this.mapUpdates.send(this);

        this.leaderboardDirty = false;

        //
        // reset stuff
        //
        this.playerBarn.flush();
        this.lootBarn.flush();
        this.planeBarn.flush();
        this.bulletBarn.flush();
        this.airdropBarn.flush();
        this.objectRegister.flush();
        this.explosionBarn.flush();
        this.gas.flush();
        this.mapIndicatorBarn.flush();

        this.msgsToSend.stream.index = 0;

        const syncTime = performance.now() - start;
        if (syncTime > 1000) {
            this.logger.error(`Tick took over 1 second! ${syncTime.toFixed(2)}ms`);
        } else if (syncTime > this.netSyncWarnThreshold) {
            this.logger.warn(
                `Tick took over ${this.netSyncWarnThreshold}ms! ${syncTime.toFixed(2)}ms`,
            );
            this.netSyncWarnings++;

            if (this.netSyncWarnings > 20) {
                this.logger.warn(
                    `Server is overloaded! Increasing netSyncWarnThreshold.`,
                );

                this.netSyncWarnings = 0;
                this.netSyncWarnThreshold *= 2;
            }
        }
    }

    get canJoin(): boolean {
        if (this.botDuel) return !this.over;
        if (isBattleRoyaleMapName(this.mapName) && this.battleRoyaleJoinClosed) {
            return false;
        }
        if (!isBattleRoyaleMapName(this.mapName) && this.gas.circleIdx >= 1) {
            return false;
        }
        if (this.gas.finalCloseStarted) {
            return false;
        }
        return !this.over;
        return (
            this.aliveCount < this.map.mapDef.gameMode.maxPlayers &&
            !this.over &&
            this.startedTime < 370
        );
    }

    get roundPoints(): RoundPointsManager | undefined {
        if (this.colorTilesManager.enabled) return this.colorTilesManager;
        if (this.deadlyTrailsManager.enabled) return this.deadlyTrailsManager;
        return undefined;
    }

    get roundResetsEnabled(): boolean {
        return (
            this.deathmatchRoundManager.enabled ||
            this.zoneDeathmatchManager.enabled ||
            !!this.roundPoints
        );
    }

    get roundFrozen(): boolean {
        return (
            (this.deathmatchRoundManager.enabled &&
                this.deathmatchRoundManager.roundOver) ||
            (this.zoneDeathmatchManager.enabled &&
                this.zoneDeathmatchManager.roundOver) ||
            !!this.roundPoints?.frozen
        );
    }

    deserializeMsg(buff: ArrayBuffer): {
        type: net.MsgType;
        msg: net.AbstractMsg | undefined;
        error?: string;
    } {
        const msgStream = new net.MsgStream(buff);
        const stream = msgStream.stream;

        const type = msgStream.deserializeMsgType();

        let msg:
            | net.JoinMsg
            | net.InputMsg
            | net.EmoteMsg
            | net.DropItemMsg
            | net.SpectateMsg
            | net.PerkModeRoleSelectMsg
            | net.AmongUsMeetingVoteMsg
            | net.AmongUsMeetingChatSendMsg
            | net.EditMsg
            | undefined = undefined;

        switch (type) {
            case net.MsgType.Join: {
                // read protocol version outside of JoinMsg
                // reason: if theres a protocol change in JoinMsg it will fail to deserialize the entire msg
                // and won't give the proper invalid-protocol error
                // so we read it before deserializing the msg to avoid it throwing and giving the wrong error

                const oldIdx = stream.index;
                const protocol = stream.readUint32();

                if (protocol !== GameConfig.protocolVersion) {
                    return {
                        type: net.MsgType.Join,
                        msg: undefined,
                        error: "index-invalid-protocol",
                    };
                }
                stream.index = oldIdx;

                msg = new net.JoinMsg();
                msg.deserialize(stream);
                break;
            }
            case net.MsgType.Input: {
                msg = new net.InputMsg();
                msg.deserialize(stream);
                break;
            }
            case net.MsgType.Emote:
                msg = new net.EmoteMsg();
                msg.deserialize(stream);
                break;
            case net.MsgType.DropItem:
                msg = new net.DropItemMsg();
                msg.deserialize(stream);
                break;
            case net.MsgType.Spectate:
                msg = new net.SpectateMsg();
                msg.deserialize(stream);
                break;
            case net.MsgType.PerkModeRoleSelect:
                msg = new net.PerkModeRoleSelectMsg();
                msg.deserialize(stream);
                break;
            case net.MsgType.AmongUsMeetingVote:
                msg = new net.AmongUsMeetingVoteMsg();
                msg.deserialize(stream);
                break;
            case net.MsgType.AmongUsMeetingChatSend:
                msg = new net.AmongUsMeetingChatSendMsg();
                msg.deserialize(stream);
                break;
            case net.MsgType.Edit:
                msg = new net.EditMsg();
                msg.deserialize(stream);
                break;
        }

        return {
            type,
            msg,
        };
    }

    handleMsg(buff: ArrayBuffer | Buffer, socketId: string, ip: string) {
        if (!(buff instanceof ArrayBuffer)) return;

        const player = this.playerBarn.socketIdToPlayer.get(socketId);

        let msg: net.AbstractMsg | undefined = undefined;
        let type = net.MsgType.None;
        let error: string | undefined;

        try {
            const deserialized = this.deserializeMsg(buff);
            msg = deserialized.msg;
            type = deserialized.type;
            error = deserialized.error;
        } catch (err) {
            this.logger.error(
                "Failed to deserialize msg: ",
                err,
                "msg buffer: ",
                // JSON.stringify doesn't work on buffers, so need to convert to an Uint8Array first
                // and then to a regular array... 😭
                // the slice is to make sure it doesn't overflow the error webhook
                JSON.stringify([...new Uint8Array(buff.slice(0, 255))]),
            );
            if (player) {
                player.disconnect("index-kicked-bad-msg");
            } else {
                this.closeSocket(socketId, "index-kicked-bad-msg");
            }
            return;
        }

        if (error) {
            this.logger.warn(
                `Closing socket ${socketId.substring(0, 8)} (player: ${player?.name ?? "none"}): msg error ${error}`,
            );
            if (player) {
                player.disconnect(error);
            } else {
                this.closeSocket(socketId, error);
            }
            return;
        }

        if (!msg) return;

        if (type === net.MsgType.Join && !player) {
            this.playerBarn.addPlayer(socketId, msg as net.JoinMsg, ip);
            return;
        }

        if (!player) {
            this.closeSocket(socketId);
            return;
        }

        if (player.disconnected) {
            return;
        }

        switch (type) {
            case net.MsgType.Input: {
                player.handleInput(msg as net.InputMsg);
                break;
            }
            case net.MsgType.Emote: {
                player.emoteFromMsg(msg as net.EmoteMsg);
                break;
            }
            case net.MsgType.DropItem: {
                if (isBattleRoyaleMapName(this.mapName)) {
                    player.dropItem(msg as net.DropItemMsg);
                } else {
                    player.customDropItem(msg as net.DropItemMsg);
                }
                break;
            }
            case net.MsgType.Spectate: {
                player.spectate(msg as net.SpectateMsg);
                break;
            }
            case net.MsgType.PerkModeRoleSelect: {
                player.roleSelect((msg as net.PerkModeRoleSelectMsg).role);
                break;
            }
            case net.MsgType.AmongUsMeetingVote: {
                this.playerBarn.voteInAmongUsMeeting(
                    player,
                    (msg as net.AmongUsMeetingVoteMsg).targetId,
                );
                break;
            }
            case net.MsgType.AmongUsMeetingChatSend: {
                this.playerBarn.chatInAmongUsMeeting(
                    player,
                    (msg as net.AmongUsMeetingChatSendMsg).message,
                );
                break;
            }
            case net.MsgType.Edit: {
                player.processEditMsg(msg as net.EditMsg);
                break;
            }
        }
    }

    handleSocketClose(socketId: string) {
        const player = this.playerBarn.socketIdToPlayer.get(socketId);
        if (!player) return;
        this.playerBarn.socketIdToPlayer.delete(socketId);
        this.logger.info(`"${player.name}" left`);
        player.questManager.flushProgress();
        player.disconnected = true;
        if (this.botDuel && !player.spectatorOnly) {
            this.stop();
            return;
        }
        player.group?.checkPlayers();
        player.spectating = undefined;
        player.dirNew = v2.create(1, 0);
        player.setPartDirty();
        if (this.map.amongUsMode) {
            if (!player.dead) {
                if (
                    player.health < GameConfig.player.reviveHealth &&
                    player.lastDamagedBy
                ) {
                    player.lastDamagedBy.health += GameConfig.player.reviveHealth;
                }
                player.kill({
                    damageType: GameConfig.DamageType.Bleeding,
                    dir: player.dir,
                    source: player.downedBy,
                });
            } else {
                this.playerBarn.refreshAmongUsMeetingAfterParticipantChange();
            }

            if (this.playerBarn.players.every((p) => p.disconnected)) {
                this.stop();
            }
            return;
        }

        const battleRoyaleMode = isBattleRoyaleMapName(this.mapName);
        const battleRoyaleBodyEligible =
            player.timeAlive >= 5 || player.pickedUpLoot || player.lostHealth;
        const removeBattleRoyalePlayer =
            battleRoyaleMode && (!battleRoyaleBodyEligible || player.dead);
        const keepBattleRoyaleBody =
            battleRoyaleMode && battleRoyaleBodyEligible && !player.dead;

        if (removeBattleRoyalePlayer) {
            player.game.playerBarn.removePlayer(player);
        } else if (!keepBattleRoyaleBody) {
            if (
                !player.dead &&
                player.health < 50 &&
                player.lastDamagedBy &&
                player.disconnectTime == -1
            ) {
                player.startDisconnectTimer();
            } else {
                player.kill({
                    damageType: GameConfig.DamageType.Bleeding,
                    dir: player.dir,
                    source: player.downedBy,
                });
                player.game.playerBarn.removePlayer(player);
            }
        } else if (player.group) {
            player.group.locked = true;
            player.group.autoFill = false;
        }

        if (this.arenaPrivate && this.playerBarn.players.length === 0) {
            this.stop();
        }
    }

    broadcastMsg(type: net.MsgType, msg: net.Msg) {
        if (
            type === net.MsgType.Leaderboard ||
            type === net.MsgType.ZoneDeathmatch ||
            type === net.MsgType.ColorTiles ||
            type === net.MsgType.DeadlyTrails
        ) {
            this.pendingStateMsgs.set(type, msg);
            return;
        }
        this.msgsToSend.serializeMsg(type, msg);
    }

    sendQuestProgress(
        userId: string,
        progress: Array<{ id: string; delta: number; reset?: boolean }>,
    ) {
        if (this.arenaPrivate) {
            return;
        }

        try {
            apiPrivateRouter.quest_progress.$post({
                json: {
                    userId,
                    progress,
                },
            });
        } catch (err) {
            this.logger.error(`Failed to save quest progress:`, err);
        }
    }

    checkGameOver() {
        if (this.over) return;
        const didGameEnd: boolean = this.modeManager.handleGameEnd();

        if (didGameEnd) {
            this.over = true;

            // send win emoji after 1 second
            this.playerBarn.sendWinEmoteTicker = 1;
            // stop game after 1.8s
            this.stopTicker = 1.8;

            this.updateData();
        }
    }

    addJoinTokens(tokens: FindGamePrivateBody["playerData"], autoFill: boolean) {
        this.emptyTicker = 0;
        const now = Date.now();
        for (const [token, data] of this.joinTokens) {
            if (data.expiresAt < now) {
                this.joinTokens.delete(token);
            }
        }

        // Use one shared fallback hash for tokens that don't provide a roomId.
        // This keeps legacy behavior (party joins together) while allowing
        // arena tokens to split by per-player roomId suffixes (e.g. ROOM-A/ROOM-B).
        const fallbackGroupHash = Math.random().toString(16).slice(2);

        for (const token of tokens) {
            const groupData = {
                playerCount: tokens.length,
                groupHashToJoin: token.roomId ?? fallbackGroupHash,
                autoFill,
            };

            this.joinTokens.set(token.token, {
                expiresAt: now + 30000,
                userId: token.userId,
                clanName: token.clanName,
                clanTagColor: token.clanTagColor,
                canUseDeveloper: token.canUseDeveloper ?? false,
                groupData,
                findGameIp: token.ip,
                spectator: token.spectator,
                loadout: token.loadout,
                arenaTeam: token.arenaTeam,
                quests: token.quests,
            });
        }
    }

    kickPlayerByIP(encodedIp: string) {
        for (const player of this.playerBarn.livingPlayers) {
            if (player.encodedIp == encodedIp) {
                this.closeSocket(player.socketId, "banned");
            }
        }
    }

    kickPlayersByRawIp(ip: string) {
        for (const player of this.playerBarn.livingPlayers) {
            if (player.ip === ip) {
                this.closeSocket(player.socketId, "banned");
            }
        }
    }

    async autoBanIpForJoinSpam(ip: string) {
        if (this.autoBanningIps.has(ip)) return;

        this.autoBanningIps.add(ip);
        this.logger.warn(
            `Auto-banning IP ${ip} for suspicious join spam in game ${this.id}`,
        );
        this.kickPlayersByRawIp(ip);

        if (!Config.database.enabled) {
            return;
        }

        try {
            await apiPrivateRouter.moderation.ban_ip.$post({
                json: {
                    ips: [ip],
                    is_encoded: false,
                    permanent: false,
                    ban_associated_account: false,
                    ip_ban_duration: 30,
                    ban_reason: "Suspicious join spam / botting",
                    executor_id: "auto_join_spam",
                },
            });
        } catch (err) {
            this.logger.error(`Failed to auto-ban IP ${ip}`, err);
        }
    }

    updateData() {
        this.sendData?.({
            type: ProcessMsgType.UpdateData,
            id: this.id,
            teamMode: this.teamMode,
            mapName: this.mapName,
            arenaPrivate: this.arenaPrivate,
            miniGame: this.miniGame,
            amongUsImpostorCount: this.amongUsImpostorCount,
            disableAirstrikes: this.disableAirstrikes,
            movingZone: this.movingZone,
            zoneMode: this.zoneMode,
            disablePerks: this.disablePerks,
            disableLooting: this.disableLooting,
            noLoot: this.noLoot,
            knockdowns: this.knockdowns,
            showEnemiesOnMap: this.showEnemiesOnMap,
            deathmatchFirstTo: this.deathmatchRoundManager.firstTo,
            startingGuns: this.startingGuns,
            mapSettings: this.mapSettings,
            canJoin: this.canJoin,
            aliveCount: this.aliveCount,
            startedTime: this.startedTime,
            stopped: this.stopped,
        });
    }

    stop() {
        if (this.stopped) return;
        this.stopped = true;
        this.allowJoin = false;
        for (const player of this.playerBarn.players) {
            if (!player.disconnected) {
                player.disconnect();
            }
        }
        this.recorder?.stop();
        this.logger.info("Game Ended");
        this.joinTokens.clear();
        this.joinSpamRateLimit.dispose();
        this.updateData();
        void this._saveArenaReplay();
        this._saveGameToDatabase();
    }

    private async _saveArenaReplay() {
        if (!this.arenaPrivate || !this.recorder || !this.arenaLobbyCode) return;

        const byUserId = new Map<string, SaveArenaReplayBody["participants"][number]>();
        const allParticipants = new Map<string, boolean>();
        for (const player of this.playerBarn.matchPlayers) {
            const participantKey = player.userId || player.socketId;
            const wasSpectator = allParticipants.get(participantKey);
            if (wasSpectator === undefined || (wasSpectator && !player.spectatorOnly)) {
                allParticipants.set(participantKey, player.spectatorOnly);
            }
            if (!player.userId) continue;
            const participant = {
                userId: player.userId,
                playerName: player.name,
                spectator: player.spectatorOnly,
            };
            const previous = byUserId.get(player.userId);
            if (!previous || (previous.spectator && !participant.spectator)) {
                byUserId.set(player.userId, participant);
            }
        }
        if (!byUserId.size) return;

        const replay = this.recorder.getBuffer();
        if (!replay.byteLength) return;
        try {
            const response = await apiPrivateRouter.save_arena_replay.$post({
                json: {
                    gameId: this.id,
                    lobbyCode: this.arenaLobbyCode,
                    region: Config.gameServer.thisRegion,
                    mapName: this.mapName,
                    miniGame: this.miniGame,
                    teamMode: this.teamMode,
                    durationMs: Math.round(this.startedTime * 1000),
                    playerCount: [...allParticipants.values()].filter(
                        (spectator) => !spectator,
                    ).length,
                    spectatorCount: [...allParticipants.values()].filter(Boolean).length,
                    participants: [...byUserId.values()],
                    replay: {
                        version: GameConfig.replayVersion,
                        protocolVersion: GameConfig.replayProtocolVersion,
                        data: Buffer.from(replay).toString("base64"),
                    },
                },
            });
            if (!response.ok) {
                this.logger.error(`Failed to save arena replay: HTTP ${response.status}`);
            }
        } catch (error) {
            this.logger.error("Failed to save arena replay:", error);
        }
    }

    private async _saveGameToDatabase() {
        if (this.arenaPrivate) {
            return;
        }

        const rankedPlayers = this.modeManager.getPlayersSortedByRank();
        const rankByParticipant = new Map(
            rankedPlayers.map(({ player, rank }) => [
                player.getMatchParticipantKey(),
                rank,
            ]),
        );
        const players = this.playerBarn.matchPlayers.filter(
            (player) => !player.spectatorOnly,
        );
        const participantKeyByMatchDataId = new Map(
            players.map((player) => [
                player.matchDataId,
                player.getMatchParticipantKey(),
            ]),
        );
        /**
         * teamTotal is for total teams that started the match, i hope?
         *
         * it also seems to be unused by the client so we could also remove it?
         */
        const matchEndedAt = Date.now();
        const rawValues: SaveGameBody["matchData"] = players.map((player) => {
            return {
                // *NOTE: userId is optional; we save the game stats for non logged users too
                userId: player.userId,
                matchStartedAt: this.start,
                matchEndedAt,
                region: Config.gameServer.thisRegion,
                username: player.name,
                playerId: player.matchDataId,
                outfit: player.loadout.outfit,
                melee: player.loadout.melee,
                gameMode: isBattleRoyaleMapName(this.mapName)
                    ? GameModeStatus.BattleRoyale
                    : GameModeStatus.Deathmatch,
                teamMode: this.teamMode,
                teamCount: 1,
                teamTotal: 1,
                teamId: player.teamId,
                timeAlive: Math.round(player.timeAlive),
                died: player.dead,
                kills: player.kills,
                verdigrisPublic: !this.arenaPrivate && !this.botDuel,
                verdigrisCrates: player.questManager.verdigrisCrates,
                weaponKills: player.weaponKills,
                weaponDeaths: player.weaponDeaths,
                weaponDamageDealt: player.weaponDamageDealt,
                weaponDamageTaken: player.weaponDamageTaken,
                teamKills: 0,
                damageDealt: Math.round(player.damageDealt),
                damageTaken: Math.round(player.damageTaken),
                killerId: player.killedBy?.matchDataId || 0,
                gameId: this.id,
                mapId: this.map.mapId,
                mapSeed: this.map.seed,
                killedIds: player.killedIds,
                rank:
                    rankByParticipant.get(player.getMatchParticipantKey()) ??
                    rankedPlayers.length + 1,
                ip: player.ip,
                findGameIp: player.findGameIp,
            };
        });

        const matchDataByParticipant = new Map<
            string,
            SaveGameBody["matchData"][number]
        >();
        for (const data of rawValues) {
            const key = participantKeyByMatchDataId.get(data.playerId)!;
            const existing = matchDataByParticipant.get(key);
            if (!existing) {
                matchDataByParticipant.set(key, {
                    ...data,
                    killedIds: [...data.killedIds],
                    weaponKills: { ...data.weaponKills },
                    weaponDeaths: { ...data.weaponDeaths },
                    weaponDamageDealt: { ...data.weaponDamageDealt },
                    weaponDamageTaken: { ...data.weaponDamageTaken },
                });
                continue;
            }

            const latest = data.playerId > existing.playerId ? data : existing;
            const kills = isBattleRoyaleMapName(this.mapName)
                ? existing.kills + data.kills
                : Math.max(existing.kills, data.kills);
            const timeAlive = existing.timeAlive + data.timeAlive;
            const damageDealt = existing.damageDealt + data.damageDealt;
            const damageTaken = existing.damageTaken + data.damageTaken;
            const killedIds = Array.from(
                new Set([...existing.killedIds, ...data.killedIds]),
            );
            const weaponKills = mergeWeaponStats(existing.weaponKills, data.weaponKills);
            const weaponDeaths = mergeWeaponStats(
                existing.weaponDeaths,
                data.weaponDeaths,
            );
            const weaponDamageDealt = mergeWeaponStats(
                existing.weaponDamageDealt,
                data.weaponDamageDealt,
            );
            const weaponDamageTaken = mergeWeaponStats(
                existing.weaponDamageTaken,
                data.weaponDamageTaken,
            );

            existing.username = latest.username;
            existing.playerId = latest.playerId;
            existing.outfit = latest.outfit;
            existing.teamId = latest.teamId;
            existing.rank = latest.rank;
            existing.died = latest.died;
            existing.killerId = latest.killerId;
            existing.ip = latest.ip;
            existing.findGameIp = latest.findGameIp;
            existing.teamMode = latest.teamMode;
            existing.gameMode = latest.gameMode;
            existing.mapId = latest.mapId;
            existing.mapSeed = latest.mapSeed;
            existing.region = latest.region;
            existing.gameId = latest.gameId;
            existing.userId = latest.userId;
            existing.kills = kills;
            existing.timeAlive = timeAlive;
            existing.damageDealt = damageDealt;
            existing.damageTaken = damageTaken;
            existing.killedIds = killedIds;
            existing.verdigrisCrates = (existing.verdigrisCrates ?? 0) + (data.verdigrisCrates ?? 0);
            existing.weaponKills = weaponKills;
            existing.weaponDeaths = weaponDeaths;
            existing.weaponDamageDealt = weaponDamageDealt;
            existing.weaponDamageTaken = weaponDamageTaken;
        }

        const values = Array.from(matchDataByParticipant.values());
        const teamTotal = new Set(values.map((data) => data.teamId)).size;
        const teamKills = values.reduce(
            (acc, data) => {
                acc[data.teamId] = (acc[data.teamId] ?? 0) + data.kills;
                return acc;
            },
            {} as Record<string, number>,
        );
        const teamCounts = values.reduce(
            (acc, data) => {
                acc[data.teamId] = (acc[data.teamId] ?? 0) + 1;
                return acc;
            },
            {} as Record<string, number>,
        );
        for (const data of values) {
            data.teamTotal = teamTotal;
            data.teamKills = teamKills[data.teamId] ?? 0;
            data.teamCount = Math.min(teamCounts[data.teamId] ?? 1, this.teamMode);
        }

        // only save the game if it has more than 2 players lol
        if (values.length < 2) return;

        // FIXME: maybe move this to the parent game server process?
        // to avoid blocking the game from being GC'd until this request is done
        // and opening a database in each process if it fails
        // etc
        let res: Response | undefined = undefined;
        try {
            res = await apiPrivateRouter.save_game.$post({
                json: {
                    matchData: values,
                },
            });
        } catch (err) {
            this.logger.error(`Failed to fetch API save game:`, err);
        }

        if (!res || !res.ok) {
            const region = Config.gameServer.thisRegion.toUpperCase();
            this.logger.error(
                `[${region}] Failed to save game data, saving locally instead`,
            );

            const dir = path.resolve("lost_game_data");
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir);
            }
            fs.writeFileSync(
                path.join(dir, `${this.id}.json`),
                JSON.stringify(values),
                "utf8",
            );
        }
    }

    /**
     * Steps the game X seconds in the future
     * This is done in smaller steps of 0.1 seconds
     * To make sure everything updates properly
     *
     * Used for unit tests, don't call this on actual game code :p
     */
    step(seconds: number) {
        for (let i = 0, steps = seconds * 10; i < steps; i++) {
            this.update(0.1);
        }
    }
}
