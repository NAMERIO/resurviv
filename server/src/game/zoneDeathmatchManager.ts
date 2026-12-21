import { normalizeDeathmatchFirstTo } from "../../../shared/deathmatch/rounds";
import { GasMode } from "../../../shared/gameConfig";
import { LeaderboardMsg, MsgType, ZoneDeathmatchMsg } from "../../../shared/net/net";
import { isBattleRoyaleMapName } from "../battleroyale/helpers";
import type { Game } from "./game";
import { Gas } from "./objects/gas";
import type { Player } from "./objects/player";
import { ZoneDeathmatchSettings } from "./privateLobbyMiniGames";

export class ZoneDeathmatchManager {
    readonly enabled: boolean;
    readonly totalGames;
    readonly halfPoints = new Map<string, { name: string; halfPoints: number }>();
    roundNumber = 1;
    roundTime = 0;
    respawnsClosed = false;
    roundOver = false;
    matchOver = false;
    nextRoundIn = 0;
    roundWinner?: Player;
    roundWinnerName = "";
    matchWinner?: Player;
    matchWinnerKey = "";
    matchWinnerName = "";
    private broadcastTicker = 0;

    constructor(readonly game: Game) {
        this.enabled =
            game.arenaPrivate &&
            game.miniGame === "zone_deathmatch" &&
            !isBattleRoyaleMapName(game.mapName);
        this.totalGames = normalizeDeathmatchFirstTo(game.config.deathmatchFirstTo);
    }

    get teamPlay(): boolean {
        return this.game.isTeamMode;
    }

    getParticipant(player: Player): { key: string; name: string } {
        if (this.teamPlay) {
            const team = player.arenaTeam ?? String(player.teamId);
            return { key: `team:${team}`, name: `Team ${team}` };
        }
        return { key: player.getMatchParticipantKey(), name: player.name };
    }

    isMatchWinner(player: Player): boolean {
        return (
            this.matchOver &&
            !!this.matchWinnerKey &&
            this.getParticipant(player).key === this.matchWinnerKey
        );
    }

    getStandingRank(player: Player): number {
        const key = this.getParticipant(player).key;
        const standings = this.getStandings();
        const winnerIdx = standings.findIndex(
            (entry) => entry.key === this.matchWinnerKey,
        );
        if (winnerIdx > 0) standings.unshift(...standings.splice(winnerIdx, 1));
        const idx = standings.findIndex((entry) => entry.key === key);
        return idx < 0 ? standings.length + 1 : idx + 1;
    }

    private getContenders(): Player[] {
        return this.game.playerBarn.players.filter(
            (p) => !p.disconnected && !p.spectatorOnly,
        );
    }

    private shouldCloseRespawns(): boolean {
        const gas = this.game.gas;
        if (gas.disabled) {
            return this.roundTime >= ZoneDeathmatchSettings.noGasRespawnWindow;
        }
        if (gas.mode === GasMode.Inactive) return false;
        return gas.respawnsStopped;
    }

    canRespawn(): boolean {
        return (
            this.enabled && this.game.started && !this.respawnsClosed && !this.roundOver
        );
    }

    onPlayerDeath(player: Player): void {
        if (this.canRespawn()) {
            player.captureTheFlagRespawnTicker = ZoneDeathmatchSettings.respawnDelay;
        }
    }

    private addHalfPoints(player: Player, amount: number): void {
        const { key, name } = this.getParticipant(player);
        const entry = this.halfPoints.get(key) ?? { name, halfPoints: 0 };
        entry.name = name;
        entry.halfPoints += amount;
        this.halfPoints.set(key, entry);
    }

    onKill(killer: Player): void {
        if (!this.enabled || !this.game.started || this.roundOver) return;
        this.addHalfPoints(killer, ZoneDeathmatchSettings.killHalfPoints);
        this.broadcast();
    }

    getHalfPoints(player: Player): number {
        return this.halfPoints.get(this.getParticipant(player).key)?.halfPoints ?? 0;
    }

    private getStandings(): { key: string; name: string; halfPoints: number }[] {
        const standings = new Map<string, { name: string; halfPoints: number }>();
        for (const player of this.getContenders()) {
            const { key, name } = this.getParticipant(player);
            standings.set(key, { name, halfPoints: 0 });
        }
        for (const [key, entry] of this.halfPoints) {
            standings.set(key, { ...entry });
        }
        return [...standings]
            .map(([key, entry]) => ({ key, ...entry }))
            .sort((a, b) => b.halfPoints - a.halfPoints || a.name.localeCompare(b.name));
    }

    getLeaderboard(): LeaderboardMsg {
        const msg = new LeaderboardMsg();
        msg.players = this.getStandings()
            .slice(0, 5)
            .map(({ name, halfPoints }) => ({ name, kills: Math.min(halfPoints, 255) }));
        return msg;
    }

    isMatchOver(): boolean {
        return this.matchOver;
    }

    private finishMatch(): void {
        this.matchOver = true;
        const top = this.getStandings()[0];
        this.matchWinnerKey = top?.key ?? "";
        this.matchWinnerName = top?.name ?? "";
        this.matchWinner = top
            ? this.game.playerBarn.players.find(
                  (p) => this.getParticipant(p).key === top.key,
              )
            : undefined;
    }

