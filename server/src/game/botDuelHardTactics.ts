import { GameObjectDefs } from "../../../shared/defs/gameObjectDefs";
import { ExplosionDefs } from "../../../shared/defs/gameObjects/explosionsDefs";
import { GameConfig } from "../../../shared/gameConfig";
import type { InputMsg } from "../../../shared/net/inputMsg";
import { util } from "../../../shared/utils/util";
import { type Vec2, v2 } from "../../../shared/utils/v2";
import { type DuelNavigation, inDuelView } from "./botDuelNavigation";
import type { Game } from "./game";
import type { Player } from "./objects/player";

export type HardDecision = {
    destination?: Vec2;
    escape?: Vec2;
    hold?: boolean;
    suppress: boolean;
};

// Shared recovery and hazard decisions for private Bot Duel.
export class DuelHardTactics {
    private dangerCheck = 0;
    private escape?: Vec2;
    private recovering = false;
    private retry = 0;
    private home?: Vec2;
    private search = 0;
    private turn = 1;
    private drift = 0;
    private fullRecovery = false;
    private retreatTime = 0;
    private recentDamage = 0;
    private previousHealth = Infinity;
    constructor(
        private readonly game: Game,
        private readonly navigation: DuelNavigation,
    ) {}

    reset() {
        this.home = this.escape = undefined;
        this.dangerCheck = this.retry = this.search = this.drift = 0;
        this.recovering = false;
        this.fullRecovery = false;
        this.retreatTime = this.recentDamage = 0;
        this.previousHealth = Infinity;
    }
    private grenadeEscape(bot: Player): Vec2 | undefined {
        let worst = 0;
        let escape: Vec2 | undefined;
        for (const projectile of this.game.projectileBarn.projectiles) {
            if (
                projectile.type === "mine" ||
                projectile.dead ||
                projectile.destroyed ||
                !util.sameLayer(projectile.layer, bot.layer)
            )
                continue;
            const def = GameObjectDefs[projectile.type];
            if (def?.type !== "throwable") continue;
            const explosion = ExplosionDefs[def.explosionType];
            if (!explosion || explosion.damage <= 0 || explosion.healTeam) continue;
            if (
                !inDuelView(
                    v2.sub(projectile.pos, bot.pos),
                    Math.min(bot.zoom, bot.scopeZoomRadius["4xscope"]),
                    bot.portrait,
                )
            )
                continue;
            const prediction = Math.min(0.55, Math.max(0, projectile.fuseTime));
            const projected = v2.add(projectile.pos, v2.mul(projectile.vel, prediction));
            const currentOffset = v2.sub(bot.pos, projectile.pos);
            const projectedOffset = v2.sub(bot.pos, projected);
            const near =
                v2.lengthSqr(currentOffset) < v2.lengthSqr(projectedOffset)
                    ? currentOffset
                    : projectedOffset;
            const distance = v2.length(near);
            const danger = explosion.rad.max + bot.rad + 2 - distance;
            if (danger > worst) {
                worst = danger;
                escape = distance > 0.01 ? v2.normalizeSafe(near) : v2.neg(bot.dir);
            }
        }
        return escape;
    }

    update(
        bot: Player,
        target: Player,
        msg: InputMsg,
        dt: number,
        visible: boolean,
    ): HardDecision | undefined {
        const easy = this.game.miniGame === "bot_duel_easy";
        const boss = this.game.miniGame === "bot_duel_toxic";
        const medium = this.game.miniGame === "bot_duel_medium";
        const away = v2.normalizeSafe(v2.sub(bot.pos, target.pos));
        const distance = v2.distance(bot.pos, target.pos);
        const healing =
            bot.actionType === GameConfig.Action.UseItem && bot.actionItem === "bandage";
        const stocked = bot.invManager.has("bandage");
        this.retry -= dt;
        this.search -= dt;
        this.dangerCheck -= dt;
        this.drift -= dt;
        if (this.drift <= 0) {
            this.drift = 0.55 + Math.random() * 0.45;
            this.turn *= -1;
        }
        if (this.dangerCheck <= 0) {
            this.escape = this.grenadeEscape(bot);
            this.dangerCheck = 0.085;
        }
        if (this.escape) {
            if (healing) msg.addInput(GameConfig.Input.Cancel);
            this.home = undefined;
            return { escape: this.escape, suppress: true };
        }
        if (boss)
            return this.bossRecovery(
                bot,
                target,
                msg,
                dt,
                visible,
                healing,
                stocked,
                away,
                distance,
            );
        if (bot.health < 50) this.recovering = true;
        if (bot.health > (easy ? 70 : 54)) this.recovering = false;
        const enemyHealing =
            visible &&
            target.actionType === GameConfig.Action.UseItem &&
            GameObjectDefs[target.actionItem]?.type === "heal";
        if (!this.recovering && !healing) {
            this.home = undefined;
            if (enemyHealing && !easy && distance > 10) {
                const side = v2.mul(v2.perp(away), this.turn * (medium ? 0.35 : 0.72));
                const step = v2.add(bot.pos, v2.mul(v2.sub(side, away), 2));
                if (this.navigation.direct(bot, step))
                    return { destination: step, suppress: false };
            }
            return;
        }
        const hidden = !visible && this.navigation.isCovered(bot, bot.pos, target.pos);
        const threatened =
            visible &&
            (distance < 6 || (!enemyHealing && (target.shootHold || distance < 11)));
        if (healing && threatened) {
            msg.addInput(GameConfig.Input.Cancel);
            this.retry = 1.25;
        } else if (
            healing ||
            (stocked &&
                this.retry <= 0 &&
                (hidden || (easy && distance > 20) || (enemyHealing && distance > 10)) &&
                bot.actionType === GameConfig.Action.None)
        ) {
            if (!healing) {
                msg.useItem = "bandage";
                this.retry = 0.6;
            }
            // Stay mobile at the engine's regular item-use speed. Prefer the shaded side.
            for (const angle of [1.48 * this.turn, -1.48 * this.turn, 0]) {
                const point = v2.add(bot.pos, v2.mul(v2.rotate(away, angle), 0.85));
                if (
                    this.navigation.direct(bot, point) &&
                    (!hidden || this.navigation.isCovered(bot, point, target.pos))
                )
                    return { destination: point, suppress: true };
            }
            return { escape: away, suppress: true };
        }

        if (this.search <= 0) {
            this.search = 0.28;
            if (
                !this.home ||
                !this.navigation.isCovered(bot, this.home, target.pos) ||
                !this.navigation.direct(bot, this.home)
            )
                this.home = this.navigation.findCover(bot, target.pos, true);
        }
        const suppress = easy && (stocked || healing);
        if (this.home && v2.distance(bot.pos, this.home) > 0.6)
            return { destination: this.home, suppress };
        if (hidden && !easy && !stocked && !medium) return;
        return { escape: v2.rotate(away, this.turn * 0.56), suppress };
    }

