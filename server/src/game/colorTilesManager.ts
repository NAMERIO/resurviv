import {
    ChargedPunchConfig,
    ColorTilesArenaHalfSize,
    ColorTilesColors,
    ColorTilesConfig,
    ColorTilesPhase,
    getColorTileDistance,
    getColorTileIndex,
    getColorTilesCallTime,
    getColorTilesSafeTileCount,
} from "../../../shared/deathmatch/colorTiles";
import { GameConfig } from "../../../shared/gameConfig";
import { ColorTilesMsg, MsgType } from "../../../shared/net/net";
import { math } from "../../../shared/utils/math";
import { util } from "../../../shared/utils/util";
import { type Vec2, v2 } from "../../../shared/utils/v2";
import type { Game } from "./game";
import type { Player } from "./objects/player";
import { RoundPointsManager } from "./roundPointsManager";

export class ColorTilesManager extends RoundPointsManager {
    callNumber = 0;
    phase = ColorTilesPhase.Ready;
    phaseTime = ColorTilesConfig.readyTime;
    timeLeft = ColorTilesConfig.readyTime;
    tiles: number[] = [];
    targetColor = 0;

    constructor(game: Game) {
        super(game, "color_tiles", ColorTilesConfig);
        if (this.enabled) this.rollTiles();
    }

    getRandomSpawn(): Vec2 {
        const extent = ColorTilesArenaHalfSize - ColorTilesConfig.spawnMargin;
        return v2.add(
            this.game.map.center,
            v2.create(util.random(-extent, extent), util.random(-extent, extent)),
        );
    }

    private rollTiles(): void {
        const tileCount = ColorTilesConfig.gridSize ** 2;
        const previousTarget = this.callNumber > 1 ? this.targetColor : -1;
        const colors = ColorTilesColors.map((_, idx) => idx);
        this.targetColor = util.randomItem(
            colors.filter((idx) => idx !== previousTarget),
        )!;

        const safeTiles = getColorTilesSafeTileCount(this.callNumber);
        const otherColors = colors.filter((idx) => idx !== this.targetColor);
        this.tiles = Array.from({ length: tileCount }, (_, idx) =>
            idx < safeTiles
                ? this.targetColor
                : otherColors[(idx - safeTiles) % otherColors.length],
        );
        for (let i = this.tiles.length - 1; i > 0; i--) {
            const j = util.randomInt(0, i);
            [this.tiles[i], this.tiles[j]] = [this.tiles[j], this.tiles[i]];
        }
    }

    isOnTarget(pos: Vec2): boolean {
        const tolerance = ColorTilesConfig.standTolerance;
        for (const x of [-tolerance, 0, tolerance]) {
            for (const y of [-tolerance, 0, tolerance]) {
                const idx = getColorTileIndex(
                    v2.add(pos, v2.create(x, y)),
                    this.game.map.center,
                );
                if (idx >= 0 && this.tiles[idx] === this.targetColor) return true;
            }
        }
        return false;
    }

    private getTargetDistance(pos: Vec2): number {
        return Math.min(
            ...this.tiles.map((color, idx) =>
                color === this.targetColor
                    ? getColorTileDistance(pos, this.game.map.center, idx)
                    : Infinity,
            ),
        );
    }

    private getClosestToTarget(players: Player[]): Player | undefined {
        return players
            .map((player) => ({ player, dist: this.getTargetDistance(player.pos) }))
            .sort((a, b) => a.dist - b.dist)[0]?.player;
    }

    punch(attacker: Player, target: Player, charge: number): void {
        if (!this.game.started || this.game.over || this.roundOver) return;
        if (this.phase === ColorTilesPhase.Drop) return;
        const cfg = ChargedPunchConfig;
        const angle = util.random(-cfg.maxRandomAngle, cfg.maxRandomAngle);
        const dir = v2.rotate(
            v2.normalizeSafe(v2.sub(target.pos, attacker.pos), attacker.dir),
            angle,
        );
        const speed =
            math.lerp(charge, cfg.minSpeed, cfg.maxSpeed) *
            util.random(cfg.minRandomMult, cfg.maxRandomMult);
        target.pushBack = v2.mul(dir, speed);
        target.pushBackTime = math.lerp(charge, cfg.minDuration, cfg.maxDuration);
    }

