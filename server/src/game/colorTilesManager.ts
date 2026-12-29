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
import { normalizeDeathmatchFirstTo } from "../../../shared/deathmatch/rounds";
import { GameConfig } from "../../../shared/gameConfig";
import { ColorTilesMsg, MsgType } from "../../../shared/net/net";
import { math } from "../../../shared/utils/math";
import { util } from "../../../shared/utils/util";
import { type Vec2, v2 } from "../../../shared/utils/v2";
import type { Game } from "./game";
import type { Player } from "./objects/player";

export class ColorTilesManager {
    readonly enabled: boolean;
    readonly totalGames: number;
    readonly points = new Map<string, { name: string; points: number }>();
    roundNumber = 1;
    callNumber = 0;
    phase = ColorTilesPhase.Ready;
    phaseTime = ColorTilesConfig.readyTime;
    timeLeft = ColorTilesConfig.readyTime;
    tiles: number[] = [];
    targetColor = 0;
    roundOver = false;
    matchOver = false;
    nextRoundIn = 0;
    roundWinnerName = "";
    matchWinner?: Player;
    matchWinnerKey = "";
    matchWinnerName = "";
    private readonly active = new Set<string>();
    private broadcastTicker = 0;

    constructor(readonly game: Game) {
        this.enabled = game.arenaPrivate && game.miniGame === "color_tiles";
        this.totalGames = normalizeDeathmatchFirstTo(game.config.deathmatchFirstTo);
        if (this.enabled) this.rollTiles();
    }

    private getKey(player: Player): string {
        return player.userId || player.practiceBot
            ? player.getMatchParticipantKey()
            : `guest:${player.matchDataId}`;
    }

    private getContenders(): Player[] {
        return this.game.playerBarn.players.filter(
            (p) => !p.disconnected && !p.spectatorOnly,
        );
    }

    private getAlive(): Player[] {
        return this.getContenders().filter((p) => !p.dead);
    }

    getPoints(player: Player): number {
        return this.points.get(this.getKey(player))?.points ?? 0;
    }

    isMatchWinner(player: Player): boolean {
        return !!this.matchWinnerKey && this.getKey(player) === this.matchWinnerKey;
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

    update(dt: number): void {
        if (!this.enabled || this.game.over) return;

        if (this.game.started) {
            if (this.roundOver) {
                this.nextRoundIn = Math.max(0, this.nextRoundIn - dt);
                if (!this.matchOver && this.nextRoundIn === 0) this.beginNextRound();
            } else {
                this.updateRound(dt);
            }
        }

        this.broadcastTicker -= dt;
        if (this.broadcastTicker <= 0) this.broadcast();
    }

    private updateRound(dt: number): void {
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

    private checkRoundEnd(): void {
        const alive = this.getAlive();
        if (alive.length > 1) return;

        this.roundOver = true;
        this.nextRoundIn = ColorTilesConfig.roundEndDelay;
        const winner = alive[0];
        this.roundWinnerName = winner?.name ?? "";
        if (winner) {
            this.points.set(this.getKey(winner), {
                name: winner.name,
                points: this.getPoints(winner) + 1,
            });
            winner.cancelAction();
            winner.weaponManager.cancelCombat();
            winner.pushBackTime = 0;
            winner.moveLeft = winner.moveRight = winner.moveUp = winner.moveDown = false;
            winner.touchMoveActive = false;
        }
        if (this.isScheduleComplete()) this.finishMatch();

        this.broadcast();
        this.game.checkGameOver();
    }

    private getStandings(): { key: string; name: string; points: number }[] {
        const standings = new Map<string, { name: string; points: number }>();
        for (const player of this.getContenders()) {
            standings.set(this.getKey(player), { name: player.name, points: 0 });
        }
        for (const [key, entry] of this.points) standings.set(key, { ...entry });
        return [...standings]
            .map(([key, entry]) => ({ key, ...entry }))
            .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
    }

    private getLeaders(): { key: string; name: string; points: number }[] {
        const standings = this.getStandings();
        return standings.filter((entry) => entry.points === standings[0].points);
    }

    private isScheduleComplete(): boolean {
        if (this.roundNumber < this.totalGames) return false;
        return (
            this.getLeaders().length === 1 ||
            this.roundNumber >= this.totalGames + ColorTilesConfig.maxTiebreakRounds
        );
    }

    private finishMatch(): void {
        this.matchOver = true;
        const leaders = this.getLeaders();
        const contenders = this.getContenders();
        const winner =
            leaders.length === 1
                ? leaders[0]
                : contenders.length === 1
                  ? leaders.find((entry) => entry.key === this.getKey(contenders[0]))
                  : undefined;
        if (!winner) return;
        this.matchWinnerKey = winner.key;
        this.matchWinnerName = winner.name;
        this.matchWinner =
            contenders.find((p) => this.getKey(p) === winner.key) ??
            this.game.playerBarn.matchPlayers.find((p) => this.getKey(p) === winner.key);
    }

    private beginNextRound(): void {
        const contenders = this.getContenders();
        if (contenders.length <= 1) {
            this.finishMatch();
            this.broadcast();
            this.game.checkGameOver();
            return;
        }

        this.game.deadBodyBarn.clear();
        this.roundNumber++;
        this.callNumber = 0;
        this.roundOver = false;
        this.roundWinnerName = "";
        this.active.clear();
        this.rollTiles();
        this.setPhase(ColorTilesPhase.Ready, ColorTilesConfig.readyTime);
        for (const player of contenders) {
            player.pushBackTime = 0;
            player.resetEliminationRound();
        }
        this.broadcast();
    }

    handleGameEnd(): boolean {
        if (!this.game.started) return false;
        if (this.getContenders().length > 0 && !this.matchOver) return false;

        const winnerTeamId = this.matchWinner?.teamId ?? 0;
        for (const player of this.game.playerBarn.players) {
            player.addGameOverMsg(winnerTeamId, { gameOver: true });
        }
        return true;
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

    private broadcast(): void {
        this.broadcastTicker = 1;
        this.game.broadcastMsg(MsgType.ColorTiles, this.getState());
    }
}
