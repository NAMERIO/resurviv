import { GameConfig } from "../../../shared/gameConfig";
import { InputMsg } from "../../../shared/net/inputMsg";
import { ObjectType } from "../../../shared/net/objectSerializeFns";
import { collider } from "../../../shared/utils/collider";
import { util } from "../../../shared/utils/util";
import { type Vec2, v2 } from "../../../shared/utils/v2";
import { DuelCombat } from "./botDuelCombat";
import { DuelHardTactics, type HardDecision } from "./botDuelHardTactics";
import { DuelNavigation, inDuelView } from "./botDuelNavigation";
import { DuelPosition } from "./botDuelPosition";
import type { Game } from "./game";
import type { Player } from "./objects/player";

const difficulties = {
    easy: {
        reaction: 0.4,
        reactionJitter: 0.2,
        error: 0.24,
        lead: 0,
        move: 0.97,
        strafe: 0.46,
        quick: false,
        cycle: false,
        dodge: 0,
        dodgeDelay: 0,
        dodgeDuration: 0,
        dodgeCooldown: 0,
        aimChance: 0.5,
        healBelow: 0.4,
    },
    medium: {
        reaction: 0.25,
        reactionJitter: 0.15,
        error: 0.11,
        lead: 0.05,
        move: 0.85,
        strafe: 0.64,
        quick: true,
        cycle: false,
        dodge: 0.5,
        dodgeDelay: 0.09,
        dodgeDuration: 0.2,
        dodgeCooldown: 0.9,
        aimChance: 0.65,
        healBelow: 0.5,
    },
    hard: {
        reaction: 0.15,
        reactionJitter: 0.1,
        error: 0.11,
        lead: 0.05,
        move: 1,
        strafe: 0.82,
        quick: true,
        cycle: true,
        dodge: 0.74,
        dodgeDelay: 0.032,
        dodgeDuration: 0.23,
        dodgeCooldown: 0.59,
        aimChance: 0.75,
        healBelow: 0.5,
    },
    toxic: {
        reaction: 0.1,
        reactionJitter: 0.08,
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
        aimChance: 0.85,
        healBelow: 0,
    },
};
type Settings = (typeof difficulties)[keyof typeof difficulties];

export class BotDuelController {
    private readonly combat = new DuelCombat();
    private readonly navigation: DuelNavigation;
    private readonly hardTactics: DuelHardTactics;
    private position: DuelPosition;
    private mobile = v2.create(0, 0);
    private spin = 0;
    private treeShot = false;
    private flickFor = 0;
    private flickCooldown = 1;
    private flickAngle = 0;
    private spinFor = 0;
    private spinCooldown = 0;
    private suppressFire = false;
    private round = 0;
    private target?: Player;
    private reaction = 0;
    private aim = v2.create(1, 0);
    private strafeDir = 1;
    private moving = true;
    private strafeTimer = 0;
    private steerTime = 1;
    private swimming = false;
    private move = v2.create(0, 0);
    private edgeAnchor?: Vec2;
    private edgeTime = 0;
    private dodgeDir = v2.create(0, 0);
    private dodgeIn = 0;
    private dodgeFor = 0;
    private dodgeCooldown = 0;

    constructor(private readonly game: Game) {
        this.navigation = new DuelNavigation(game);
        this.position = new DuelPosition(game, this.navigation);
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
        this.swimming = false;
        this.navigation.reset();
        this.position = new DuelPosition(this.game, this.navigation);
        this.mobile = v2.create(0, 0);
        this.spin = 0;
        this.flickFor = 0;
        this.flickCooldown = 1;
        this.flickAngle = 0;
        this.spinFor = this.spinCooldown = 0;
        this.hardTactics.reset();
        this.suppressFire = false;
        this.combat.reset();
    }

