import { GameConfig, GasMode } from "../../../../shared/gameConfig";
import { math } from "../../../../shared/utils/math";
import { util } from "../../../../shared/utils/util";
import { type Vec2, v2 } from "../../../../shared/utils/v2";
import { BattleRoyaleGasStages, isBattleRoyaleMapName } from "../../battleroyale/helpers";
import type { Game } from "../game";
import {
    getHideAndSeekSettings,
    getInfectedSettings,
    isInfectedZombie,
    isZoneDeathmatchMiniGame,
} from "../privateLobbyMiniGames";
import { choosePrivateZoneCenter } from "../privateLobbyZone";

interface StageData {
    mode: GasMode;
    duration: number;
    rad: number;
    damage: number;
    moveCenter?: boolean;
    timerDuration?: number;
    timerOffset?: number;
    stopRespawns?: boolean;
}

const GasStages: StageData[] = [
    {
        mode: GasMode.Inactive,
        duration: 0,
        rad: 0.7425,
        damage: 0,
    },
    {
        mode: GasMode.Waiting,
        duration: 360,
        rad: 0.7425,
        damage: 20,
    },
    {
        mode: GasMode.Moving,
        duration: 53,
        rad: 0.086625,
        damage: 55,
    },
    {
        mode: GasMode.Waiting,
        duration: 20,
        rad: 0.086625,
        damage: 55,
    },
    {
        mode: GasMode.Moving,
        duration: 7,
        rad: 0,
        damage: 55,
    },
];

const RapidGasStages: StageData[] = [
    {
        mode: GasMode.Inactive,
        duration: 0,
        rad: 0.7425,
        damage: 0,
    },
    {
        // 0:00 -> 1:15
        mode: GasMode.Waiting,
        duration: 75,
        rad: 0.7425,
        damage: 20,
    },
    {
        // 1:15 -> 2:30
        mode: GasMode.Moving,
        duration: 75,
        rad: 0.5,
        damage: 55,
    },
    {
        // 2:30 -> 3:50
        mode: GasMode.Moving,
        duration: 80,
        rad: 0.25,
        damage: 55,
    },
    {
        // 3:50 -> 5:00
        mode: GasMode.Moving,
        duration: 70,
        rad: 0,
        damage: 55,
        moveCenter: true,
        timerDuration: 0,
    },
];
const BlitzGasStages: StageData[] = [
    {
        mode: GasMode.Inactive,
        duration: 0,
        rad: 0.7425,
        damage: 0,
    },
    {
        // 0:00 -> 0:45
        mode: GasMode.Waiting,
        duration: 45,
        rad: 0.7425,
        damage: 20,
    },
    {
        // 0:45 -> 1:30
        mode: GasMode.Moving,
        duration: 45,
        rad: 0.5,
        damage: 55,
    },
    {
        // 1:30 -> 2:20
        mode: GasMode.Moving,
        duration: 50,
        rad: 0.25,
        damage: 55,
    },
    {
        // 2:20 -> 3:00
        mode: GasMode.Moving,
        duration: 40,
        rad: 0,
        damage: 55,
        moveCenter: true,
        timerDuration: 0,
    },
];
const MovingZoneGasStages: StageData[] = [
    {
        mode: GasMode.Inactive,
        duration: 0,
        rad: 0.7425,
        damage: 0,
    },
    {
        mode: GasMode.Waiting,
        duration: 120,
        rad: 0.7425,
        damage: 20,
    },
    {
        mode: GasMode.Moving,
        duration: 30,
        rad: 0.55,
        damage: 20,
    },
    {
        mode: GasMode.Waiting,
        duration: 60,
        rad: 0.55,
        damage: 20,
    },
    {
        mode: GasMode.Moving,
        duration: 30,
        rad: 0.35,
        damage: 30,
        moveCenter: true,
    },
    {
        mode: GasMode.Waiting,
        duration: 60,
        rad: 0.35,
        damage: 30,
    },
    {
        mode: GasMode.Moving,
        duration: 30,
        rad: 0.22,
        damage: 55,
        moveCenter: true,
    },
    {
        mode: GasMode.Waiting,
        duration: 30,
        rad: 0.22,
        damage: 55,
    },
    {
        mode: GasMode.Moving,
        duration: 60,
        rad: 0,
        damage: 55,
        moveCenter: true,
        timerDuration: 0,
    },
];

