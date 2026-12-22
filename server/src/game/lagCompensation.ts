import { type Vec2, v2 } from "../../../shared/utils/v2";
import { Config } from "../config";
import type { Player } from "./objects/player";

// Bullets test player hit circles where they were `rewindMs` ago, from the
// shooter's server measured latency (capped by maxRewindMs). Nothing the client
// reports is trusted.

/** 640ms at 100 ticks/s */
const HistoryCapacity = 64;
const TeleportDistance = 6;
/** generous, only widens the bullet's grid query */
const MaxPlayerSpeed = 40;

export class PositionHistory {
    private times = new Float64Array(HistoryCapacity);
    private xs = new Float64Array(HistoryCapacity);
    private ys = new Float64Array(HistoryCapacity);
    /** index of the newest sample */
    private head = -1;
    private size = 0;

    clear() {
        this.head = -1;
        this.size = 0;
    }

    get length() {
        return this.size;
    }

    record(timeMs: number, pos: Vec2) {
        if (this.size > 0) {
            const dx = pos.x - this.xs[this.head];
            const dy = pos.y - this.ys[this.head];
            // never interpolate across a teleport
            if (dx * dx + dy * dy > TeleportDistance * TeleportDistance) {
                this.clear();
            }
        }
        this.head = (this.head + 1) % HistoryCapacity;
        this.times[this.head] = timeMs;
        this.xs[this.head] = pos.x;
        this.ys[this.head] = pos.y;
        if (this.size < HistoryCapacity) this.size++;
    }

    /** interpolated, clamped to the oldest / newest sample */
    sample(timeMs: number): Vec2 | undefined {
        if (this.size === 0) return undefined;
        let idx = this.head;
        if (timeMs >= this.times[idx]) {
            return v2.create(this.xs[idx], this.ys[idx]);
        }
        for (let i = 1; i < this.size; i++) {
            const older = (this.head - i + HistoryCapacity) % HistoryCapacity;
            const t0 = this.times[older];
            if (timeMs >= t0) {
                const t1 = this.times[idx];
                const f = t1 > t0 ? (timeMs - t0) / (t1 - t0) : 1;
                return v2.create(
                    this.xs[older] + (this.xs[idx] - this.xs[older]) * f,
                    this.ys[older] + (this.ys[idx] - this.ys[older]) * f,
                );
            }
            idx = older;
        }
        return v2.create(this.xs[idx], this.ys[idx]);
    }
}

export class LagCompensation {
    /** advanced by the game's dt */
    timeMs = 0;

    get enabled() {
        return Config.netcode.lagCompensation.enabled;
    }

    record(dt: number, livingPlayers: Player[]) {
        this.timeMs += dt * 1000;
        if (!this.enabled) return;
        for (let i = 0; i < livingPlayers.length; i++) {
            const player = livingPlayers[i];
            player.posHistory.record(this.timeMs, player.pos);
        }
    }

    /** round trip + one net sync interval, 0 without a measured latency */
    rewindMsFor(shooter: Player | undefined): number {
        if (!this.enabled || !shooter || shooter.netRttMs <= 0) return 0;
        const cfg = Config.netcode.lagCompensation;
        const interp = 1000 / Config.netSyncTps;
        return Math.max(0, Math.min(cfg.maxRewindMs, shooter.netRttMs + interp));
    }

    queryMargin(rewindMs: number) {
        return (rewindMs / 1000) * MaxPlayerSpeed;
    }

    positionAt(player: Player, rewindMs: number): Vec2 {
        if (rewindMs <= 0) return player.pos;
        return player.posHistory.sample(this.timeMs - rewindMs) ?? player.pos;
    }
}
