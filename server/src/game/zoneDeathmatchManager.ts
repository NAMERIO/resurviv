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
    readonly firstTo;
    readonly wins = new Map<string, { name: string; wins: number }>();
    readonly roundKills = new Map<string, number>();
    readonly roundResults: { name: string; wins: number }[] = [];
    roundNumber = 1;
    roundTime = 0;
    respawnsClosed = false;
    roundOver = false;
    nextRoundIn = 0;
    roundWinner?: Player;
    matchWinner?: Player;
    private broadcastTicker = 0;

    constructor(readonly game: Game) {
        this.enabled =
            game.arenaPrivate &&
            game.miniGame === "zone_deathmatch" &&
            !isBattleRoyaleMapName(game.mapName);
        this.firstTo = normalizeDeathmatchFirstTo(game.config.deathmatchFirstTo);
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

    onKill(killer: Player): void {
        if (!this.enabled || !this.game.started || this.roundOver) return;
        const key = killer.getLeaderboardKey();
        this.roundKills.set(key, (this.roundKills.get(key) ?? 0) + 1);
    }

    getLeaderboard(): LeaderboardMsg {
        const msg = new LeaderboardMsg();
        msg.players = this.getContenders()
            .map((p) => ({
                name: p.name,
                kills: this.roundKills.get(p.getLeaderboardKey()) ?? 0,
            }))
            .sort((a, b) => b.kills - a.kills || a.name.localeCompare(b.name))
            .slice(0, 6);
        return msg;
    }

    isMatchOver(): boolean {
        return this.roundOver && !!this.matchWinner;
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
        if (alive.length > 1) return;

        this.roundOver = true;
        this.nextRoundIn = ZoneDeathmatchSettings.roundEndDelay;
        this.roundWinner = alive[0];

        if (this.roundWinner) {
            const key = this.roundWinner.getMatchParticipantKey();
            const entry = this.wins.get(key) ?? { name: this.roundWinner.name, wins: 0 };
            entry.name = this.roundWinner.name;
            entry.wins++;
            this.wins.set(key, entry);
            if (entry.wins >= this.firstTo) this.matchWinner = this.roundWinner;
            this.roundResults.push({ name: entry.name, wins: entry.wins });
        } else {
            this.roundResults.push({ name: "", wins: 0 });
        }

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
        if (contenders.length <= 1) {
            this.matchWinner = contenders[0];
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
        this.roundKills.clear();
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

    getRoundWins(player: Player): number {
        return this.wins.get(player.getMatchParticipantKey())?.wins ?? 0;
    }

    getState(): ZoneDeathmatchMsg {
        const msg = new ZoneDeathmatchMsg();
        msg.firstTo = this.firstTo;
        msg.roundNumber = this.roundNumber;
        msg.respawnsClosed = this.respawnsClosed;
        msg.roundOver = this.roundOver;
        msg.matchOver = this.isMatchOver();
        msg.nextRoundIn = this.nextRoundIn;
        msg.roundWinner = this.roundWinner?.name ?? "";
        msg.roundResults = this.roundResults.slice(-9);
        msg.firstRoundShown = this.roundResults.length - msg.roundResults.length + 1;
        return msg;
    }

    private broadcast(): void {
        this.game.broadcastMsg(MsgType.ZoneDeathmatch, this.getState());
    }
}
