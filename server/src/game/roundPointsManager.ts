import { normalizeDeathmatchFirstTo } from "../../../shared/deathmatch/rounds";
import type { PrivateLobbyMiniGame } from "../../../shared/defs/miniGame";
import type { Vec2 } from "../../../shared/utils/v2";
import type { Game } from "./game";
import type { Player } from "./objects/player";

export interface RoundPointsConfig {
    scope: "1xscope" | "4xscope" | "8xscope";
    minSpawnDistance: number;
    roundEndDelay: number;
    maxTiebreakRounds: number;
}

export abstract class RoundPointsManager {
    readonly enabled: boolean;
    readonly totalGames: number;
    readonly points = new Map<string, { name: string; points: number }>();
    roundNumber = 1;
    roundOver = false;
    matchOver = false;
    nextRoundIn = 0;
    roundWinnerName = "";
    matchWinner?: Player;
    matchWinnerKey = "";
    matchWinnerName = "";
    protected readonly active = new Set<string>();
    protected broadcastTicker = 0;
    private readonly keys = new Map<Player, string>();

    constructor(
        readonly game: Game,
        miniGame: PrivateLobbyMiniGame,
        readonly config: RoundPointsConfig,
    ) {
        this.enabled = game.arenaPrivate && game.miniGame === miniGame;
        this.totalGames = normalizeDeathmatchFirstTo(game.config.deathmatchFirstTo);
    }

    abstract getRandomSpawn(): Vec2;
    protected abstract updateRound(dt: number): void;
    protected abstract resetRound(contenders: Player[]): void;
    protected abstract broadcast(): void;

    get frozen(): boolean {
        return this.roundOver;
    }

    protected getKey(player: Player): string {
        const assigned = this.keys.get(player);
        if (assigned) return assigned;

        const accountKey =
            player.userId || player.practiceBot ? player.getMatchParticipantKey() : "";
        const inUse = [...this.keys].some(
            ([other, key]) => key === accountKey && !other.disconnected,
        );
        const key = accountKey && !inUse ? accountKey : `guest:${player.matchDataId}`;
        this.keys.set(player, key);
        return key;
    }

    protected getContenders(): Player[] {
        return this.game.playerBarn.players.filter(
            (p) => !p.disconnected && !p.spectatorOnly,
        );
    }

    protected getAlive(): Player[] {
        return this.getContenders().filter((p) => !p.dead);
    }

    getPoints(player: Player): number {
        return this.points.get(this.getKey(player))?.points ?? 0;
    }

    isMatchWinner(player: Player): boolean {
        return !!this.matchWinnerKey && this.getKey(player) === this.matchWinnerKey;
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

    protected checkRoundEnd(): void {
        const alive = this.getAlive();
        if (alive.length > 1) return;

        this.roundOver = true;
        this.nextRoundIn = this.config.roundEndDelay;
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
            winner.vehicleBrake = false;
            winner.touchMoveActive = false;
        }
        if (this.isScheduleComplete()) this.finishMatch();

        this.broadcast();
        this.game.checkGameOver();
    }

    protected getStandings(): { key: string; name: string; points: number }[] {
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
            this.roundNumber >= this.totalGames + this.config.maxTiebreakRounds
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
        this.roundOver = false;
        this.roundWinnerName = "";
        this.active.clear();
        this.resetRound(contenders);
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
}