const ZoneDeathmatchGasStages: StageData[] = [
    {
        mode: GasMode.Inactive,
        duration: 0,
        rad: 0.7425,
        damage: 0,
    },
    {
        mode: GasMode.Waiting,
        duration: 360,
        rad: 0.7425,
        damage: 20,
    },
    {
        mode: GasMode.Moving,
        duration: 27,
        rad: 0.4146,
        damage: 55,
    },
    {
        mode: GasMode.Waiting,
        duration: 10,
        rad: 0.4146,
        damage: 55,
    },
    {
        mode: GasMode.Moving,
        duration: 26,
        rad: 0.086625,
        damage: 55,
        stopRespawns: true,
    },
    {
        mode: GasMode.Waiting,
        duration: 20,
        rad: 0.086625,
        damage: 55,
    },
    {
        mode: GasMode.Moving,
        duration: 7,
        rad: 0,
        damage: 55,
    },
];

const ZoneDeathmatchRapidGasStages: StageData[] = [
    {
        mode: GasMode.Inactive,
        duration: 0,
        rad: 0.7425,
        damage: 0,
    },
    {
        mode: GasMode.Waiting,
        duration: 75,
        rad: 0.7425,
        damage: 20,
    },
    {
        mode: GasMode.Moving,
        duration: 37,
        rad: 0.62,
        damage: 55,
    },
    {
        mode: GasMode.Waiting,
        duration: 10,
        rad: 0.62,
        damage: 55,
    },
    {
        mode: GasMode.Moving,
        duration: 38,
        rad: 0.5,
        damage: 55,
        stopRespawns: true,
    },
    {
        mode: GasMode.Moving,
        duration: 80,
        rad: 0.25,
        damage: 55,
    },
    {
        mode: GasMode.Moving,
        duration: 70,
        rad: 0,
        damage: 55,
        moveCenter: true,
        timerDuration: 0,
    },
];

const ZoneDeathmatchBlitzGasStages: StageData[] = [
    {
        mode: GasMode.Inactive,
        duration: 0,
        rad: 0.7425,
        damage: 0,
    },
    {
        mode: GasMode.Waiting,
        duration: 45,
        rad: 0.7425,
        damage: 20,
    },
    {
        mode: GasMode.Moving,
        duration: 22,
        rad: 0.62,
        damage: 55,
    },
    {
        mode: GasMode.Waiting,
        duration: 10,
        rad: 0.62,
        damage: 55,
    },
    {
        mode: GasMode.Moving,
        duration: 23,
        rad: 0.5,
        damage: 55,
        stopRespawns: true,
    },
    {
        mode: GasMode.Moving,
        duration: 50,
        rad: 0.25,
        damage: 55,
    },
    {
        mode: GasMode.Moving,
        duration: 40,
        rad: 0,
        damage: 55,
        moveCenter: true,
        timerDuration: 0,
    },
];

const ZoneDeathmatchMovingGasStages: StageData[] = [
    {
        mode: GasMode.Inactive,
        duration: 0,
        rad: 0.7425,
        damage: 0,
    },
    {
        mode: GasMode.Waiting,
        duration: 120,
        rad: 0.7425,
        damage: 20,
    },
    {
        mode: GasMode.Moving,
        duration: 15,
        rad: 0.645,
        damage: 20,
    },
    {
        mode: GasMode.Waiting,
        duration: 10,
        rad: 0.645,
        damage: 20,
    },
    {
        mode: GasMode.Moving,
        duration: 15,
        rad: 0.55,
        damage: 20,
        stopRespawns: true,
    },
    {
        mode: GasMode.Waiting,
        duration: 60,
        rad: 0.55,
        damage: 20,
    },
    {
        mode: GasMode.Moving,
        duration: 30,
        rad: 0.35,
        damage: 30,
        moveCenter: true,
    },
    {
        mode: GasMode.Waiting,
        duration: 60,
        rad: 0.35,
        damage: 30,
    },
    {
        mode: GasMode.Moving,
        duration: 30,
        rad: 0.22,
        damage: 55,
        moveCenter: true,
    },
    {
        mode: GasMode.Waiting,
        duration: 30,
        rad: 0.22,
        damage: 55,
    },
    {
        mode: GasMode.Moving,
        duration: 60,
        rad: 0,
        damage: 55,
        moveCenter: true,
        timerDuration: 0,
    },
];