    private setPhase(phase: ColorTilesPhase, time: number): void {
        this.phase = phase;
        this.phaseTime = time;
        this.timeLeft = time;
    }

    private beginCall(): void {
        this.callNumber++;
        this.rollTiles();
        this.game.deadBodyBarn.clear();
        this.setPhase(ColorTilesPhase.Call, getColorTilesCallTime(this.callNumber));
        this.broadcast();
    }

    private eliminate(player: Player): void {
        this.active.delete(this.getKey(player));
        player.kill({
            damageType: GameConfig.DamageType.Gas,
            dir: v2.create(0, 0),
        });
    }

    private dropPlayers(): void {
        const falling = this.game.playerBarn.livingPlayers.filter(
            (p) => !p.spectatorOnly && !this.isOnTarget(p.pos),
        );
        if (!falling.length) return;
        const alive = this.getAlive();
        const survivor = alive.every((p) => falling.includes(p))
            ? this.getClosestToTarget(alive)
            : undefined;
        for (const player of falling) {
            if (player !== survivor) this.eliminate(player);
        }
        this.broadcast();
    }

    protected updateRound(dt: number): void {
        for (const player of this.getAlive()) {
            const key = this.getKey(player);
            if (this.phase === ColorTilesPhase.Ready) this.active.add(key);
            else if (!this.active.has(key)) this.eliminate(player);
        }

        this.timeLeft = Math.max(0, this.timeLeft - dt);
        switch (this.phase) {
            case ColorTilesPhase.Ready:
                if (this.timeLeft === 0) this.beginCall();
                break;
            case ColorTilesPhase.Call:
                if (this.timeLeft === 0) {
                    this.setPhase(ColorTilesPhase.Drop, ColorTilesConfig.dropTime);
                    for (const player of this.getAlive()) player.pushBackTime = 0;
                    this.dropPlayers();
                    this.broadcast();
                }
                break;
            case ColorTilesPhase.Drop:
                if (this.phaseTime - this.timeLeft >= ColorTilesConfig.dropGraceTime) {
                    this.dropPlayers();
                }
                if (this.timeLeft === 0 && this.getAlive().length > 1) this.beginCall();
                break;
        }
        this.checkRoundEnd();
    }

    protected resetRound(contenders: Player[]): void {
        this.callNumber = 0;
        this.rollTiles();
        this.setPhase(ColorTilesPhase.Ready, ColorTilesConfig.readyTime);
        for (const player of contenders) {
            player.pushBackTime = 0;
            player.resetEliminationRound();
        }
    }

    getState(): ColorTilesMsg {
        const msg = new ColorTilesMsg();
        msg.totalGames = this.totalGames;
        msg.roundNumber = this.roundNumber;
        msg.callNumber = this.callNumber;
        msg.phase = this.phase;
        msg.targetColor = this.targetColor;
        msg.timeLeft = this.timeLeft;
        msg.phaseTime = this.phaseTime;
        msg.aliveCount = this.getAlive().length;
        msg.roundOver = this.roundOver;
        msg.matchOver = this.matchOver;
        msg.nextRoundIn = this.nextRoundIn;
        msg.roundWinner = this.roundWinnerName;
        msg.matchWinner = this.matchWinnerName;
        msg.tiles = this.tiles;
        msg.standings = this.getStandings()
            .slice(0, 5)
            .map(({ name, points }) => ({ name, points }));
        return msg;
    }

    protected broadcast(): void {
        this.broadcastTicker = 1;
        this.game.broadcastMsg(MsgType.ColorTiles, this.getState());
    }
}