    // Boss has two recovery modes: an emergency bandage, or a deliberate
    // full reset when the visible opponent has disengaged.
    private bossRecovery(
        bot: Player,
        target: Player,
        msg: InputMsg,
        dt: number,
        visible: boolean,
        healing: boolean,
        stocked: boolean,
        away: Vec2,
        distance: number,
    ): HardDecision | undefined {
        this.recentDamage = Math.max(0, this.recentDamage - dt);
        if (this.previousHealth !== Infinity && bot.health < this.previousHealth)
            this.recentDamage = 0.85;
        this.previousHealth = bot.health;
        const retreating =
            visible &&
            distance >= 10 &&
            v2.dot(target.moveVel, v2.neg(away)) > 2 &&
            !target.shootHold;
        this.retreatTime = retreating ? this.retreatTime + dt : 0;
        const hidden = this.navigation.isCovered(bot, bot.pos, target.pos);
        const approaching = visible && v2.dot(target.moveVel, away) > 1.5;
        const threatened =
            this.recentDamage > 0 ||
            (visible &&
                (distance < 7 || approaching || (target.shootHold && distance < 22)));
        if (bot.health < 60 && this.retreatTime >= 0.35 && !threatened)
            this.fullRecovery = true;
        if (threatened || !stocked || bot.health >= bot.maxHealth)
            this.fullRecovery = false;
        const emergency = bot.health <= 20;
        const recover = this.fullRecovery || emergency;
        if (healing && (threatened || (!recover && !this.recovering))) {
            msg.addInput(GameConfig.Input.Cancel);
            this.retry = 0.7;
            this.recovering = false;
            return { escape: away, suppress: true };
        }
        // Finish an emergency bandage already in progress; never chain
        // ordinary bandages at medium health unless fullRecovery is active.
        if (!recover && !healing) {
            this.home = undefined;
            this.recovering = false;
            return;
        }
        if (!stocked && !healing) {
            this.recovering = false;
            this.home = undefined;
            return;
        }
        this.recovering = true;
        const safe = !threatened && (hidden || distance >= 18 || this.fullRecovery);
        if (
            healing ||
            (safe && this.retry <= 0 && bot.actionType === GameConfig.Action.None)
        ) {
            if (!healing) {
                msg.useItem = "bandage";
                this.retry = 0.55;
            }
            // Move along the safe side of cover while the normal heal speed
            // modifier applies. Do not step out of the cover just to strafe.
            for (const angle of [1.45 * this.turn, -1.45 * this.turn, 0]) {
                const step = v2.add(bot.pos, v2.mul(v2.rotate(away, angle), 1.1));
                if (
                    this.navigation.direct(bot, step) &&
                    (!hidden || this.navigation.isCovered(bot, step, target.pos))
                )
                    return { destination: step, suppress: true };
            }
            return { escape: away, suppress: true };
        }
        if (this.search <= 0) {
            this.search = 0.28;
            if (
                !this.home ||
                !this.navigation.isCovered(bot, this.home, target.pos) ||
                !this.navigation.direct(bot, this.home)
            )
                this.home = this.navigation.findCover(bot, target.pos, true);
        }
        if (this.home && v2.distance(bot.pos, this.home) > 0.6)
            return { destination: this.home, suppress: !visible };
        return { escape: away, suppress: !visible };
    }
}
