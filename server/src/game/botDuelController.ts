import { GameConfig } from "../../../shared/gameConfig";
import { InputMsg } from "../../../shared/net/inputMsg";
import { ObjectType } from "../../../shared/net/objectSerializeFns";
import { collider } from "../../../shared/utils/collider";
import { util } from "../../../shared/utils/util";
import { type Vec2, v2 } from "../../../shared/utils/v2";
import { DuelCombat } from "./botDuelCombat";
import { DuelHardTactics, type HardDecision } from "./botDuelHardTactics";
import { DuelNavigation, inDuelView } from "./botDuelNavigation";
import type { Game } from "./game";
import type { Player } from "./objects/player";

const difficulties = {
    easy: {
        reaction: 0.55,
        error: 0.24,
        lead: 0,
        move: 0.65,
        strafe: 0.26,
        quick: false,
        cycle: false,
        dodge: 0,
        dodgeDelay: 0,
        dodgeDuration: 0,
        dodgeCooldown: 0,
    },
    medium: {
        reaction: 0.24,
        error: 0.11,
        lead: 0.05,
        move: 0.85,
        strafe: 0.64,
        quick: true,
        cycle: false,
        dodge: 0.5,
        dodgeDelay: 0.055,
        dodgeDuration: 0.2,
        dodgeCooldown: 0.82,
    },
    hard: {
        reaction: 0.09,
        error: 0.045,
        lead: 0.09,
        move: 1,
        strafe: 0.88,
        quick: true,
        cycle: true,
        dodge: 0.88,
        dodgeDelay: 0.018,
        dodgeDuration: 0.25,
        dodgeCooldown: 0.48,
    },
};
type Settings = (typeof difficulties)[keyof typeof difficulties];

export class BotDuelController {
    private readonly combat = new DuelCombat();
    private readonly navigation: DuelNavigation;
    private readonly hardTactics: DuelHardTactics;
    private suppressFire = false;
    private round = 0;
    private target?: Player;
    private reaction = 0;
    private aim = v2.create(1, 0);
    private strafeDir = 1;
    private moving = true;
    private strafeTimer = 0;
    private steerTime = 1;
    private move = v2.create(0, 0);
    private edgeAnchor?: Vec2;
    private edgeTime = 0;
    private dodgeDir = v2.create(0, 0);
    private dodgeIn = 0;
    private dodgeFor = 0;
    private dodgeCooldown = 0;

    constructor(private readonly game: Game) {
        this.navigation = new DuelNavigation(game);
        this.hardTactics = new DuelHardTactics(game, this.navigation);
    }

    private clear(bot: Player) {
        bot.shootStart = bot.shootHold = false;
        bot.moveLeft = bot.moveRight = bot.moveUp = bot.moveDown = false;
        bot.touchMoveActive = false;
        bot.touchMoveLen = 0;
        this.target = undefined;
        this.reaction = this.strafeTimer = 0;
        this.steerTime = 1;
        this.edgeAnchor = undefined;
        this.edgeTime = 0;
        this.dodgeIn = this.dodgeFor = this.dodgeCooldown = 0;
        this.move = v2.create(0, 0);
        this.navigation.reset();
        this.hardTactics.reset();
        this.suppressFire = false;
        this.combat.reset();
    }

    // Rechecked at the moment of firing for delayed bursts and charged weapons.
    canFire(bot: Player): boolean {
        const target = this.target;
        if (
            !target ||
            target.disconnected ||
            target.dead ||
            bot.dead ||
            this.game.over ||
            !this.game.started ||
            this.game.roundFrozen ||
            this.game.arenaStartLockTimer > 0 ||
            !util.sameLayer(bot.layer, target.layer)
        )
            return false;
        const offset = v2.sub(target.pos, bot.pos);
        const zoom = Math.min(bot.scopeZoomRadius["4xscope"], bot.zoom);
        if (
            !inDuelView(offset, zoom, bot.portrait) ||
            !inDuelView(offset, target.zoom, target.portrait)
        )
            return false;
        for (const obj of this.game.grid.intersectLineSegment(bot.pos, target.pos)) {
            if (
                obj.__type === ObjectType.Obstacle &&
                !obj.dead &&
                obj.collidable &&
                util.sameLayer(obj.layer, bot.layer) &&
                obj.height >= GameConfig.bullet.height &&
                collider.intersectSegment(obj.collider, bot.pos, target.pos)
            )
                return false;
        }
        return true;
    }