export class Gas {
    private battleRoyaleJoinClosed = false;
    private previousPrivateMode = GasMode.Inactive;
    /**
     * Current gas mode
     * Inactive: The gas is not active, used when only a single player is on the lobby
     * Waiting: The Gas has started and is waiting to advance to the next stage
     * Moving: The gas is moving between one stage and another
     */
    mode = GasMode.Inactive;

    /**
     * Current gas stage used to track the gas damage from `GameConfig.gas.damage`
     * Is incremented when gas mode changes
     */
    stage = 0;

    /**
     * Like stage but is incremented after gas goes through Waiting and Moving mode's
     */
    circleIdx = -1;

    /**
     * Current gas stage damage
     */
    damage: number;

    /**
     * Current gas duration
     * returns 0 if gas if inactive
     */
    duration: number;

    /** Duration and offset used by the HUD's continuous countdown. */
    timerDuration: number;
    timerOffset: number;

    /**
     * Old gas radius
     * When gas mode is waiting this will be the same as `currentRad`
     * When gas mode is moving this will be the radius from the previous state
     * And will be used for lerping `currentRad`
     */
    radOld: number;
    /**
     * New gas radius
     * When gas mode is waiting this will be the radius for the new stage
     * When gas mode is moving this will be the radius at the end of the stage
     */
    radNew: number;
    /**
     * Current gas radius
     * When gas mode is waiting this and `radOld` will be the same
     * When gas mode is moving this will be a lerp between `radOld` and `radNew` using `gasT` as the interpolation factor
     */
    currentRad: number;

    /**
     * Old gas position
     * When gas mode is waiting this will be the same as `currentPos`
     * When gas mode is moving this will be the position from the previous state
     * And will be used for lerping `currentPos`
     */
    posOld: Vec2;
    /**
     * New gas position
     * When gas mode is waiting this will be the position for the new stage
     * When gas mode is moving this will be the position at the end of the stage
     */
    posNew: Vec2;
    /**
     * Current gas position
     * When gas mode is waiting this and `posOld` will be the same
     * When gas mode is moving this will be a lerp between `posOld` and `posNew` using `gasT` as the interpolation factor
     */
    currentPos: Vec2;

    /**
     * Gas Timer
     * in a range between 0 and 1
     */
    gasT = 0;

    /**
     * Current duration ticker
     */
    private _gasTicker = 0;

    /**
     * If the gas full state needs to be sent to clients
     */
    dirty = true;
    /**
     * If the gas time needs to be sent to clients
     */
    timeDirty = true;

    private _damageTicker = 0;
    private _running = false;

    doDamage = false;
    disabled = false;

    mapSize: number;

    constructor(readonly game: Game) {
        const map = game.map;
        this.disabled = !!map.mapDef.gameMode.disableGas;
        this.mapSize = (map.width + map.height) / 2;
        this.posOld = v2.create(map.width / 2, map.height / 2);
        this.posNew = v2.copy(this.posOld);
        this.currentPos = v2.copy(this.posOld);

        const stage = this._getStageData();
        this.radOld = 0.85 * this.mapSize;
        this.radNew = this.currentRad = stage.rad * this.mapSize;
        this.duration = stage.duration;
        this.timerDuration = stage.timerDuration ?? stage.duration;
        this.timerOffset = stage.timerOffset ?? 0;
        this.damage = stage.damage;

        if (this.disabled) {
            this.mode = GasMode.Inactive;
            this.stage = 0;
            this.circleIdx = -1;
            this.radOld = this.radNew = this.currentRad = this.mapSize * 2;
            this.duration = 0;
            this.timerDuration = 0;
            this.timerOffset = 0;
            this.damage = 0;
            this.gasT = 0;
        }
    }