    // Rechecked at the moment of firing for delayed bursts and charged weapons.
    canFire(bot: Player): boolean {
        this.treeShot = false;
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
            ) {
                if (
                    this.game.miniGame === "bot_duel_toxic" &&
                    obj.type.startsWith("tree") &&
                    bot.health >= 60
                ) {
                    this.treeShot = true;
                    continue;
                }
                this.treeShot = false;
                return false;
            }
        }
        return true;
    }

    canDischarge(bot: Player): boolean {
        if (this.suppressFire) return false;
        const mine = this.position.mine;
        if (!mine) return this.canFire(bot);
        return (
            !!this.target &&
            !this.target.dead &&
            !this.target.disconnected &&
            !bot.dead &&
            this.game.started &&
            !this.game.over &&
            !this.game.roundFrozen &&
            this.game.arenaStartLockTimer <= 0 &&
            this.position.validMine(bot, mine) &&
            v2.distance(bot.pos, mine.pos) >= 15 &&
            !this.navigation.isCovered(bot, bot.pos, mine.pos)
        );
    }

    // One roll per discharge. Normal spread still applies.
    shotDirection(bot: Player, direction: Vec2): Vec2 {
        if (this.position.mine)
            return v2.normalizeSafe(v2.sub(this.position.mine.pos, bot.pos));
        this.position.fired();
        const aim = this.settings().aimChance;
        if (!this.target || Math.random() < aim) return direction;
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
        let soonest = Infinity;
        let evade: Vec2 | undefined;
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
            const arrival = along / shot.speed;
            if (arrival >= soonest) continue;
            soonest = arrival;
            const side = Math.abs(miss) > 0.12 ? Math.sign(miss) : this.strafeDir;
            evade = v2.mul(normal, side);
        }
        if (!evade) return false;
        this.dodgeCooldown = settings.dodgeCooldown;
        if (Math.random() < settings.dodge) {
            // Keep the preferred side if a diagonal sidestep clears the bank.
            for (const angle of [0, 0.6, -0.6, Math.PI, Math.PI + 0.6, Math.PI - 0.6]) {
                const dir = v2.rotate(evade, angle);
                if (!this.navigation.direct(bot, v2.add(bot.pos, v2.mul(dir, 3.4))))
                    continue;
                this.dodgeDir = dir;
                this.dodgeIn = settings.dodgeDelay;
                this.dodgeFor = settings.dodgeDuration;
                break;
            }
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

    private settings(): Settings {
        switch (this.game.miniGame) {
            case "bot_duel_toxic":
                return difficulties.toxic;
            case "bot_duel_hard":
                return difficulties.hard;
            case "bot_duel_medium":
                return difficulties.medium;
            default:
                return difficulties.easy;
        }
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
        const toxic = this.game.miniGame === "bot_duel_toxic";
        const advanced = toxic || this.game.miniGame === "bot_duel_hard";
        const settings = this.settings();
        const offset = v2.sub(target.pos, bot.pos);
        const distance = v2.length(offset);
        const toward = v2.normalizeSafe(offset);
        const line = this.canFire(bot);
        const visible = line && !this.treeShot;
        const msg = new InputMsg();
        this.reaction -= dt;
        this.strafeTimer -= dt;
        if (this.strafeTimer <= 0) {
            this.strafeTimer =
                settings === difficulties.medium
                    ? 1.1
                    : advanced
                      ? 0.3 + Math.random() * 1.25
                      : 0.95 + Math.random() * 1.2;
            this.strafeDir *= -1;
        }
        if (this.reaction <= 0) {
            this.reaction = settings.reaction + Math.random() * settings.reactionJitter;
            this.moving = Math.random() < settings.move;
            const lead = visible
                ? v2.mul(target.moveVel, settings.lead)
                : v2.create(0, 0);
            this.aim = v2.rotate(
                v2.normalizeSafe(v2.add(offset, lead)),
                (Math.random() * 2 - 1) * settings.error,
            );
        }
        msg.toMouseDir = this.treeShot ? toward : this.aim;
        msg.toMouseLen = Math.min(distance, bot.scopeZoomRadius["4xscope"]);
        const recovery = this.hardTactics.update(bot, target, msg, dt, visible);
        const hazard = this.position.mines(bot, dt, target);
        const mine = recovery?.suppress ? undefined : hazard;
        if (!mine) this.position.mine = undefined;
        const exit = this.navigation.containerExit(bot);
        const positioning = advanced
            ? this.position.position(
                  bot,
                  target,
                  dt,
                  visible,
                  toxic,
                  !!(mine || recovery || exit),
              )
            : undefined;
        // A container exit overrides stationary holds. Continue to respect
        // actual grenade/mine avoidance and heal suppression.
        const tactic: HardDecision = exit
            ? { destination: exit, suppress: !!recovery?.suppress }
            : (mine ?? recovery ?? positioning ?? { suppress: false });
        this.suppressFire = tactic.suppress;
        const clearing = this.position.mine;
        if (!tactic.suppress) {
            if (clearing) {
                msg.toMouseDir = v2.normalizeSafe(v2.sub(clearing.pos, bot.pos));
                msg.toMouseLen = v2.distance(bot.pos, clearing.pos);
            }
            this.combat.update(
                bot,
                msg,
                dt,
                line || !!clearing,
                !!clearing || this.treeShot || v2.dot(this.aim, toward) > 0.84,
                clearing ? msg.toMouseLen : distance,
                settings.quick,
                settings.cycle,
                toxic || !!clearing,
            );
        }
        if (toxic && visible && !bot.isReloading() && !bot.reloadAgain && !clearing)
            msg.toMouseDir = this.aim;
        if (toxic) {
            const idle =
                !recovery &&
                !exit &&
                !mine &&
                !positioning &&
                !visible &&
                !msg.shootStart &&
                !msg.shootHold &&
                !bot.weaponManager.bursts.length &&
                bot.isReloading();
            this.spinCooldown = Math.max(0, this.spinCooldown - dt);
            if (!idle) this.spinFor = 0;
            else if (this.spinCooldown <= 0) {
                this.spinCooldown = 3;
                this.spinFor = 0.65;
                this.spin = Math.atan2(bot.dir.y, bot.dir.x);
            }
            if (this.spinFor > 0) {
                this.spinFor = Math.max(0, this.spinFor - dt);
                this.spin += dt * 2 * Math.PI * 1.35;
                msg.toMouseDir = v2.rotate(v2.create(1, 0), this.spin);
            }
            // Short aim flicks only in safe weapon cooldowns, not while
            // aiming to take a shot or healing.
            this.flickCooldown -= dt;
            this.flickFor = Math.max(0, this.flickFor - dt);
            const canFlick =
                visible &&
                !tactic.suppress &&
                !clearing &&
                !msg.shootStart &&
                !msg.shootHold &&
                !bot.weaponManager.bursts.length &&
                bot.actionType === GameConfig.Action.None &&
                bot.weapons[bot.curWeapIdx].cooldown > 0.14;
            if (!canFlick) this.flickFor = 0;
            else if (this.flickCooldown <= 0) {
                this.flickCooldown = 2.5 + Math.random() * 2;
                this.flickFor = 0.065;
                this.flickAngle =
                    (0.3 + Math.random() * 0.4) * (Math.random() < 0.5 ? -1 : 1);
            }
            if (this.flickFor > 0) msg.toMouseDir = v2.rotate(this.aim, this.flickAngle);
        }
        const dodge =
            !exit &&
            !recovery &&
            !positioning?.destination &&
            this.updateDodge(bot, target, settings, dt, visible);
        const pressure = !advanced && this.edgePressure(target, dt);
        this.steerTime += dt;
        if (this.steerTime >= 1 / 15) {
            const range = toxic
                ? bot.isReloading()
                    ? 14
                    : 9
                : !this.combat.hasGun
                  ? 2
                  : pressure
                    ? 7
                    : bot.isReloading()
                      ? 16
                      : 12;
            const approach = toxic
                ? bot.health < 60 && target.health > bot.health && distance < range + 3
                    ? -0.8
                    : !visible || distance > range + 1
                      ? 1
                      : distance < range - 2
                        ? -0.65
                        : 0.25
                : advanced && !visible && distance < 18
                  ? -0.25
                  : !visible || distance > range + 2
                    ? 1
                    : distance < range - 2
                      ? -0.84
                      : 0;
            const lateral =
                (visible || advanced) && this.combat.hasGun
                    ? settings.strafe *
                      this.strafeDir *
                      (toxic && approach > 0 ? 0.6 : pressure && approach > 0 ? 0.58 : 1)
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
                        toxic ||
                        this.moving ||
                        pressure ||
                        bot.isReloading()));
            const exit = this.navigation.shoreExit(bot);
            this.swimming = !!exit;
            this.move =
                exit ??
                (tactic.escape
                    ? this.navigation.flee(bot, tactic.escape)
                    : tactic.destination &&
                        !dodge &&
                        this.navigation.direct(bot, tactic.destination)
                      ? v2.normalizeSafe(desired)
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
                        : v2.create(0, 0));
            // When a destination has been reached or a route is blocked,
            // pick a free direction unless explicitly waiting for a peek.
            if (toxic && active && !tactic.hold && v2.lengthSqr(this.move) < 0.001) {
                this.move = this.navigation.flee(
                    bot,
                    v2.mul(v2.perp(toward), this.strafeDir),
                );
            }
            this.steerTime = 0;
        }
        if (tactic.hold && !tactic.escape && !this.swimming) this.move = v2.create(0, 0);
        msg.touchMoveActive = v2.lengthSqr(this.move) > 0;
        msg.touchMoveDir = msg.touchMoveActive ? this.move : v2.create(1, 0);
        msg.touchMoveLen = msg.touchMoveActive ? 255 : 0;
        if (this.swimming) this.mobile = v2.copy(this.move);
        if (settings === difficulties.easy && !mine && !this.swimming) {
            this.mobile = v2.add(
                this.mobile,
                v2.mul(v2.sub(this.move, this.mobile), 1 - Math.exp(-dt * 7)),
            );
            const speed = v2.length(this.mobile);
            msg.touchMoveActive = speed > 0.07;
            msg.touchMoveLen = msg.touchMoveActive
                ? Math.min(255, Math.round(255 * speed))
                : 0;
            if (msg.touchMoveActive) {
                msg.touchMoveDir = v2.normalizeSafe(this.mobile);
                if (
                    !msg.shootStart &&
                    !msg.shootHold &&
                    !bot.weaponManager.bursts.length
                ) {
                    msg.toMouseDir = msg.touchMoveDir;
                }
            }
        }
        // Recheck the actual input after mobile smoothing, between steering ticks.
        if (msg.touchMoveActive && !this.game.map.isOnWater(bot.pos, bot.layer)) {
            const ahead = v2.add(bot.pos, v2.mul(msg.touchMoveDir, 0.55));
            if (this.game.map.isOnWater(ahead, bot.layer)) {
                msg.touchMoveActive = false;
                msg.touchMoveLen = 0;
                this.mobile = v2.create(0, 0);
                this.steerTime = 1;
            }
        }
        bot.handleInput(msg);
    }
}
