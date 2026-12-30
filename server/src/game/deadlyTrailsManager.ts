import {
    DeadlyTrailsColors,
    DeadlyTrailsConfig,
    DeadlyTrailsPhase,
    getDeadlyTrailsSpawnTurn,
    getDeadlyTrailsZoneHalfSize,
    isOutsideDeadlyTrailsZone,
    segmentsWithin,
} from "../../../shared/deathmatch/deadlyTrails";
import { GameConfig } from "../../../shared/gameConfig";
import { DeadlyTrailsMsg, DeadlyTrailsPointsMsg, MsgType } from "../../../shared/net/net";
import { math } from "../../../shared/utils/math";
import { util } from "../../../shared/utils/util";
import { type Vec2, v2 } from "../../../shared/utils/v2";
import type { Game } from "./game";
import type { Npc, VehicleInput } from "./objects/npc";
import type { Player } from "./objects/player";
import { RoundPointsManager } from "./roundPointsManager";

const touchSteerDeadzone = 0.08;
const touchDriveLength = 24;

interface TrailPoint {
    pos: Vec2;
    time: number;
}

interface Trail {
    color: number;
    owner: Player;
    points: TrailPoint[];
    head?: Vec2;
    unsent: Vec2[];
}

export class DeadlyTrailsManager extends RoundPointsManager {
    phase = DeadlyTrailsPhase.Ready;
    phaseTime = DeadlyTrailsConfig.readyTime;
    timeLeft = DeadlyTrailsConfig.readyTime;
    zoneFrom = DeadlyTrailsConfig.arenaHalfSize;
    zoneTo = DeadlyTrailsConfig.arenaHalfSize;
    readonly trails = new Map<Player, Trail>();
    readonly bikes = new Map<Player, Npc>();
    private readonly colors = new Map<string, number>();
    private readonly outsideTime = new Map<Player, number>();
    private zoneStage = 0;
    private clock = 0;
    private sendTicker = 0;
    private spawnRotation = util.random(0, Math.PI * 2);

    constructor(game: Game) {
        super(game, "deadly_trails", DeadlyTrailsConfig);
    }

    override get frozen(): boolean {
        return this.roundOver || this.phase === DeadlyTrailsPhase.Ready;
    }

    get zoneHalfSize(): number {
        return getDeadlyTrailsZoneHalfSize(this);
    }

    getRandomSpawn(): Vec2 {
        const angle = util.random(0, Math.PI * 2);
        return v2.add(
            this.game.map.center,
            v2.mul(
                v2.create(Math.cos(angle), Math.sin(angle)),
                DeadlyTrailsConfig.spawnRadius,
            ),
        );
    }

    getColor(player: Player): number {
        const key = this.getKey(player);
        const assigned = this.colors.get(key);
        if (assigned !== undefined) return assigned;

        const present = new Set(this.getContenders().map((p) => this.getKey(p)));
        const taken = new Set(this.colors.values());
        const held = new Set(
            [...this.colors].filter(([k]) => present.has(k)).map(([, color]) => color),
        );
        const palette = DeadlyTrailsColors.map((_, idx) => idx);
        const color =
            palette.find((idx) => !taken.has(idx)) ??
            palette.find((idx) => !held.has(idx)) ??
            this.colors.size % palette.length;
        for (const [k, value] of this.colors) {
            if (value === color && !present.has(k)) this.colors.delete(k);
        }
        this.colors.set(key, color);
        return color;
    }

    getDriveInput(player: Player): VehicleInput {
        const input: VehicleInput = {
            accelerate: player.moveUp,
            brake: player.moveDown,
            steerLeft: player.moveLeft,
            steerRight: player.moveRight,
            handbrake: player.vehicleBrake,
            minSpeed:
                this.game.started && !this.game.over && !this.frozen
                    ? DeadlyTrailsConfig.minSpeed
                    : undefined,
        };
        const bike = player.vehicle;
        if (bike && player.touchMoveActive && player.touchMoveLen > 0) {
            const target = Math.atan2(player.touchMoveDir.y, player.touchMoveDir.x);
            const turn = math.angleDiff(bike.ori, target);
            input.accelerate = player.touchMoveLen > touchDriveLength;
            input.steerLeft = turn > touchSteerDeadzone;
            input.steerRight = turn < -touchSteerDeadzone;
        }
        return input;
    }

    override update(dt: number): void {
        if (!this.enabled || this.game.over) return;
        this.clock += dt;
        this.removeOrphanedBikes();
        if (this.phase === DeadlyTrailsPhase.Ready && !this.roundOver) {
            this.mountPlayers();
        }
        this.expireTrails();
        super.update(dt);

        this.sendTicker -= dt;
        if (this.sendTicker <= 0) this.sendTrails();
    }

