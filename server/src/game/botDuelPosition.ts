import { ExplosionDefs } from "../../../shared/defs/gameObjects/explosionsDefs";
import { util } from "../../../shared/utils/util";
import { type Vec2, v2 } from "../../../shared/utils/v2";
import type { HardDecision } from "./botDuelHardTactics";
import { type DuelNavigation, inDuelView } from "./botDuelNavigation";
import type { Game } from "./game";
import type { Player } from "./objects/player";

type Mine = Game["projectileBarn"]["projectiles"][number];
const safe = ExplosionDefs.explosion_mine.rad.max + 3;
export class DuelPosition {
    private home?: Vec2;
    private edge?: Vec2;
    private phase: "hide" | "out" | "back" = "hide";
    private time = 0;
    private pause = 0;
    private previous = Infinity;
    private pressure = 0;
    private plan = 0;
    private angle?: Vec2;
    private scan = 0;
    private hazard?: Mine;
    private side = 1;
    private attempt = 0;
    private bypass = 0;
    mine?: Mine;
    constructor(
        private readonly game: Game,
        private readonly nav: DuelNavigation,
    ) {}

    fired() {
        if (this.phase === "out") {
            this.phase = "back";
            this.time = 1.35;
        }
    }

    validMine(bot: Player, m: Mine) {
        return (
            !m.dead &&
            !m.destroyed &&
            Boolean(util.sameLayer(bot.layer, m.layer)) &&
            inDuelView(
                v2.sub(m.pos, bot.pos),
                Math.min(bot.zoom, bot.scopeZoomRadius["4xscope"]),
                bot.portrait,
            )
        );
    }

    mines(bot: Player, dt: number, target?: Player): HardDecision | undefined {
        this.mine = undefined;
        this.scan -= dt;
        if (this.scan <= 0) {
            this.scan = 0.095;
            let nearest = Infinity;
            let next: Mine | undefined;
            for (const m of this.game.projectileBarn.projectiles) {
                if (m.type !== "mine" || !this.validMine(bot, m)) continue;
                const d = v2.distance(bot.pos, m.pos);
                if (d < nearest) {
                    nearest = d;
                    next = m;
                }
            }
            if (next !== this.hazard) {
                this.hazard = next;
                this.attempt = this.bypass = 0;
                if (next)
                    this.side =
                        v2.dot(v2.perp(v2.sub(bot.pos, next.pos)), bot.dir) >= 0 ? 1 : -1;
            }
        }
        const m = this.hazard;
        if (!m || !this.validMine(bot, m)) return;
        const delta = v2.sub(bot.pos, m.pos);
        const d = v2.length(delta);
        const away = d > 0.01 ? v2.normalizeSafe(delta) : v2.neg(bot.dir);
        const clear = !this.nav.isCovered(bot, bot.pos, m.pos);
        this.bypass -= dt;
        if (
            clear &&
            d >= safe &&
            m.bombArmed &&
            this.bypass <= 0 &&
            bot.weapons.slice(0, 2).some((w) => w.ammo > 0)
        ) {
            this.attempt += dt;
            if (this.attempt < 1.15) {
                this.mine = m;
                return { hold: true, suppress: false };
            }
            this.attempt = 0;
            this.bypass = 3;
        }
        if (d > safe + 2 || (!clear && d > 6)) return;
        if (target && d > 7) {
            const goal = v2.normalizeSafe(v2.sub(target.pos, bot.pos));
            if (v2.dot(goal, away) > -0.15) return;
        }
        // Commit to one tangent so a mine on the route cannot cause oscillation.
        const radial = d < 6 ? 1 : d < safe ? 0.45 : 0.25;
        return {
            escape: v2.add(v2.mul(away, radial), v2.mul(v2.perp(away), this.side)),
            suppress: false,
        };
    }

    position(
        bot: Player,
        target: Player,
        dt: number,
        visible: boolean,
        toxic: boolean,
        blocked: boolean,
    ): HardDecision | undefined {
        this.pause -= dt;
        this.plan -= dt;
        this.time -= dt;
        this.pressure -= dt;
        if (bot.health < this.previous && this.previous !== Infinity)
            this.pressure = 1.75;
        this.previous = bot.health;
        const dist = v2.distance(bot.pos, target.pos);
        const counter = toxic && bot.health < 60 && target.health > bot.health;
        // Boss pushes when healthy, rather than repeatedly retreating into
        // cover after every hit. Sweat keeps its original defensive style.
        const challenged = toxic
            ? counter
            : bot.health <= bot.maxHealth * 0.5 ||
              this.pressure > 0 ||
              (visible && dist < 10 && target.shootHold);
        if (
            blocked ||
            !challenged ||
            this.time <= 0 ||
            (this.home && !this.nav.isCovered(bot, this.home, target.pos))
        ) {
            if (this.home) this.pause = toxic ? 1 : 1.8;
            this.home = this.edge = undefined;
            this.phase = "hide";
        }
        if (blocked || (toxic && !counter)) return;
        if (challenged && !this.home && this.pause <= 0 && dist < 30) {
            this.pause = 0.48;
            this.home = this.nav.findCover(bot, target.pos, counter);
            this.time = 2.8;
        }
        if (
            counter &&
            !this.home &&
            this.pause <= 0 &&
            this.nav.isCovered(bot, bot.pos, target.pos)
        ) {
            this.home = v2.create(bot.pos.x, bot.pos.y);
            this.time = 3;
        }
        if (this.home) {
            const near = v2.distance(bot.pos, this.home) < 0.68;
            if (this.phase === "back" && near) {
                this.home = this.edge = undefined;
                this.pause = toxic ? 0.85 : 1.45;
                this.phase = "hide";
                return toxic ? undefined : { hold: true, suppress: true };
            }
            if (this.phase === "hide" && near && !visible) {
                // Recheck opportunities frequently, but do not reset the
                // waiting timer forever when the opponent remains hidden.
                if (counter && this.plan > 0) return { hold: true, suppress: true };
                if (counter) this.plan = 0.09;
                if (bot.isReloading()) return { hold: true, suppress: true };
                this.edge = this.nav.duelAngle(
                    bot,
                    target.pos,
                    counter ? 1.6 : 2.4,
                    0,
                    true,
                );
                if (counter && (!this.edge || v2.distance(this.edge, bot.pos) > 1.85))
                    return { hold: true, suppress: true };
                if (this.edge) {
                    this.phase = "out";
                    this.time = 1.15;
                } else this.time = 0;
            }
            if (this.phase === "out" && this.edge) {
                if (this.time < 0.35 || bot.isReloading()) {
                    this.phase = "back";
                    this.time = 1.2;
                } else
                    return { destination: this.edge, hold: visible, suppress: !visible };
            }
            if (toxic && near && visible && this.phase === "hide") {
                this.home = this.edge = undefined;
                this.pause = 0.6;
                return;
            }
            return {
                destination: this.home,
                suppress: this.phase === "back" || !visible,
            };
        }
        if (counter && this.pause <= 0)
            return {
                escape: v2.normalizeSafe(v2.sub(bot.pos, target.pos)),
                suppress: false,
            };
        if (this.plan <= 0) {
            this.plan = toxic ? 0.24 : 0.36;
            const range = bot.isReloading()
                ? 18
                : bot.activeWeapon === "spas12" || bot.activeWeapon === "m870"
                  ? 10
                  : 16;
            this.angle = this.nav.duelAngle(bot, target.pos, toxic ? 5 : 4, range, false);
        }
        if (this.angle && v2.distance(bot.pos, this.angle) > 0.65)
            return { destination: this.angle, suppress: false };
    }
}
