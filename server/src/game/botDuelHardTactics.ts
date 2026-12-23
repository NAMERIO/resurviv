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

// Only used by the single-player Hard training opponent.
export class DuelHardTactics {
    private cover?: Vec2;
    private coverTime = 0;
    private cooldown = 3 + Math.random() * 3;
    private dangerCheck = 0;
    private escape?: Vec2;
    private healCooldown = 0;
    private taunted = false;
    private wasLow = false;
    constructor(
        private readonly game: Game,
        private readonly navigation: DuelNavigation,
    ) {}

    reset() {
        this.cover = this.escape = undefined;
        this.coverTime = this.dangerCheck = this.healCooldown = 0;
        this.cooldown = 3 + Math.random() * 3;
        this.taunted = false;
        this.wasLow = false;
    }

    private grenadeEscape(bot: Player): Vec2 | undefined {
        let worst = 0;
        let escape: Vec2 | undefined;
        for (const projectile of this.game.projectileBarn.projectiles) {
            if (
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
    ): HardDecision {
        this.cooldown -= dt;
        this.healCooldown -= dt;
        if (this.cover) this.coverTime -= dt;
        this.dangerCheck -= dt;

        if (
            visible &&
            !this.taunted &&
            target.health > 0 &&
            target.health <= target.maxHealth * 0.25
        ) {
            this.game.playerBarn.addEmote("emote_pooface", bot.__id);
            this.taunted = true;
        }

        if (this.dangerCheck <= 0) {
            this.dangerCheck = 0.085;
            this.escape = this.grenadeEscape(bot);
        }
        const healing =
            bot.actionType === GameConfig.Action.UseItem && bot.actionItem === "bandage";
        if (this.escape) {
            // A visible explosive takes priority over cover or healing.
            if (healing) msg.addInput(GameConfig.Input.Cancel);
            this.cover = undefined;
            this.cooldown = Math.max(this.cooldown, 1.5);
            return { escape: this.escape, suppress: true };
        }
        const low = bot.health <= bot.maxHealth * 0.35;
        const newlyLow = low && !this.wasLow;
        this.wasLow = low;
        const injured = bot.health <= bot.maxHealth - 15;
        const targetHealing =
            visible &&
            target.actionType === GameConfig.Action.UseItem &&
            GameObjectDefs[target.actionItem]?.type === "heal";
        if (healing) {
            // Normal item duration applies. Cancel if the opponent comes too close
            // or stops healing while the bot is exposed.
            if (visible && (!targetHealing || v2.distance(bot.pos, target.pos) < 5)) {
                msg.addInput(GameConfig.Input.Cancel);
                this.healCooldown = 1;
            } else {
                return { hold: true, suppress: true };
            }
        }
        if (this.cover) {
            const nearCover = v2.distance(bot.pos, this.cover) < 1.15;
            const stillCovered = this.navigation.isCovered(bot, this.cover, target.pos);
            if (this.coverTime <= 0 || !stillCovered) {
                this.cover = undefined;
                this.cooldown = 4 + Math.random() * 4;
            } else if (nearCover && !visible) {
                if (
                    low &&
                    injured &&
                    this.healCooldown <= 0 &&
                    bot.invManager.has("bandage")
                ) {
                    msg.useItem = "bandage";
                    this.healCooldown = 3.5;
                    this.coverTime = Math.max(this.coverTime, 3.2);
                }
                return { hold: true, suppress: true };
            } else {
                return { destination: this.cover, suppress: !visible };
            }
        }

        // If the opponent is occupied, use one regular bandage when it will help.
        if (
            targetHealing &&
            injured &&
            this.healCooldown <= 0 &&
            v2.distance(bot.pos, target.pos) >= 6 &&
            bot.invManager.has("bandage")
        ) {
            msg.useItem = "bandage";
            this.healCooldown = 3.5;
            return { hold: true, suppress: true };
        }

        // Occasionally disengage; retreat sooner at low HP, but never camp
        // forever. If there is no reachable cover the normal movement continues.
        if (visible && (newlyLow || this.cooldown <= 0 || (low && this.cooldown <= 2))) {
            this.cooldown = 4 + Math.random() * 4;
            this.cover = this.navigation.findCover(bot, target.pos);
            if (this.cover) {
                this.coverTime = low ? 3 : 2;
                return { destination: this.cover, suppress: false };
            }
        }
        return { suppress: msg.inputs.includes(GameConfig.Input.Cancel) };
    }
}