    update(dt: number) {
        if (this.disabled) {
            this.doDamage = false;
            this.dirty = false;
            this.timeDirty = false;
            return;
        }

        this._gasTicker += dt;

        if (this._running) {
            this.gasT = math.clamp(this._gasTicker / this.duration, 0, 1);
            this.timeDirty = true;

            if (this.mode === GasMode.Moving) {
                this.currentPos = v2.lerp(this.gasT, this.posOld, this.posNew);
                this.currentRad = math.lerp(this.gasT, this.radOld, this.radNew);
            }

            if (this.gasT >= 1) {
                this.advanceGasStage();
            }
        }

        this.doDamage = false;
        this._damageTicker += dt;

        if (this._damageTicker >= GameConfig.gas.damageTickRate) {
            this._damageTicker = 0;
            this.doDamage = true;
        }
    }

    advanceGasStage() {
        if (this.disabled) {
            this.mode = GasMode.Inactive;
            this._running = false;
            this.doDamage = false;
            this.dirty = true;
            this.timeDirty = true;
            return;
        }

        this.stage++;
        this._running = true;

        const stage = this._getStageData();

        if (!stage) {
            this._running = false;
            return;
        }

        this.mode = stage.mode;
        if (
            isBattleRoyaleMapName(this.game.mapName) &&
            this.mode === GasMode.Moving &&
            !this.battleRoyaleJoinClosed
        ) {
            this.battleRoyaleJoinClosed = true;
            this.game.battleRoyaleJoinClosed = true;
        }
        this.radOld = this.currentRad;
        this.radNew = stage.rad * this.mapSize;
        this.duration = stage.duration;
        this.timerDuration = stage.timerDuration ?? stage.duration;
        this.timerOffset = stage.timerOffset ?? 0;
        this.damage = stage.damage;

        const circleIdxOld = this.circleIdx;

        if (this.game.arenaPrivate) {
            // Waiting announces the *next* circle, without moving the current one.
            // Reuse that destination when shrinking starts. Back-to-back moving
            // phases pick a new destination from their actual current center.
            const wasWaiting = this.previousPrivateMode === GasMode.Waiting;
            const announcedCenter = this.posNew;
            this.posOld = v2.copy(this.currentPos);
            const next = this._getStages()[this.stage + 1];
            if (this.mode === GasMode.Waiting && next?.mode === GasMode.Moving) {
                this.radNew = next.rad * this.mapSize;
                this.posNew = choosePrivateZoneCenter(
                    this.posOld,
                    this.radOld,
                    this.radNew,
                    this.game.map.width,
                    this.game.map.height,
                );
            } else if (this.mode === GasMode.Moving) {
                this.posNew = wasWaiting
                    ? v2.copy(announcedCenter)
                    : choosePrivateZoneCenter(
                          this.posOld,
                          this.radOld,
                          this.radNew,
                          this.game.map.width,
                          this.game.map.height,
                      );
            } else {
                this.posNew = v2.copy(this.posOld);
            }
            this.previousPrivateMode = this.mode;
            if (this.mode === GasMode.Waiting) this.circleIdx++;
        } else if (this.mode === GasMode.Waiting) {
            this.posOld = v2.copy(this.posNew);

            this.posNew = v2.add(
                this.posNew,
                util.randomPointInCircle(this.radOld - this.radNew),
            );

            const rad = this.radNew * 0.75; // ensure at least 75% of the safe zone will be inside map bounds
            this.posNew = math.v2Clamp(
                this.posNew,
                v2.create(rad, rad),
                v2.create(this.game.map.width - rad, this.game.map.height - rad),
            );

            this.currentPos = this.posOld;
            this.currentRad = this.radOld;
            this.circleIdx++;
        }

        if (this.circleIdx !== circleIdxOld) {
            if (this.game.map.mapDef.gameConfig.roles) {
                this.game.playerBarn.scheduleRoleAssignments();
            }

            if (this.game.map.mapDef.gameConfig.unlocks) {
                this.game.map.scheduleUnlocks();
            }

            for (const plane of this.game.map.mapDef.gameConfig.planes.timings) {
                if (plane.circleIdx === this.circleIdx) {
                    this.game.planeBarn.schedulePlane(plane.wait, plane.options);
                }
            }
        }

        const infectedSettings = getInfectedSettings(this.game.miniGame);
        const hideAndSeekSettings = getHideAndSeekSettings(this.game.miniGame);
        if (
            infectedSettings &&
            this.mode === GasMode.Moving &&
            stage.rad <= 0 &&
            !this.game.infectedHumansWon
        ) {
            this.game.infectedHumansWon = true;
            for (const player of [...this.game.playerBarn.players]) {
                if (
                    !player.dead &&
                    isInfectedZombie(this.game.miniGame, player.arenaTeam)
                ) {
                    player.kill({
                        amount: player.health,
                        damageType: GameConfig.DamageType.Gas,
                        dir: player.dir,
                    });
                }
            }
            this.game.checkGameOver();
        }
        if (
            hideAndSeekSettings &&
            this.mode === GasMode.Moving &&
            stage.rad <= 0 &&
            !this.game.hideAndSeekHidersWon
        ) {
            this.game.hideAndSeekHidersWon = true;
            this.game.checkGameOver();
        }

        this._gasTicker = 0;
        this.gasT = 0;
        this.dirty = true;
        this.timeDirty = true;

        this.game.updateData();
    }