    private removeOrphanedBikes(): void {
        for (const [player, bike] of this.bikes) {
            if (player.vehicle === bike && !player.dead && !player.disconnected) continue;
            if (!bike.destroyed) bike.destroy();
            this.bikes.delete(player);
        }
    }

    private mountPlayers(): void {
        for (const player of this.getAlive()) {
            if (player.vehicle) continue;
            const angle =
                this.spawnRotation +
                getDeadlyTrailsSpawnTurn(this.getColor(player)) * Math.PI * 2;
            const outward = v2.create(Math.cos(angle), Math.sin(angle));
            const pos = v2.add(
                this.game.map.center,
                v2.mul(outward, DeadlyTrailsConfig.spawnRadius),
            );
            const bike = this.game.npcBarn.addNpc(DeadlyTrailsConfig.vehicle, pos);
            if (!bike) continue;
            bike.ori = Math.atan2(-outward.y, -outward.x);
            bike.interact(player);
            bike.syncToDriver(v2.copy(pos));
            this.bikes.set(player, bike);
        }
    }

    private setPhase(phase: DeadlyTrailsPhase, time: number): void {
        this.phase = phase;
        this.phaseTime = time;
        this.timeLeft = time;
    }

    private getNextZone(): number {
        const sizes = DeadlyTrailsConfig.zoneHalfSizes;
        return sizes[Math.min(this.zoneStage, sizes.length - 1)];
    }

    private advancePhase(): void {
        switch (this.phase) {
            case DeadlyTrailsPhase.Ready:
                this.setPhase(DeadlyTrailsPhase.Open, DeadlyTrailsConfig.openTime);
                this.zoneTo = this.getNextZone();
                break;
            case DeadlyTrailsPhase.Open:
            case DeadlyTrailsPhase.Hold:
                if (this.zoneFrom === this.zoneTo) return;
                this.setPhase(DeadlyTrailsPhase.Shrink, DeadlyTrailsConfig.shrinkTime);
                break;
            case DeadlyTrailsPhase.Shrink:
                this.zoneFrom = this.zoneTo;
                this.zoneStage++;
                this.zoneTo = this.getNextZone();
                this.setPhase(DeadlyTrailsPhase.Hold, DeadlyTrailsConfig.holdTime);
                break;
        }
        this.broadcast();
    }

    protected updateRound(dt: number): void {
        if (this.phase === DeadlyTrailsPhase.Ready) {
            this.active.clear();
            for (const player of this.getAlive()) this.active.add(this.getKey(player));
        }

        this.timeLeft = Math.max(0, this.timeLeft - dt);
        if (this.timeLeft === 0) this.advancePhase();

        if (this.phase !== DeadlyTrailsPhase.Ready) {
            this.extendTrails();
            this.crashPlayers(dt);
        }
        this.checkRoundEnd();
    }

    private expireTrails(): void {
        const oldest = this.clock - DeadlyTrailsConfig.trailLifetime;
        for (const [player, trail] of this.trails) {
            let expired = 0;
            while (expired < trail.points.length && trail.points[expired].time < oldest) {
                expired++;
            }
            if (expired) trail.points.splice(0, expired);
            if (!trail.points.length && player.dead) this.trails.delete(player);
        }
    }

    private extendTrails(): void {
        for (const [player, bike] of this.bikes) {
            if (player.dead) continue;
            const forward = v2.create(Math.cos(bike.ori), Math.sin(bike.ori));
            const tail = v2.sub(
                bike.pos,
                v2.mul(forward, DeadlyTrailsConfig.trailTailOffset),
            );
            let trail = this.trails.get(player);
            if (!trail) {
                trail = {
                    color: this.getColor(player),
                    owner: player,
                    points: [],
                    unsent: [],
                };
                this.trails.set(player, trail);
            }
            trail.head = tail;
            const last = trail.points[trail.points.length - 1];
            if (last && v2.distance(last.pos, tail) < DeadlyTrailsConfig.trailSpacing) {
                continue;
            }
            trail.points.push({ pos: tail, time: this.clock });
            trail.unsent.push(tail);
        }
    }

    private findTrailHit(player: Player, bike: Npc): Trail | undefined {
        const cfg = DeadlyTrailsConfig;
        const forward = v2.create(Math.cos(bike.ori), Math.sin(bike.ori));
        const front = v2.add(bike.pos, v2.mul(forward, cfg.hitFront));
        const back = v2.sub(bike.pos, v2.mul(forward, cfg.hitBack));
        for (const trail of this.trails.values()) {
            const own = trail.owner === player;
            const newest = own ? this.clock - cfg.ownTrailGraceTime : Infinity;
            const { points } = trail;
            for (let i = 1; i < points.length; i++) {
                if (points[i].time > newest) break;
                if (
                    segmentsWithin(
                        front,
                        back,
                        points[i - 1].pos,
                        points[i].pos,
                        cfg.hitRadius,
                    )
                ) {
                    return trail;
                }
            }
            const last = points[points.length - 1];
            if (
                !own &&
                last &&
                trail.head &&
                segmentsWithin(front, back, last.pos, trail.head, cfg.hitRadius)
            ) {
                return trail;
            }
        }
        return undefined;
    }