    canDischarge(bot: Player): boolean {
        return !this.suppressFire && this.canFire(bot);
    }

    // Roll once per real weapon discharge, not per update tick. 85% of
    // Hard shots use the normal aim; the rest intentionally drift off target.
    // Weapon spread, cover and movement still determine actual hits.
    shotDirection(bot: Player, direction: Vec2): Vec2 {
        if (
            this.game.miniGame !== "bot_duel_hard" ||
            !this.target ||
            Math.random() < 0.85
        )
            return direction;
        const distance = v2.distance(bot.pos, this.target.pos);
        const amount = Math.min(
            1.3,
            Math.max(0.19, (this.target.rad + 1.5) / Math.max(1, distance)),
        );
        return v2.rotate(direction, amount * (Math.random() < 0.5 ? -1 : 1));
    }

    private updateDodge(
        bot: Player,
        target: Player,
        settings: Settings,
        dt: number,
        visible: boolean,
    ) {
        if (!settings.dodge) return false;
        this.dodgeCooldown -= dt;
        if (this.dodgeFor > 0) {
            if (this.dodgeIn > 0) {
                this.dodgeIn -= dt;
                if (this.dodgeIn > 0) return false;
                this.steerTime = 1;
            }
            this.dodgeFor -= dt;
            if (this.dodgeFor <= 0) this.steerTime = 1;
            return this.dodgeFor > 0;
        }
        if (!visible || this.dodgeCooldown > 0) return false;
        this.dodgeCooldown = 0.025;
        // Only react to a live shot heading toward the bot. No input prediction.
        for (const shot of this.game.bulletBarn.bullets) {
            if (
                !shot.active ||
                !shot.alive ||
                shot.playerId !== target.__id ||
                !util.sameLayer(shot.layer, bot.layer)
            )
                continue;
            const delta = v2.sub(bot.pos, shot.pos);
            const along = v2.dot(delta, shot.dir);
            if (
                along <= 0 ||
                along > shot.speed * 0.33 ||
                along > shot.distance - shot.distanceTraveled + bot.rad
            )
                continue;
            const normal = v2.perp(shot.dir);
            const miss = v2.dot(delta, normal);
            if (Math.abs(miss) > bot.rad + 0.82) continue;
            this.dodgeCooldown = settings.dodgeCooldown;
            if (Math.random() < settings.dodge) {
                const side = Math.abs(miss) > 0.12 ? Math.sign(miss) : this.strafeDir;
                this.dodgeDir = v2.mul(normal, side);
                this.dodgeIn = settings.dodgeDelay;
                this.dodgeFor = settings.dodgeDuration;
            }
            break;
        }
        return false;
    }

    private edgePressure(target: Player, dt: number) {
        const p = target.pos;
        const map = this.game.map;
        const edge = Math.min(p.x, p.y, map.width - p.x, map.height - p.y);
        if (edge > map.shoreInset + 18) {
            this.edgeAnchor = undefined;
            this.edgeTime = 0;
            return false;
        }
        if (!this.edgeAnchor || v2.distance(p, this.edgeAnchor) > 5) {
            this.edgeAnchor = v2.copy(p);
            this.edgeTime = 0;
        } else {
            this.edgeTime += dt;
        }
        return this.edgeTime >= 2;
    }