    private _getStageData() {
        return this._getStages()[this.stage];
    }

    private _usesMovingZoneStages() {
        return (
            this.game.arenaPrivate &&
            this.game.movingZone &&
            !isBattleRoyaleMapName(this.game.mapName)
        );
    }

    private _isZoneDeathmatch() {
        return (
            this.game.arenaPrivate &&
            isZoneDeathmatchMiniGame(this.game.miniGame) &&
            !isBattleRoyaleMapName(this.game.mapName)
        );
    }

    get respawnsStopped() {
        const stopStage = this._getStages().findIndex((stage) => stage.stopRespawns);
        if (stopStage < 0) return this.finalCloseStarted;
        return this.stage >= stopStage;
    }

    private _getZoneDeathmatchStages(): readonly StageData[] {
        if (this.game.zoneMode === "rapid") return ZoneDeathmatchRapidGasStages;
        if (this.game.zoneMode === "blitz") return ZoneDeathmatchBlitzGasStages;
        return this.game.movingZone
            ? ZoneDeathmatchMovingGasStages
            : ZoneDeathmatchGasStages;
    }

    private _getStages(): readonly StageData[] {
        if (isBattleRoyaleMapName(this.game.mapName)) return BattleRoyaleGasStages;
        if (this._isZoneDeathmatch()) return this._getZoneDeathmatchStages();

        if (this.game.arenaPrivate && this.game.zoneMode === "rapid") {
            return RapidGasStages;
        }
        if (this.game.arenaPrivate && this.game.zoneMode === "blitz") {
            return BlitzGasStages;
        }

        return this._usesMovingZoneStages() ? MovingZoneGasStages : GasStages;
    }

    get finalCloseStarted() {
        const stages = this._getStages();
        return (
            !isBattleRoyaleMapName(this.game.mapName) &&
            this.stage >= stages.length - 1 &&
            this.mode === GasMode.Moving
        );
    }

    /** Prop Hunt's survival deadline is the START of the final zero-radius phase. */
    getTimeUntilFinalClose() {
        if (this.disabled) return Infinity;
        const stages = this._getStages();
        const finalIndex = stages.findIndex(
            (stage) => stage.mode === GasMode.Moving && stage.rad <= 0,
        );
        if (finalIndex < 0) return Infinity;
        if (this.stage >= finalIndex) return 0;
        return Math.max(
            0,
            stages
                .slice(this.stage, finalIndex)
                .reduce((seconds, stage) => seconds + stage.duration, 0) -
                this._gasTicker,
        );
    }

    getTimeUntilNextStage() {
        return Math.max(0, this.duration - this._gasTicker);
    }

    isInGas(pos: Vec2) {
        if (this.disabled) return false;
        return v2.distance(pos, this.currentPos) >= this.currentRad;
    }

    isOutSideSafeZone(pos: Vec2) {
        if (this.disabled) return false;
        return v2.distance(pos, this.posNew) >= this.radNew;
    }

    flush() {
        this.dirty = false;
        this.timeDirty = false;
    }
}