    update(dt: number): void {
        if (!this.enabled || this.game.over) return;

        if (this.game.started) {
            if (this.roundOver) {
                this.nextRoundIn = Math.max(0, this.nextRoundIn - dt);
                if (!this.isMatchOver() && this.nextRoundIn === 0) this.beginNextRound();
            } else {
                this.roundTime += dt;
                if (!this.respawnsClosed && this.shouldCloseRespawns()) {
                    this.closeRespawns();
                }
                if (this.respawnsClosed) this.checkRoundEnd();
            }
        }

        this.broadcastTicker -= dt;
        if (this.broadcastTicker <= 0) {
            this.broadcastTicker = 1;
            this.broadcast();
        }
    }

    private closeRespawns(): void {
        this.respawnsClosed = true;
        for (const player of this.game.playerBarn.players) {
            if (player.dead && player.captureTheFlagRespawnTicker > 0) {
                player.captureTheFlagRespawnTicker = 0;
                if (!player.disconnected) player.addGameOverMsg();
            }
        }
        this.broadcast();
    }

    private checkRoundEnd(): void {
        const alive = this.getContenders().filter((p) => !p.dead);
        const aliveParticipants = new Set(alive.map((p) => this.getParticipant(p).key));
        if (aliveParticipants.size > 1) return;

        this.roundOver = true;
        this.nextRoundIn = ZoneDeathmatchSettings.roundEndDelay;
        this.roundWinner = alive[0];
        this.roundWinnerName = this.roundWinner
            ? this.getParticipant(this.roundWinner).name
            : "";

        if (this.roundWinner) {
            this.addHalfPoints(this.roundWinner, ZoneDeathmatchSettings.winHalfPoints);
        }
        if (this.roundNumber >= this.totalGames) this.finishMatch();

        for (const player of this.game.playerBarn.livingPlayers) {
            player.cancelAction();
            player.weaponManager.cancelCombat();
            player.moveLeft = player.moveRight = player.moveUp = player.moveDown = false;
            player.touchMoveActive = false;
        }

        this.broadcast();
        this.game.checkGameOver();
    }

    private beginNextRound(): void {
        const contenders = this.getContenders();
        const participants = new Set(contenders.map((p) => this.getParticipant(p).key));
        if (participants.size <= 1) {
            this.finishMatch();
            this.broadcast();
            this.game.checkGameOver();
            return;
        }

        for (const bullet of this.game.bulletBarn.bullets) bullet.active = false;
        this.game.bulletBarn.flush();
        this.game.bulletBarn.damages.length = 0;
        for (const projectile of this.game.projectileBarn.projectiles)
            projectile.destroy();
        for (const smoke of this.game.smokeBarn.smokes) smoke.destroy();
        this.game.smokeBarn.emitters.length = 0;
        this.game.explosionBarn.explosions.length = 0;
        this.game.explosionBarn.newExplosions.length = 0;
        for (const airdrop of this.game.airdropBarn.airdrops) {
            if (!airdrop.destroyed) airdrop.destroy();
        }
        this.game.airdropBarn.airdrops.length = 0;
        this.game.planeBarn.resetRound();
        this.game.deadBodyBarn.clear();
        this.game.map.resetRound();
        this.game.npcBarn.resetRound();
        this.game.gas = new Gas(this.game);
        this.game.gas.advanceGasStage();

        this.roundNumber++;
        this.roundTime = 0;
        this.respawnsClosed = false;
        this.roundOver = false;
        this.roundWinner = undefined;
        this.roundWinnerName = "";
        for (const player of contenders) {
            player.captureTheFlagRespawnTicker = 0;
            player.resetEliminationRound();
        }
        this.broadcast();
        this.game.broadcastMsg(MsgType.Leaderboard, this.getLeaderboard());
    }

    handleGameEnd(): boolean {
        if (!this.game.started) return false;
        if (this.getContenders().length > 0 && !this.isMatchOver()) return false;

        const winnerTeamId = this.matchWinner?.teamId ?? 0;
        for (const player of this.game.playerBarn.players) {
            player.captureTheFlagRespawnTicker = 0;
            player.addGameOverMsg(winnerTeamId, { gameOver: true });
        }
        return true;
    }

    getState(): ZoneDeathmatchMsg {
        const msg = new ZoneDeathmatchMsg();
        msg.totalGames = this.totalGames;
        msg.roundNumber = this.roundNumber;
        msg.respawnsClosed = this.respawnsClosed;
        msg.roundOver = this.roundOver;
        msg.matchOver = this.isMatchOver();
        msg.nextRoundIn = this.nextRoundIn;
        msg.roundWinner = this.roundWinnerName;
        msg.matchWinner = this.matchWinnerName;
        msg.standings = this.getStandings()
            .slice(0, 5)
            .map(({ name, halfPoints }) => ({ name, halfPoints }));
        return msg;
    }

    private broadcast(): void {
        this.game.broadcastMsg(MsgType.ZoneDeathmatch, this.getState());
    }
}