    private crashPlayers(dt: number): void {
        const crashed: { player: Player; damageType: number; killer?: Player }[] = [];
        const zone = this.zoneHalfSize;
        const { DamageType } = GameConfig;
        for (const player of this.game.playerBarn.livingPlayers) {
            if (player.spectatorOnly) continue;
            const bike = this.bikes.get(player);
            if (!bike || player.disconnected || !this.active.has(this.getKey(player))) {
                crashed.push({ player, damageType: DamageType.Bleeding });
                continue;
            }

            const hit = this.findTrailHit(player, bike);
            if (hit) {
                crashed.push({
                    player,
                    damageType: DamageType.Player,
                    killer: hit.owner,
                });
                continue;
            }

            const outside = isOutsideDeadlyTrailsZone(
                bike.pos,
                this.game.map.center,
                zone,
            );
            const time = Math.max(
                0,
                (this.outsideTime.get(player) ?? 0) + (outside ? dt : -dt),
            );
            this.outsideTime.set(player, time);
            if (time >= DeadlyTrailsConfig.outsideTime) {
                crashed.push({ player, damageType: DamageType.Gas });
            }
        }
        if (!crashed.length) return;
        for (const { player, damageType, killer } of crashed) {
            this.crash(player, damageType, killer);
        }
        this.broadcast();
    }

    private crash(player: Player, damageType: number, killer?: Player): void {
        const bike = this.bikes.get(player);
        const pos = v2.copy(bike?.pos ?? player.pos);
        const trail = this.trails.get(player);
        if (trail?.head) {
            trail.points.push({ pos: trail.head, time: this.clock });
            trail.unsent.push(trail.head);
            trail.head = undefined;
        }
        this.active.delete(this.getKey(player));
        this.outsideTime.delete(player);
        player.kill({ damageType, dir: v2.create(0, 0), source: killer });
        bike?.destroy();
        this.bikes.delete(player);
        this.game.explosionBarn.addVisualExplosion("explosion_barrel", pos, player.layer);
    }

    protected resetRound(contenders: Player[]): void {
        this.trails.clear();
        this.outsideTime.clear();
        for (const bike of this.bikes.values()) bike.destroy();
        this.bikes.clear();
        this.zoneStage = 0;
        this.zoneFrom = this.zoneTo = DeadlyTrailsConfig.arenaHalfSize;
        this.spawnRotation = util.random(0, Math.PI * 2);
        this.setPhase(DeadlyTrailsPhase.Ready, DeadlyTrailsConfig.readyTime);
        for (const player of contenders) player.resetEliminationRound();
        this.mountPlayers();
    }

    private sendTrails(): void {
        this.sendTicker = DeadlyTrailsConfig.trailSendInterval;
        const msg = new DeadlyTrailsPointsMsg();
        for (const trail of this.trails.values()) {
            if (!trail.unsent.length) continue;
            msg.trails.push({ color: trail.color, points: trail.unsent });
            trail.unsent = [];
        }
        if (msg.trails.length) {
            this.game.broadcastMsg(MsgType.DeadlyTrailsPoints, msg);
        }
    }

    getState(): DeadlyTrailsMsg {
        const msg = new DeadlyTrailsMsg();
        msg.totalGames = this.totalGames;
        msg.roundNumber = this.roundNumber;
        msg.phase = this.phase;
        msg.timeLeft = this.timeLeft;
        msg.phaseTime = this.phaseTime;
        msg.zoneFrom = this.zoneFrom;
        msg.zoneTo = this.zoneTo;
        msg.aliveCount = this.getAlive().length;
        msg.roundOver = this.roundOver;
        msg.matchOver = this.matchOver;
        msg.nextRoundIn = this.nextRoundIn;
        msg.roundWinner = this.roundWinnerName;
        msg.matchWinner = this.matchWinnerName;
        msg.riders = this.getContenders().map((player) => ({
            playerId: player.__id,
            color: this.getColor(player),
        }));
        msg.standings = this.getStandings()
            .slice(0, 5)
            .map(({ key, name, points }) => ({
                name,
                points,
                color: this.colors.get(key) ?? 0,
            }));
        return msg;
    }

    protected broadcast(): void {
        this.broadcastTicker = 1;
        this.game.broadcastMsg(MsgType.DeadlyTrails, this.getState());
    }
}