    update(dt: number) {
        const players = this.game.playerBarn.players;
        const bot = players.find((p) => p.practiceBot);
        if (!bot) return;
        const target = players.find(
            (p) => !p.practiceBot && !p.disconnected && !p.spectatorOnly,
        );
        if (this.round !== this.game.deathmatchRoundManager.roundNumber) {
            this.clear(bot);
            this.round = this.game.deathmatchRoundManager.roundNumber;
        }
        if (
            !target ||
            target.dead ||
            bot.dead ||
            this.game.over ||
            !this.game.started ||
            this.game.roundFrozen ||
            this.game.arenaStartLockTimer > 0 ||
            bot.awaitingSelection ||
            target.awaitingSelection
        ) {
            if (this.target) this.clear(bot);
            return;
        }
        this.target = target;
        const settings =
            this.game.miniGame === "bot_duel_hard"
                ? difficulties.hard
                : this.game.miniGame === "bot_duel_medium"
                  ? difficulties.medium
                  : difficulties.easy;
        const offset = v2.sub(target.pos, bot.pos);
        const distance = v2.length(offset);
        const toward = v2.normalizeSafe(offset);
        const visible = this.canFire(bot);
        const msg = new InputMsg();
        this.reaction -= dt;
        this.strafeTimer -= dt;
        if (this.strafeTimer <= 0) {
            this.strafeTimer = 0.65 + Math.random() * 1.05;
            this.strafeDir *= -1;
        }
        if (this.reaction <= 0) {
            this.reaction = settings.reaction;
            this.moving = Math.random() < settings.move;
            const lead = visible
                ? v2.mul(target.moveVel, settings.lead)
                : v2.create(0, 0);
            this.aim = v2.rotate(
                v2.normalizeSafe(v2.add(offset, lead)),
                (Math.random() * 2 - 1) * settings.error,
            );
        }
        msg.toMouseDir = this.aim;
        msg.toMouseLen = Math.min(distance, bot.scopeZoomRadius["4xscope"]);
        const tactic: HardDecision =
            this.game.miniGame === "bot_duel_hard"
                ? this.hardTactics.update(bot, target, msg, dt, visible)
                : { suppress: false };
        this.suppressFire = tactic.suppress;
        // Do not let weapon switches or reload requests interrupt a bandage.
        if (!tactic.suppress) {
            this.combat.update(
                bot,
                msg,
                dt,
                visible,
                v2.dot(this.aim, toward) > 0.84,
                distance,
                settings.quick,
                settings.cycle,
            );
        }

        const dodge = this.updateDodge(bot, target, settings, dt, visible);
        const pressure = this.edgePressure(target, dt);
        this.steerTime += dt;
        if (this.steerTime >= 1 / 15) {
            const range = !this.combat.hasGun
                ? 2
                : pressure
                  ? 7
                  : bot.isReloading()
                    ? 16
                    : 12;
            const approach =
                !visible || distance > range + 2 ? 1 : distance < range - 2 ? -0.84 : 0;
            const lateral =
                visible && this.combat.hasGun
                    ? settings.strafe *
                      this.strafeDir *
                      (pressure && approach > 0 ? 0.58 : 1)
                    : 0;
            const desired =
                tactic.escape ??
                (tactic.hold
                    ? v2.create(0, 0)
                    : dodge
                      ? this.dodgeDir
                      : tactic.destination
                        ? v2.sub(tactic.destination, bot.pos)
                        : v2.add(
                              v2.mul(toward, approach),
                              v2.mul(v2.perp(toward), lateral),
                          ));
            const active =
                !!tactic.escape ||
                (!tactic.hold &&
                    (!!tactic.destination ||
                        dodge ||
                        !visible ||
                        this.moving ||
                        pressure ||
                        bot.isReloading()));
            this.move = tactic.escape
                ? this.navigation.flee(bot, tactic.escape)
                : active && v2.lengthSqr(desired) > 0.001
                  ? this.navigation.move(
                        bot,
                        tactic.destination ?? target.pos,
                        desired,
                        !tactic.escape &&
                            !dodge &&
                            (!!tactic.destination || !visible || approach > 0),
                        this.strafeDir,
                        Math.min(this.steerTime, 0.13),
                    )
                  : v2.create(0, 0);
            this.steerTime = 0;
        }
        if (tactic.hold && !tactic.escape) this.move = v2.create(0, 0);
        msg.touchMoveActive = v2.lengthSqr(this.move) > 0;
        msg.touchMoveDir = msg.touchMoveActive ? this.move : v2.create(1, 0);
        msg.touchMoveLen = msg.touchMoveActive ? 255 : 0;
        bot.handleInput(msg);
    }
}
