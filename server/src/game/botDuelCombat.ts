import { GameObjectDefs } from "../../../shared/defs/gameObjectDefs";
import type { GunDef } from "../../../shared/defs/gameObjects/gunDefs";
import { GameConfig, WeaponSlot } from "../../../shared/gameConfig";
import type { InputMsg } from "../../../shared/net/inputMsg";
import { v2 } from "../../../shared/utils/v2";
import type { Player } from "./objects/player";

const { Primary, Secondary, Melee } = WeaponSlot;
const cycleGuns = new Set(["spas12", "mosin", "m870", "mp220", "sv98", "awc"]);

function usableGun(bot: Player, slot: number): GunDef | undefined {
    const weapon = bot.weapons[slot];
    const def = GameObjectDefs[weapon.type];
    if (def?.type !== "gun") return;
    if (
        weapon.ammo > 0 ||
        bot.weaponManager.isInfinite(def) ||
        (bot.invManager.isValid(def.ammo) && bot.invManager.has(def.ammo))
    )
        return def;
}

function equip(msg: InputMsg, slot: number) {
    msg.addInput(
        slot === Primary
            ? GameConfig.Input.EquipPrimary
            : slot === Secondary
              ? GameConfig.Input.EquipSecondary
              : GameConfig.Input.EquipMelee,
    );
}

export class DuelCombat {
    private watchedSlot = -1;
    private loaded = 0;
    private returnSlot = -1;
    private returnDelay = 0;
    private refillOther = false;
    private preferCycle = false;
    private mosinCycleCooldown = 0;
    private reloadTime = 0;
    private turnDuration = 0;
    private turnSide = 1;
    private turnStart = v2.create(1, 0);
    hasGun = false;

    reset() {
        this.watchedSlot = this.returnSlot = -1;
        this.refillOther = false;
        this.returnDelay = this.reloadTime = 0;
        this.preferCycle = this.hasGun = false;
        this.mosinCycleCooldown = 0;
    }

    private turn(bot: Player, msg: InputMsg, dt: number) {
        if (!this.reloadTime) {
            this.turnStart = v2.copy(bot.dir);
            this.turnSide = Math.random() < 0.5 ? 1 : -1;
            this.turnDuration = Math.min(1.15, Math.max(0.45, bot.action.duration));
        }
        this.reloadTime += dt;
        // One small flourish per reload, even for multiple single-shell actions.
        if (this.reloadTime < this.turnDuration) {
            const t = this.reloadTime / this.turnDuration;
            const eased = t * t * (3 - 2 * t);
            msg.toMouseDir = v2.rotate(
                this.turnStart,
                this.turnSide * Math.PI * 2 * eased,
            );
        }
    }

    update(
        bot: Player,
        msg: InputMsg,
        dt: number,
        visible: boolean,
        linedUp: boolean,
        distance: number,
        quick: boolean,
        cycle: boolean,
        defensiveOnly = false,
        hesitate = false,
    ) {
        this.mosinCycleCooldown = Math.max(0, this.mosinCycleCooldown - dt);
        const primary = usableGun(bot, Primary);
        const secondary = usableGun(bot, Secondary);
        this.hasGun = !!(primary || secondary);
        const slot = bot.curWeapIdx;
        const active = bot.weapons[slot];
        const def =
            slot === Primary ? primary : slot === Secondary ? secondary : undefined;
        const other = slot === Primary ? Secondary : Primary;
        const spare = other === Primary ? primary : secondary;
        const otherLoaded = !!spare && bot.weapons[other].ammo > 0;

        // Do not interrupt a real reload or cut a burst short.
        if (bot.isReloading() || bot.reloadAgain) {
            this.watchedSlot = this.returnSlot = -1;
            if (quick && spare && !otherLoaded) this.refillOther = true;
            if (!defensiveOnly) this.turn(bot, msg, dt);
            return;
        }
        this.reloadTime = 0;
        if (bot.weaponManager.bursts.length) return;

        // Choose a follow-up only when the previous shot actually consumed ammo.
        const fired = slot === this.watchedSlot && active.ammo < this.loaded;
        this.watchedSlot = -1;
        // Keep both guns in use after either magazine runs out. If both were
        // empty, take one shot after the first reload before refilling the spare.
        if (
            quick &&
            def &&
            spare &&
            !otherLoaded &&
            active.ammo > 0 &&
            (!visible || (this.refillOther && fired))
        ) {
            this.refillOther = false;
            equip(msg, other);
            return;
        }
        if (fired && visible && quick) {
            const canCycle =
                cycle &&
                active.ammo > 0 &&
                cycleGuns.has(active.type) &&
                (active.type !== "mosin" || this.mosinCycleCooldown <= 0) &&
                !!bot.weapons[Melee].type;
            // Hard opens with a gun swap and mixes in melee returns on supported guns.
            if (canCycle && (this.preferCycle || !otherLoaded)) {
                this.returnSlot = slot;
                this.returnDelay = active.type === "mosin" ? 0.72 : 0.065;
                if (active.type === "mosin") this.mosinCycleCooldown = 8;
                this.preferCycle = false;
                equip(msg, Melee);
                return;
            }
            if (otherLoaded) {
                this.preferCycle = true;
                equip(msg, other);
                return;
            }
        }

        if (this.returnSlot >= 0) {
            if (slot === Melee) {
                this.returnDelay -= dt;
                if (this.returnDelay > 0) return;
                equip(msg, this.returnSlot);
                this.returnSlot = -1;
                return;
            }
            // A refused switch cannot leave the bot waiting forever.
            this.returnSlot = -1;
        }
        if (!def) {
            if (defensiveOnly && !primary && !secondary) return;
            const desired = primary ? Primary : secondary ? Secondary : Melee;
            if (slot !== desired) {
                equip(msg, desired);
            } else if (
                !defensiveOnly &&
                visible &&
                linedUp &&
                distance < 3.5 &&
                active.cooldown <= 0
            ) {
                msg.shootStart = msg.shootHold = true;
            }
            return;
        }

        if (active.ammo <= 0) {
            if (bot.actionType === GameConfig.Action.None)
                msg.addInput(GameConfig.Input.Reload);
            return;
        }
        if (
            !visible ||
            !linedUp ||
            hesitate ||
            active.cooldown > 0 ||
            bot.actionType !== GameConfig.Action.None
        )
            return;
        if (def.fireMode === "blaster") {
            msg.shootHold =
                bot.weaponManager.loadingBlasterCharge < (def.loadTime ?? 1.5);
        } else {
            msg.shootStart = msg.shootHold = true;
        }
        this.watchedSlot = slot;
        this.loaded = active.ammo;
    }
}
