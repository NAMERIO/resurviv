import { ChargedPunchConfig } from "../../../shared/deathmatch/colorTiles";
import { AmongUsRoleDefs } from "../../../shared/defs/amongUsRoleDefs";
import { GameObjectDefs } from "../../../shared/defs/gameObjectDefs";
import { DamageStreakProperties } from "../../../shared/defs/gameObjects/damageStreakDefs";
import type { GunDef } from "../../../shared/defs/gameObjects/gunDefs";
import type { MeleeDef } from "../../../shared/defs/gameObjects/meleeDefs";
import { PerkProperties } from "../../../shared/defs/gameObjects/perkDefs";
import {
    type ThrowableDef,
    ThrowableDefs,
} from "../../../shared/defs/gameObjects/throwableDefs";
import { MapObjectDefs } from "../../../shared/defs/mapObjectDefs";
import type { ObstacleDef } from "../../../shared/defs/mapObjectsTyping";
import { NpcDefs } from "../../../shared/defs/npcDefs";
import { GameConfig, type InventoryItem, WeaponSlot } from "../../../shared/gameConfig";
import * as net from "../../../shared/net/net";
import { ObjectType } from "../../../shared/net/objectSerializeFns";
import { coldet } from "../../../shared/utils/coldet";
import { collider } from "../../../shared/utils/collider";
import { collisionHelpers } from "../../../shared/utils/collisionHelpers";
import { math } from "../../../shared/utils/math";
import { assert, util } from "../../../shared/utils/util";
import { type Vec2, v2 } from "../../../shared/utils/v2";
import type { BulletParams } from "../game/objects/bullet";
import type { GameObject } from "../game/objects/gameObject";
import type { Player } from "../game/objects/player";
import type { Obstacle } from "./objects/obstacle";
import type { Projectile } from "./objects/projectile";
import { isAmongUsMiniGame, isHideAndSeekHider } from "./privateLobbyMiniGames";

/**
 * List of throwables to cycle based on the definition `inventoryOrder`
 */
export const throwableList = Object.keys(ThrowableDefs).filter((a) => {
    const def = ThrowableDefs[a];
    // Trying to pickup a throwable that has no `handImg` will crash the client
    // so filter them out
    return "handImg" in def && "equip" in def.handImg!;
});

function isFistSkin(type: string): boolean {
    const def = GameObjectDefs[type] as MeleeDef | undefined;
    return def?.type === "melee" && !!def.handSprites && !def.webShooter && !def.clawDash;
}

function isRenderablePropObstacle(def: ObstacleDef): boolean {
    return !!def.img.sprite && def.img.sprite !== "none";
}

throwableList.sort((a, b) => {
    const aDef = ThrowableDefs[a];
    const bDef = ThrowableDefs[b];
    return aDef.inventoryOrder - bDef.inventoryOrder;
});

export class WeaponManager {
    player: Player;

    private _curWeapIdx = 2;

    private wasHolding: boolean = false;

    loadingBlasterCharge = 0;
    punchCharging = false;
    punchCharge = 0;
    private punchPower = 0;
    lastWeaponIdx = 0;
    meleeAnimCooldown = 0;
    clawSwingTime = -1;
    clawHitIds = new Set<number>();

    get curWeapIdx(): number {
        return this._curWeapIdx;
    }

    weapons: Array<{
        type: string;
        ammo: number;
        cooldown: number;
        recoilTime: number;
    }> = [];

    scheduledReload = false;

    bursts: number[] = [];
    offHand = false;

    meleeAttacks: number[] = [];

    cookingThrowable = false;
    autoThrowFast = false;
    autoShootFast = false;
    autoPunchFast = false;
    cookTicker = 0;

    get activeWeapon(): string {
        return this.weapons[this.curWeapIdx].type;
    }

    constructor(player: Player) {
        this.player = player;

        for (let i = 0; i < WeaponSlot.Count; i++) {
            this.weapons.push({
                type: GameConfig.WeaponType[i] === "melee" ? "fists" : "",
                ammo: 0,
                cooldown: 0,
                recoilTime: Infinity,
            });
        }
    }

    /**
     *
     * @param idx index being swapped to
     * @param cancelAction cancels current action if true
     * @param shouldReload will attempt automatic reload at 0 ammo if true
     * @param changeCooldown Weather to change the weapons cooldown, used by SwapWeapSlots to keep them the same
     * @returns
     */
    setCurWeapIndex(
        idx: number,
        cancelAction = true,
        cancelSlowdown = true,
        forceSwitch = false,
        changeCooldown = true,
    ): void {
        // if current slot is invalid and next too, switch to melee
        if (!this.activeWeapon && !this.weapons[idx].type) {
            idx = WeaponSlot.Melee;

            if (!this.weapons[idx].type) {
                this.weapons[idx].type = "fists";
                this.weapons[idx].cooldown = 0;
            }
            forceSwitch = true;
        }

        if (idx === this._curWeapIdx) return;
        if (this.weapons[idx].type === "") return;

        const curWeaponDef = GameObjectDefs[this.activeWeapon] as
            | GunDef
            | MeleeDef
            | ThrowableDef;

        if (
            curWeaponDef?.type === "gun" &&
            curWeaponDef.fireMode === "burst" &&
            !curWeaponDef.switchCancelsBurst &&
            this.bursts.length &&
            !forceSwitch
        )
            return;

        this.player.cancelAnim();

        if (cancelSlowdown) {
            this.player.shotSlowdownTimer = 0;
        }
        this.bursts.length = 0;
        this.meleeAttacks.length = 0;
        this.clawSwingTime = -1;
        this.scheduledReload = false;

        this.player.recoilTicker = 0;

        const curWeapon = this.weapons[this.curWeapIdx];
        const nextWeapon = this.weapons[idx];
        let effectiveSwitchDelay = 0;

        const nextWeaponDef = GameObjectDefs[this.weapons[idx].type] as
            | GunDef
            | MeleeDef
            | ThrowableDef;
        if (curWeapon.type && nextWeapon.type && changeCooldown) {
            // ensure that player is still holding both weapons (didnt drop one)

            const swappingToGun = nextWeaponDef.type == "gun";
            const nerfDelay = 0.33;
            effectiveSwitchDelay = swappingToGun
                ? nextWeaponDef.switchDelay * nerfDelay
                : 0;

            if (this.player.freeSwitchTimer < 0) {
                effectiveSwitchDelay = GameConfig.player.baseSwitchDelay;
                this.player.freeSwitchTimer = GameConfig.player.freeSwitchCooldown;
            }

            if (
                swappingToGun &&
                // @ts-expect-error All combinations of non-identical non-zero values (including undefined)
                //                  give NaN or a number not equal to 1, meaning that this correctly checks
                //                  for two identical non-zero numerical deploy groups
                curWeaponDef.deployGroup / nextWeaponDef.deployGroup === 1 &&
                curWeapon.cooldown > 0
            ) {
                effectiveSwitchDelay = nextWeaponDef.switchDelay;
            } else if (nextWeaponDef.type === "melee") {
                effectiveSwitchDelay = math.max(
                    nextWeapon.cooldown,
                    nextWeaponDef.switchDelay,
                );
            }

            if (swappingToGun && this.player.hasPerk("streak_invigorated_effect")) {
                effectiveSwitchDelay *=
                    DamageStreakProperties.streak_invigorated_effect.switchDelayMult;
            }

            nextWeapon.cooldown = effectiveSwitchDelay;
        }

        this.lastWeaponIdx = this._curWeapIdx;
        this._curWeapIdx = idx;
        if (cancelAction) {
            this.player.cancelAction();
        }

        this.player.wearingPan = false;
        if (
            this.weapons[WeaponSlot.Melee].type === "pan" &&
            this.activeWeapon !== "pan"
        ) {
            this.player.wearingPan = true;
        }

        if (GameConfig.WeaponType[idx] === "gun" && this.weapons[idx].ammo <= 0) {
            this.scheduledReload = true;
        }

        if (idx === this.curWeapIdx && WeaponSlot[idx] == "gun") {
            this.offHand = false;
        }

        if (nextWeaponDef.type === "melee") {
            this.playMeleeDeployAnim();
        }

        this.player.setDirty();
        this.player.weapsDirty = true;
    }

    swapWeaponSlots() {
        if (this.player.game.gunGameManager.enabled) return;
        if (this.player.streakActive) return;

        const primary = {
            ...this.weapons[WeaponSlot.Primary],
        };
        const secondary = {
            ...this.weapons[WeaponSlot.Secondary],
        };

        this.weapons[WeaponSlot.Primary] = secondary;
        this.weapons[WeaponSlot.Secondary] = primary;

        if (
            this.curWeapIdx == WeaponSlot.Primary ||
            this.curWeapIdx == WeaponSlot.Secondary
        ) {
            const newIdx = this.curWeapIdx ^ 1;

            this.lastWeaponIdx = this._curWeapIdx;
            assert(this.weapons[newIdx].type);
            this._curWeapIdx = newIdx;
        }

        this.player.weapsDirty = true;
    }

    playMeleeDeployAnim() {
        if (this.player.animType !== GameConfig.Anim.None) return;
        if (this.player.curWeapIdx !== GameConfig.WeaponSlot.Melee) return;
        const def = GameObjectDefs[this.activeWeapon] as MeleeDef;
        if (!def.anim.deployAnims?.length) return;
        if (this.player.downed) return;

        this.player.playAnim(
            GameConfig.Anim.DeployMelee,
            (def.anim.deployAnimTime ?? 1) + 0.1,
        );
    }

    playMeleeIdleAnim() {
        if (this.player.animType !== GameConfig.Anim.None) return;
        if (this.player.curWeapIdx !== GameConfig.WeaponSlot.Melee) return;
        if (this.meleeAnimCooldown > 0) return;
        const def = GameObjectDefs[this.activeWeapon] as MeleeDef;
        if (!def.anim.idleAnims?.length) return;
        if (this.player.downed) return;

        const idleAnimTime = def.anim.idleAnimTime ?? 1;
        this.player.playAnim(GameConfig.Anim.IdleMelee, idleAnimTime + 0.1);
        this.meleeAnimCooldown = idleAnimTime + 1;
    }

    private updateFistSkin(oldType: string, newType: string) {
        const player = this.player;
        if (isFistSkin(newType)) {
            player.meleeSkin = newType;
        } else if (isFistSkin(oldType) && player.meleeSkin === oldType) {
            player.meleeSkin = player.loadout.melee;
        } else {
            return;
        }
        player.setDirty();
    }

    setWeapon(idx: number, type: string, ammo: number) {
        const weaponDef = GameObjectDefs[type];
        const isMelee = idx === WeaponSlot.Melee;

        // non melee weapons can be set to empty strings to clear the slot
        if (!isMelee && type !== "") {
            assert(
                weaponDef.type === "gun" ||
                    weaponDef.type === "melee" ||
                    weaponDef.type === "throwable",
            );
        }

        if (
            isMelee &&
            (this.player.animType === GameConfig.Anim.DeployMelee ||
                this.player.animType === GameConfig.Anim.IdleMelee)
        ) {
            this.player.cancelAnim();
        }

        // can't wear pan if you're replacing it with another melee
        if (this.weapons[idx].type == "pan") {
            this.player.wearingPan = false;
            this.player.setDirty();
        }

        const newPerk = weaponDef && "perk" in weaponDef ? weaponDef.perk : "";
        const oldDef = GameObjectDefs[this.weapons[idx].type];
        const oldPerk = oldDef && "perk" in oldDef ? oldDef.perk : "";

        if (oldPerk && oldPerk !== newPerk) {
            this.player.removePerk(oldPerk);
            this.player.setDirty();
        }
        if (newPerk && newPerk !== oldPerk) {
            this.player.addPerk(newPerk);
            this.player.setDirty();
        }

        // pan is always "worn" if player has it and any other slot is selected
        if (type == "pan" && this.curWeapIdx != WeaponSlot.Melee) {
            this.player.wearingPan = true;
            this.player.setDirty();
        }

        if (isMelee) this.updateFistSkin(this.weapons[idx].type, type);

        this.weapons[idx].type = type;
        this.weapons[idx].cooldown = 0;
        this.weapons[idx].ammo = ammo;
        if (weaponDef?.type === "gun") {
            this.weapons[idx].recoilTime = weaponDef.recoilTime;
        }
        if (weaponDef && "switchDelay" in weaponDef) {
            this.weapons[idx].cooldown = weaponDef.switchDelay;
        }

        if (idx === this.curWeapIdx) {
            this.bursts.length = 0;
            this.player.setDirty();
        }

        if (!this.activeWeapon) {
            this.setCurWeapIndex(WeaponSlot.Melee, undefined, undefined, true);
        }

        this.player.weapsDirty = true;
    }

    bufferInput = false;

    update(dt: number) {
        const player = this.player;
        this.meleeAnimCooldown -= dt;

        if (player.downed) {
            return;
        }
        if (player.vehicle && !NpcDefs[player.vehicle.type].vehicle?.allowDriverWeapons) {
            this.cancelVehicleCombat();
            return;
        }
        this.bufferInput = false;

        if (player.shootDisabledTimer > 0) {
            player.shootStart = false;
            player.shootHold = false;
            return;
        }

        player.freeSwitchTimer -= dt;

        player.recoilTicker += dt;

        for (let i = 0; i < this.weapons.length; i++) {
            this.weapons[i].cooldown -= dt;
            this.weapons[i].recoilTime -= dt;
        }

        // if (this.weapons[this.curWeapIdx].cooldown <= 0 && this.scheduledReload) {
        if (this.scheduledReload && !player.debug.shootFast) {
            this.scheduledReload = false;
            this.tryReload();
        } else if (player.debug.shootFast) {
            this.scheduledReload = false;
        }

        const itemDef = GameObjectDefs[this.activeWeapon];
        if (!player.debug.shootFast || itemDef.type !== "gun") {
            this.autoShootFast = false;
        }
        if (!player.debug.punchFast || itemDef.type !== "melee") {
            this.autoPunchFast = false;
        }
        if (!player.debug.throwFast || itemDef.type !== "throwable") {
            this.autoThrowFast = false;
        }

        switch (itemDef.type) {
            case "gun": {
                this.gunUpdate(dt);
                break;
            }
            case "melee": {
                this.meleeUpdate(dt);
                break;
            }
            case "throwable": {
                if (player.debug.throwFast && player.shootStart) {
                    this.autoThrowFast = true;
                }

                if ((player.shootStart || this.autoThrowFast) && !this.cookingThrowable) {
                    this.cookThrowable();
                }
                break;
            }
        }

        if (this.cookingThrowable) {
            this.cookTicker += dt;
            if (this.curWeapIdx != WeaponSlot.Throwable) {
                this.throwThrowable();
                return;
            }

            if (
                (itemDef.type === "throwable" &&
                    itemDef.cookable &&
                    this.cookTicker > itemDef.fuseTime) || // safety check
                (this.autoThrowFast && this.cookTicker > 0) ||
                (!player.shootHold && this.cookTicker > GameConfig.player.cookTime)
            ) {
                this.throwThrowable();
            }
        }

        if (!this.bufferInput) {
            player.shootStart = false;
        }
    }

    cancelVehicleCombat() {
        this.cancelCombat();
    }

    cancelCombat() {
        this.player.shootStart = false;
        this.player.shootHold = false;
        this.bufferInput = false;
        this.bursts.length = 0;
        this.meleeAttacks.length = 0;
        this.scheduledReload = false;
        this.loadingBlasterCharge = 0;
        this.setPunchCharge(0);
        this.punchCharging = false;
        this.wasHolding = false;
        this.cookingThrowable = false;
        this.cookTicker = 0;
        this.autoThrowFast = false;
        this.autoShootFast = false;
        this.autoPunchFast = false;
        if (
            this.player.animType === GameConfig.Anim.Cook ||
            this.player.animType === GameConfig.Anim.Throw ||
            this.player.animType === GameConfig.Anim.Melee
        ) {
            this.player.cancelAnim();
        }
    }

    gunUpdate(dt: number) {
        const itemDef = GameObjectDefs[this.activeWeapon] as GunDef;
        const player = this.player;
        const weapon = this.weapons[this.curWeapIdx];
        const oldLoadingBlasterCharge = this.loadingBlasterCharge;
        const oldGunLoaded =
            itemDef.fireMode === "blaster" &&
            this.loadingBlasterCharge >= (itemDef.loadTime ?? 1.5);

        if (player.debug.shootFast) {
            this.loadingBlasterCharge = 0;
            this.wasHolding = false;
            this.bursts.length = 0;

            if (player.shootStart) {
                this.autoShootFast = true;
            }

            if (!player.shootHold) {
                this.autoShootFast = false;
            }

            if ((player.shootStart || this.autoShootFast) && weapon.cooldown <= 0) {
                this.fireWeapon(this.offHand);
                this.offHand = !this.offHand;
            }
            return;
        }

        switch (itemDef.fireMode) {
            case "auto":
                if (player.shootHold && weapon.cooldown <= 0) {
                    this.fireWeapon(this.offHand);
                    this.offHand = !this.offHand;
                }
                break;
            case "single":
                if (player.shootStart) {
                    if (weapon.cooldown < 0) {
                        this.fireWeapon(this.offHand);
                        this.offHand = !this.offHand;
                    } else if (weapon.cooldown < 0.1) {
                        this.bufferInput = true;
                    }
                }
                break;
            case "burst":
                if (player.shootHold && weapon.cooldown < 0) {
                    weapon.cooldown = 0;
                    for (let i = 0; i < itemDef.burstCount!; i++) {
                        this.bursts.push(weapon.cooldown);
                        weapon.cooldown += itemDef.burstDelay!;
                    }
                    this.offHand = !this.offHand;
                    weapon.cooldown += itemDef.fireDelay;
                }
                for (let i = 0; i < this.bursts.length; i++) {
                    this.bursts[i] -= dt;
                    if (this.bursts[i] <= 0) {
                        this.fireWeapon(this.offHand);
                        this.bursts.splice(i, 1);
                        i--;
                    }
                }
                break;
            case "blaster":
                if (
                    player.actionType === GameConfig.Action.Reload ||
                    player.actionType === GameConfig.Action.ReloadAlt
                ) {
                    this.loadingBlasterCharge = 0;
                    this.wasHolding = false;
                    break;
                }
                if (this.wasHolding && !player.shootHold && weapon.cooldown <= 0) {
                    if (!itemDef) return;
                    const loadTime = itemDef.loadTime ?? 1.5;
                    if (this.loadingBlasterCharge >= loadTime) {
                        this.fireWeapon(this.offHand);
                        this.offHand = !this.offHand;
                    }
                    this.loadingBlasterCharge = 0; // ✅ Reset the charge
                }
                if (player.shootHold) {
                    this.loadingBlasterCharge += dt;
                    if (!itemDef) return;
                    const loadTime = itemDef.loadTime ?? 1.5;
                    if (this.loadingBlasterCharge > loadTime) {
                        this.loadingBlasterCharge = loadTime;
                    }
                } else {
                    this.loadingBlasterCharge = 0;
                }
                this.wasHolding = player.shootHold;
                break;
        }

        if (itemDef.fireMode === "blaster") {
            const gunLoaded = this.loadingBlasterCharge >= (itemDef.loadTime ?? 1.5);
            if (
                this.loadingBlasterCharge !== oldLoadingBlasterCharge ||
                gunLoaded !== oldGunLoaded
            ) {
                player.setDirty();
            }
        }
    }

    private setPunchCharge(charge: number) {
        if (this.punchCharge === charge) return;
        this.punchCharge = charge;
        this.player.setDirty();
    }

    private chargedPunchUpdate(dt: number, attack: MeleeDef["attack"]) {
        const player = this.player;
        const weapon = this.weapons[this.curWeapIdx];

        if (
            !this.punchCharging &&
            player.animType !== GameConfig.Anim.Melee &&
            (player.shootStart || player.shootHold) &&
            weapon.cooldown < 0
        ) {
            this.punchCharging = true;
            player.cancelAction();
        }
        if (!this.punchCharging) return;

        if (player.shootHold) {
            this.setPunchCharge(
                math.min(this.punchCharge + dt / ChargedPunchConfig.chargeTime, 1),
            );
            return;
        }

        this.punchPower = this.punchCharge;
        this.punchCharging = false;
        this.setPunchCharge(0);
        player.playAnim(GameConfig.Anim.Melee, attack.cooldownTime);
        weapon.cooldown = ChargedPunchConfig.cooldown;
        this.meleeAttacks = [...attack.damageTimes];
    }

    meleeUpdate(dt: number) {
        const itemDef = GameObjectDefs[this.activeWeapon] as MeleeDef;
        const player = this.player;
        const attack = itemDef.attack;
        const weapon = this.weapons[this.curWeapIdx];

        if (player.game.colorTilesManager.enabled) {
            this.chargedPunchUpdate(dt, attack);
        } else if (player.debug.punchFast) {
            if (player.shootStart) {
                this.autoPunchFast = true;
            }

            if (!player.shootHold) {
                this.autoPunchFast = false;
            }

            if ((player.shootStart || this.autoPunchFast) && weapon.cooldown <= 0) {
                this.player.cancelAction();
                this.player.playAnim(GameConfig.Anim.Melee, 0.05);
                weapon.cooldown = 0.02;
                this.meleeAttacks = [0];
                if (itemDef.webShooter) {
                    this.shootWeb(itemDef.webShooter);
                }
                if (itemDef.clawDash) {
                    this.clawLunge(itemDef, 0.02);
                }
            }
        } else if (
            player.animType !== GameConfig.Anim.Melee &&
            (player.shootStart || (player.shootHold && itemDef.autoAttack)) &&
            weapon.cooldown < 0
        ) {
            this.player.cancelAction();

            this.player.playAnim(GameConfig.Anim.Melee, attack.cooldownTime);
            weapon.cooldown = attack.cooldownTime;
            this.meleeAttacks = [...attack.damageTimes];
            if (itemDef.webShooter) {
                this.shootWeb(itemDef.webShooter);
            }
            if (itemDef.clawDash) {
                this.meleeAttacks = [];
                this.clawSwingTime = 0;
                this.clawHitIds.clear();
                this.clawLunge(itemDef, itemDef.clawDash.duration);
            }
        }

        if (this.clawSwingTime >= 0) {
            if (itemDef.clawDash) {
                this.meleeDamage(this.clawHitIds);
            }
            this.clawSwingTime += dt;
            if (!itemDef.clawDash || this.clawSwingTime > attack.damageTimes[0]) {
                this.clawSwingTime = -1;
            }
        }

        for (let i = 0; i < this.meleeAttacks.length; i++) {
            this.meleeAttacks[i] -= dt;
            if (this.meleeAttacks[i] <= 0) {
                this.meleeDamage();
                this.meleeAttacks.splice(i, 1);
                i--;
            }
        }
    }

    private get hideAndSeekBugle() {
        return (
            this.activeWeapon === "bugle" &&
            isHideAndSeekHider(this.player.game.miniGame, this.player.arenaTeam)
        );
    }

    getAmmoStats(weaponDef: GunDef): {
        maxClip: number;
        maxReload: number;
        maxReloadAlt: number | undefined;
    } {
        if (
            this.player.hasPerk("firepower") &&
            !(
                weaponDef === GameObjectDefs.bugle &&
                isHideAndSeekHider(this.player.game.miniGame, this.player.arenaTeam)
            )
        ) {
            return {
                maxClip: weaponDef.extendedClip,
                maxReload: weaponDef.extendedReload,
                maxReloadAlt: weaponDef.extendedReloadAlt,
            };
        }

        return {
            maxClip: weaponDef.maxClip,
            maxReload: weaponDef.maxReload,
            maxReloadAlt: weaponDef.maxReloadAlt,
        };
    }

    isInfinite(weaponDef: GunDef): boolean {
        return (
            (!weaponDef.ignoreEndlessAmmo &&
                (weaponDef.ammoInfinite || this.player.hasPerk("endless_ammo"))) ||
            this.player.isStreakGun(weaponDef)
        );
    }

    /**
     * Try to schedule a reload action if all conditions are met
     */
    tryReload() {
        // The Prop Hunt Bugle recharges on its own timer, even with Endless Ammo.
        if (this.hideAndSeekBugle) return;
        if (
            this.player.actionType === GameConfig.Action.Reload ||
            this.player.actionType === GameConfig.Action.ReloadAlt
        ) {
            return;
        }
        const weaponDef = GameObjectDefs[this.activeWeapon] as GunDef;

        if (
            this.player.actionType == GameConfig.Action.Revive ||
            this.player.actionType == GameConfig.Action.UseItem ||
            this.curWeapIdx == WeaponSlot.Melee ||
            this.curWeapIdx == WeaponSlot.Throwable
        ) {
            return;
        }

        const isInfinite = this.isInfinite(weaponDef);

        let invAmmo = Infinity;

        if (!isInfinite) {
            if (this.player.invManager.isValid(weaponDef.ammo)) {
                invAmmo = this.player.invManager.get(weaponDef.ammo);
                if (invAmmo <= 0) return;
            } else {
                // not a valid ammo type and not an infinite ammo gun (e.g bugle)
                // so dont try to reload it
                // since bugle reloads are managed in a timer elsewhere
                return;
            }
        }

        const curWeapon = this.weapons[this.curWeapIdx];
        const stats = this.getAmmoStats(weaponDef);

        // gun is full
        if (curWeapon.ammo >= stats.maxClip) {
            return;
        }

        if (this.player.debug.reloadFast) {
            this.reload(this.curWeapIdx, true);
            return;
        }

        let duration = weaponDef.reloadTime;
        let action: number = GameConfig.Action.Reload;

        // schedule an alt reload if ammo is 0 and we have more inventory ammo
        // than a single reload
        // so if you have a mosin with 0 ammo and 1 ammo in the inventory it will
        // schedule the single bullet reload instead of longer 5 bullets reload
        if (
            weaponDef.reloadTimeAlt &&
            this.weapons[this.curWeapIdx].ammo === 0 &&
            invAmmo > stats.maxReload
        ) {
            duration = weaponDef.reloadTimeAlt!;
            action = GameConfig.Action.ReloadAlt;
        }

        if (
            this.player.hasPerk("quick_reload") &&
            !["spas12", "m1100", "m1014"].includes(this.activeWeapon)
        ) {
            const mult = PerkProperties.quick_reload?.reloadTimeMult as
                | number
                | undefined;
            if (typeof mult === "number" && isFinite(mult) && mult > 0) {
                duration = duration * mult;
            }
        }

        duration /= this.player.getBloodlustReloadSpeed();

        this.player.doAction(this.activeWeapon, action, duration);
        if (weaponDef.fireMode === "blaster") {
            this.loadingBlasterCharge = 0;
            this.wasHolding = false;
            this.player.setDirty();
        }
    }

    /**
     * called when reload action completed, actually updates all state variables
     */
    reload(curWeapIdx = this.curWeapIdx, fullReload = false): void {
        if (!this.weapons[curWeapIdx].type) return; // prevent rare bug
        const weapon = this.weapons[curWeapIdx];
        if (
            weapon.type === "bugle" &&
            isHideAndSeekHider(this.player.game.miniGame, this.player.arenaTeam)
        )
            return;
        const weaponDef = GameObjectDefs[weapon.type] as GunDef;
        const ammoStats = this.getAmmoStats(weaponDef);
        const activeWeaponAmmo = weapon.ammo;

        let maxReload: number;
        if (fullReload) {
            maxReload = ammoStats.maxClip;
        } else if (
            this.player.actionType === GameConfig.Action.ReloadAlt &&
            ammoStats.maxReloadAlt
        ) {
            maxReload = ammoStats.maxReloadAlt;
        } else {
            maxReload = ammoStats.maxReload;
        }

        const spaceLeft = ammoStats.maxClip - activeWeaponAmmo;
        if (spaceLeft <= 0) return;

        let amountToReload = math.min(maxReload, spaceLeft);

        if (amountToReload <= 0) return;

        const isInfinite = this.isInfinite(weaponDef);
        // isValid check because some ammo types are not "valid" as in "they are in the player backpack"
        // eg potato and bugle ammo
        if (!isInfinite && this.player.invManager.isValid(weaponDef.ammo)) {
            amountToReload = this.player.invManager.take(weaponDef.ammo, amountToReload);
            if (amountToReload <= 0) return;
        }

        weapon.ammo += amountToReload;

        // reload again if we still have ammo in the inventory but didnt fill the weapon
        // for single reload shotguns
        if (
            weapon.ammo < ammoStats.maxClip &&
            (isInfinite || this.player.invManager.has(weaponDef.ammo as InventoryItem))
        ) {
            this.player.reloadAgain = true;
        }

        this.player.weapsDirty = true;
        this.bursts.length = 0;
    }

    private _dropGun(weapIdx: number): void {
        const weap = this.weapons[weapIdx];
        if (!weap || !weap.type) return;
        const weaponDef = GameObjectDefs[weap.type] as GunDef;
        if (!weaponDef) return;
        if (weaponDef.noDrop) return;
        const weaponAmmoType = weaponDef.ammo;
        const weaponAmmoCount = weap.ammo;

        let item = weap.type;

        let amountToDrop = 0;
        if (!this.isInfinite(weaponDef)) {
            const res = this.player.invManager.give(
                weaponAmmoType as InventoryItem,
                weaponAmmoCount,
            );
            amountToDrop = res.remaining;
        }

        if (weaponDef.isDual) {
            item = item.replace("_dual", "");
            this.player.dropLoot(item, 0, true);
        }
        this.player.dropLoot(item, amountToDrop, true);
        this.player.weapsDirty = true;
    }

    dropGun(weapIdx: number): void {
        const def = GameObjectDefs[this.weapons[weapIdx].type] as GunDef | undefined;
        if (def?.noDrop) return;

        if (
            this.player.streakActive &&
            this.player.streakSavedWeapons.some((weapon) => weapon.slot === weapIdx) &&
            this.player.chosenStreakType === "streak_heavy_hitter"
        )
            return;

        this._dropGun(weapIdx);
        this.setWeapon(weapIdx, "", 0);
    }

    replaceGun(idx: number, type: string): void {
        if (
            this.player.streakActive &&
            this.player.streakSavedWeapons.some((weapon) => weapon.slot === idx) &&
            this.player.chosenStreakType === "streak_heavy_hitter"
        ) {
            return;
        }

        const oldDef = GameObjectDefs[this.weapons[idx].type] as GunDef | undefined;
        let ammo = 0;

        if (oldDef) {
            ammo = oldDef.dualWieldType === type ? this.weapons[idx].ammo : 0;
            if (oldDef.dualWieldType !== type) {
                this._dropGun(idx);
            }
        }

        this.setWeapon(idx, type, ammo);
    }

    dropMelee(): void {
        const slot = WeaponSlot.Melee;
        const curMeleeType = this.weapons[slot].type;
        if (this.player.streakActive && this.player.chosenStreakType === "streak_samurai")
            return;
        const isFistMelee = (type: string) => {
            const def = GameObjectDefs[type] as MeleeDef | undefined;
            return !!def?.handSprites || !def?.worldImg;
        };
        const loadoutMelee = this.player.loadout.melee;
        const fallbackMelee = isFistMelee(loadoutMelee) ? loadoutMelee : "fists";
        if (curMeleeType === fallbackMelee) {
            return;
        }
        if (!isFistMelee(curMeleeType)) {
            this.player.dropLoot(curMeleeType);
        }
        this.setWeapon(slot, fallbackMelee, 0);
        if (slot === this.curWeapIdx) this.player.setDirty();
    }

    /**
     * Checks if player can drop flare gun, if holding one.
     * @param weapIdx The slot index.
     */
    canDropFlare(weapIdx: number): boolean {
        const def = GameObjectDefs[this.weapons[weapIdx].type] as GunDef;
        if (!def) return false;

        if (this.player.role !== "leader") return true;

        return def.ammo !== "flare" || this.player.hasFiredFlare;
    }

    /**
     * Used when firepower perk is removed
     */
    clampGunsAmmo() {
        for (let i = 0; i < this.weapons.length; i++) {
            const weap = this.weapons[i];
            const def = GameObjectDefs[weap.type];
            if (def?.type !== "gun") continue;

            const ammo = this.getAmmoStats(def);
            const ammoType = def.ammo;
            const diff = weap.ammo - ammo.maxClip;
            if (diff <= 0) continue;

            weap.ammo -= diff;
            this.player.weapsDirty = true;
            if (this.player.invManager.isValid(ammoType)) {
                this.player.invManager.giveAndDrop(ammoType, diff);
            }
        }
    }

    isBulletSaturated(ammo: string): boolean {
        if (this.player.lastBreathActive) {
            return true;
        }
        // avoid other checks if player has no perks
        if (!this.player.perks.length) return false;

        const perks = ["bonus_assault", "treat_super"];
        if (perks.some((p) => this.player.hasPerk(p))) {
            return true;
        }

        if (PerkProperties.ammoBonuses[ammo]) {
            for (const perk of this.player.perks) {
                if (PerkProperties.ammoBonuses[ammo].includes(perk.type)) {
                    return true;
                }
            }
        }

        return false;
    }

    fireWeapon(offHand: boolean, forceFire?: boolean) {
        // Burst rounds and charged releases can happen after the input tick.
        if (
            this.player.practiceBot &&
            !this.player.game.botDuelController.canDischarge(this.player)
        ) {
            return;
        }
        if (
            this.player.vehicle &&
            !NpcDefs[this.player.vehicle.type].vehicle?.allowDriverWeapons
        ) {
            return;
        }
        const itemDef = GameObjectDefs[this.activeWeapon] as GunDef;

        const weapon = this.weapons[this.curWeapIdx];
        const shootFast = this.player.debug.shootFast;
        const hideAndSeekPropOMatic =
            this.activeWeapon === "prop_o_matic" &&
            isHideAndSeekHider(this.player.game.miniGame, this.player.arenaTeam);
        this.scheduledReload = !hideAndSeekPropOMatic && !shootFast && weapon.ammo <= 1;

        if (
            this.activeWeapon === "prop_o_matic" &&
            !hideAndSeekPropOMatic &&
            weapon.ammo <= 0
        ) {
            weapon.ammo = 1;
            this.player.weapsDirty = true;
        }

        if (this.activeWeapon === "prop_o_matic") {
            if (itemDef.outsideOnly && this.player.indoors && !forceFire) {
                const msg = new net.PickupMsg();
                msg.type = net.PickupMsgType.GunCannotFire;
                this.player.msgsToSend.push({ type: net.MsgType.Pickup, msg });
                return;
            }

            if (!this.firePropOMatic(this.player.aimLayer)) {
                return;
            }

            weapon.cooldown = shootFast ? 0 : itemDef.fireDelay;
            weapon.recoilTime = itemDef.recoilTime;

            if (!shootFast && this.player.hasPerk("streak_invigorated_effect")) {
                weapon.cooldown *=
                    DamageStreakProperties.streak_invigorated_effect.fireDelayMult;
            }

            this.player.shotSlowdownTimer = itemDef.fireDelay;
            if (!hideAndSeekPropOMatic) {
                this.scheduledReload = false;
            }
            return;
        }

        // A hider's Bugle is a voluntary location reveal, not an offensive gun
        // or a perk-powered haste source. Reuse its normal eight-second recharge.
        if (this.hideAndSeekBugle) {
            this.scheduledReload = false;
            if (this.player.dead || weapon.ammo <= 0 || this.player.bugleTickerActive)
                return;
            weapon.ammo = 0;
            weapon.cooldown = itemDef.fireDelay;
            weapon.recoilTime = itemDef.recoilTime;
            this.player.weapsDirty = true;
            this.player.cancelAction();
            this.player.playBugle();
            return;
        }

        if (weapon.ammo <= 0) {
            if (!shootFast) return;

            weapon.ammo = this.getAmmoStats(itemDef).maxClip;
            this.player.weapsDirty = true;
        }

        const firstShotAccuracy = weapon.recoilTime <= 0;

        weapon.cooldown = shootFast ? 0 : itemDef.fireDelay;
        weapon.recoilTime = itemDef.recoilTime;

        if (!shootFast && this.player.hasPerk("streak_invigorated_effect")) {
            weapon.cooldown *=
                DamageStreakProperties.streak_invigorated_effect.fireDelayMult;
        }

        // Check firing location
        if (itemDef.outsideOnly && this.player.indoors && !forceFire) {
            const msg = new net.PickupMsg();
            msg.type = net.PickupMsgType.GunCannotFire;
            this.player.msgsToSend.push({ type: net.MsgType.Pickup, msg });
            return;
        }

        const direction = this.player.practiceBot
            ? this.player.game.botDuelController.shotDirection(
                  this.player,
                  this.player.dir,
              )
            : this.player.dir;
        const toMouseLen = this.player.toMouseLen;

        this.player.shotSlowdownTimer = itemDef.fireDelay;

        this.player.cancelAction();

        const collisionLayer = util.toGroundLayer(this.player.layer);
        const bulletLayer = this.player.aimLayer;

        if (!shootFast) {
            weapon.ammo--;
            this.player.weapsDirty = true;
        }

        const gunOff = itemDef.isDual
            ? itemDef.dualOffset! * (offHand ? 1.0 : -1.0)
            : itemDef.barrelOffset;
        const gunPos = v2.add(this.player.pos, v2.mul(v2.perp(direction), gunOff));
        const gunLen = itemDef.barrelLength;

        // Compute gun pos clipping if there is an obstacle in the way
        // @NOTE: Add an extra 1.5 to account for shotgun shots being
        //        offset to spawn infront of the gun
        let clipLen = gunLen + 1.5;
        let clipPt = v2.add(gunPos, v2.mul(direction, clipLen));
        let clipNrm = v2.mul(direction, -1.0);
        const aabb = collider.createAabbExtents(
            this.player.pos,
            v2.create(this.player.rad + gunLen + 1.5),
        );

        const nearbyObjs = this.player.game.grid.intersectCollider(aabb);

        for (let i = 0; i < nearbyObjs.length; i++) {
            const obj = nearbyObjs[i];
            if (obj.__type !== ObjectType.Obstacle) continue;

            if (
                obj.dead ||
                !obj.collidable ||
                !util.sameLayer(obj.layer, bulletLayer) ||
                obj.height < GameConfig.bullet.height
            ) {
                continue;
            }
            // @NOTE: The player can sometimes be inside a collider.
            // This can happen when the bulletLayer is different from
            // the player's layer, ie when the player is firing down a
            // stairwell. In this case we'll just ignore that particular
            // collider.
            // Create fake circle for detecting collision between guns and map objects.
            if (
                !util.sameLayer(collisionLayer, bulletLayer) &&
                collider.intersectCircle(obj.collider, gunPos, GameConfig.player.radius)
            ) {
                continue;
            }

            const res = collider.intersectSegment(obj.collider, gunPos, clipPt);
            if (res) {
                const colPos = v2.add(res.point, v2.mul(res.normal, 0.01));
                const newLen = v2.length(v2.sub(colPos, gunPos));
                if (newLen < clipLen) {
                    clipLen = newLen;
                    clipPt = colPos;
                    clipNrm = res.normal;
                }
            }
        }

        //
        // Perks
        //
        this.player.breakVanish();
        const hasExplosive = this.player.hasPerk("explosive");
        const hasSplinter = this.player.hasPerk("splinter");
        const hasApRounds = this.player.hasPerk("ap_rounds");
        const hasHighVelocity = this.player.hasPerk("high_velocity");
        const shouldApplyChambered =
            this.player.hasPerk("chambered") &&
            itemDef.ammo !== "12gauge" &&
            (weapon.ammo === 0 || // ammo count already decremented
                weapon.ammo === this.getAmmoStats(itemDef).maxClip - 1);

        let damageMult = 1;
        if (this.player.hasPerk("shaped_glass")) {
            damageMult *= PerkProperties.shaped_glass.damageMult;
        }
        if (hasSplinter) {
            damageMult *= PerkProperties.splinter.mainDamageMult;
        }

        if (this.player.hasPerk("gun_master")) {
            const gmult = PerkProperties.gun_master?.gunDamageMult as number | undefined;
            if (typeof gmult === "number" && isFinite(gmult) && gmult > 0) {
                damageMult *= gmult;
            }
        }

        const saturated = this.isBulletSaturated(itemDef.ammo);
        if (saturated) {
            damageMult *= PerkProperties.ammoBonusDamageMult;
        }

        if (shouldApplyChambered) {
            damageMult *= 1.25;
        }

        //
        // Movement spread
        //
        let spread = itemDef.shotSpread ?? 0;
        const travel = v2.sub(this.player.pos, this.player.posOld);
        if (v2.length(travel) > 0.01) {
            spread += itemDef.moveSpread ?? 0;
        }

        // Recoil currently just cancels spread if you shoot slow enough.
        if (this.player.recoilTicker >= itemDef.recoilTime) {
            spread = 0.0;
        }
        this.player.recoilTicker = 0.0;

        let bulletType = itemDef.bulletType;

        let speedMult = 1;
        let distanceMult = 1;
        if (itemDef.ammo == "9mm" && this.player.hasPerk("bonus_9mm")) {
            spread *= PerkProperties.bonus_9mm.spreadMul;
            speedMult = PerkProperties.bonus_9mm.speedMult;
            distanceMult = PerkProperties.bonus_9mm.distanceMult;
        }

        if (this.player.hasPerk("high_velocity")) {
            speedMult *= PerkProperties.high_velocity.speedMult;
            distanceMult *= PerkProperties.high_velocity.distanceMult;
        }

        if (this.player.camperActive) {
            spread *= PerkProperties.camper.spreadMult;
            damageMult *= PerkProperties.camper.damageMult;
            speedMult *= PerkProperties.camper.speedMult;
        }

        if (this.player.hasPerk("overpressure")) {
            spread *= PerkProperties.overpressure.spreadMult;
            damageMult *= PerkProperties.overpressure.damageMult;
            speedMult *= PerkProperties.overpressure.speedMult;
            distanceMult *= PerkProperties.overpressure.distanceMult;
        }

        const hasHeavyDuty = this.player.hasPerk("heavy_duty");
        if (hasHeavyDuty) {
            spread *= PerkProperties.heavy_duty.spreadMult;
            speedMult *= PerkProperties.heavy_duty.speedMult;
        }

        speedMult = math.min(speedMult, 2);
        distanceMult = math.min(distanceMult, 2);

        const bulletCount = itemDef.bulletCount;
        const jitter = itemDef.jitter ?? 0.25;

        for (let i = 0; i < bulletCount; i++) {
            const deviation = firstShotAccuracy
                ? 0
                : util.random(-0.5, 0.5) * (spread || 0);
            const shotDir = v2.rotate(direction, math.deg2rad(deviation));

            // Compute shot start position
            let bltStart = v2.add(gunPos, v2.mul(direction, gunLen));
            if (i > 0) {
                // Add shotgun jitter
                const offset = v2.mul(
                    v2.create(util.random(-jitter, jitter), util.random(-jitter, jitter)),
                    1.11,
                );
                bltStart = v2.add(bltStart, offset);
            }

            let toBlt = v2.sub(bltStart, gunPos);
            let toBltLen = v2.length(toBlt);
            toBlt = toBltLen > 0.00001 ? v2.div(toBlt, toBltLen) : v2.create(1.0, 0.0);
            // Clip with nearly obstacle plane
            // @TODO: This doesn't handle interior corners properly;
            //        bullets may still escape if one spawns closer
            //        to a different clipping plane than the gun end.
            const dn = v2.dot(toBlt, clipNrm);
            if (dn < -0.00001) {
                const t = v2.dot(v2.sub(clipPt, gunPos), clipNrm) / dn;
                if (t < toBltLen) {
                    toBltLen = t - 0.1;
                }
            }

            const shotPos = v2.add(gunPos, v2.mul(toBlt, toBltLen));
            let distance = Number.MAX_VALUE;
            if (itemDef.toMouseHit) {
                distance = math.max(toMouseLen - gunLen, 0.0);
            }

            const params: BulletParams = {
                playerId: this.player.__id,
                bulletType: bulletType,
                gameSourceType: this.activeWeapon,
                damageType: GameConfig.DamageType.Player,
                pos: shotPos,
                dir: shotDir,
                layer: bulletLayer,
                distance,
                clipDistance: itemDef.toMouseHit,
                damageMult,
                speedMult,
                distanceMult,
                shotFx: i === 0,
                shotOffhand: offHand,
                trailSaturated: shouldApplyChambered || saturated,
                trailSmall: false,
                trailThick: shouldApplyChambered || hasHeavyDuty,
                reflectCount: 0,
                splinter: hasSplinter,
                apRounds: hasApRounds,
                highVelocity: hasHighVelocity,
                lastShot: weapon.ammo <= 0,
                reflectObjId: this.player.propDisguise?.__id,
                onHitFx: hasExplosive ? "explosion_rounds" : undefined,
            };

            this.player.game.bulletBarn.fireBullet(params);

            // Shoot a projectile if defined
            let projectile: Projectile | undefined;
            if (itemDef.projType) {
                const projDef = GameObjectDefs[itemDef.projType];
                assert(
                    projDef.type === "throwable",
                    `Invalid projectile type: ${itemDef.projType}`,
                );

                const vel = v2.mul(shotDir, projDef.throwPhysics.speed);
                projectile = this.player.game.projectileBarn.addProjectile(
                    this.player.__id,
                    itemDef.projType,
                    shotPos,
                    0.5,
                    bulletLayer,
                    vel,
                    projDef.fuseTime,
                    GameConfig.DamageType.Player,
                    shotDir,
                    this.activeWeapon,
                );
            }

            // Splinter creates additional bullets that deviate on either side of
            // the main bullet
            const splinterSpread = math.max(spread, 1.0);
            if (hasSplinter && !itemDef.noSplinter) {
                for (let j = 0; j < 2; j++) {
                    const sParams = { ...params };

                    const deviation =
                        util.random(0.2, 0.25) *
                        splinterSpread *
                        (j % 2 === 0 ? -1.0 : 1.0);
                    sParams.dir = v2.rotate(sParams.dir, math.deg2rad(deviation));
                    sParams.lastShot = false;
                    sParams.shotFx = false;
                    sParams.trailSmall = true;
                    sParams.damageMult *= PerkProperties.splinter.splitsDamageMult;

                    this.player.game.bulletBarn.fireBullet(sParams);
                    //
                    if (projectile) {
                        this.player.game.projectileBarn.addProjectile(
                            this.player.__id,
                            projectile.type,
                            shotPos,
                            0.5,
                            bulletLayer,
                            v2.rotate(projectile.vel, math.deg2rad(deviation)),
                            projectile.fuseTime,
                            GameConfig.DamageType.Player,
                            sParams.dir,
                        );
                    }
                }
            }
        }

        if (this.activeWeapon == "bugle" && this.player.hasPerk("inspiration")) {
            this.player.playBugle();
        }

        if (bulletType === "bullet_flare" && this.player.role === "leader") {
            this.player.hasFiredFlare = true;
        }

        if (
            this.player.game.map.factionMode &&
            !this.player.game.playerBarn.players.every(
                (p) =>
                    p.teamId === this.player.teamId ||
                    p.dead ||
                    p.disconnected ||
                    v2.distance(p.pos, this.player.pos) > p.zoom,
            )
        ) {
            this.player.timeUntilHidden = 1;
        }
    }

    private firePropOMatic(layer: number): boolean {
        const targetPos = v2.add(
            this.player.pos,
            v2.mul(this.player.dir, this.player.toMouseLen),
        );
        const targetCollider = collider.createCircle(targetPos, 0.35);
        const objs = this.player.game.grid.intersectCollider(targetCollider);

        let bestProp: Obstacle | undefined;
        let bestDistance = Number.MAX_VALUE;

        for (const obj of objs) {
            if (obj.__type === ObjectType.Obstacle) {
                if (
                    obj.dead ||
                    obj.isSkin ||
                    obj.isButton ||
                    !util.sameLayer(obj.layer, layer)
                ) {
                    continue;
                }

                const def = MapObjectDefs[obj.type];
                if (def?.type !== "obstacle") continue;
                if (!isRenderablePropObstacle(def)) continue;
                if (!collider.intersectCircle(obj.collider, targetPos, 0.35)) continue;

                const distance = v2.distance(obj.pos, targetPos);
                if (distance < bestDistance) {
                    bestDistance = distance;
                    bestProp = obj;
                }
            }
        }

        if (!bestProp) {
            this.player.setPropDisguise();
            return true;
        }

        const propDisguise = this.player.propDisguise;
        const changesProp =
            !propDisguise ||
            propDisguise.__type !== bestProp.__type ||
            propDisguise.type !== bestProp.type ||
            propDisguise.ori !== bestProp.ori ||
            !math.eqAbs(propDisguise.scale, bestProp.scale, 0.001);

        if (!changesProp) {
            return false;
        }

        if (
            isHideAndSeekHider(this.player.game.miniGame, this.player.arenaTeam) &&
            this.weapons[this.curWeapIdx].ammo <= 0
        ) {
            return false;
        }

        if (!this.player.canUseHideAndSeekPropSwitch()) {
            return false;
        }

        this.player.setPropDisguise(bestProp.type, bestProp.ori, bestProp.scale);
        this.player.consumeHideAndSeekPropSwitch();
        return true;
    }

    shootWeb(web: NonNullable<MeleeDef["webShooter"]>): void {
        const player = this.player;
        if (player.webCooldown > 0 || player.downed || player.vehicle) return;
        player.webCooldown = web.cooldown;

        const dir = v2.normalizeSafe(player.dir, v2.create(1, 0));
        const end = v2.add(player.pos, v2.mul(dir, web.range));
        const obstacles = player.game.grid
            .intersectLineSegment(player.pos, end)
            .filter(
                (obj): obj is Obstacle =>
                    obj.__type === ObjectType.Obstacle && !obj.isSkin,
            );
        const hit = collisionHelpers.intersectSegment(
            obstacles,
            player.pos,
            dir,
            web.range,
            0,
            player.layer,
            false,
        );

        const anchor = hit ? v2.add(player.pos, v2.mul(dir, hit.dist)) : end;
        const pullDist = hit ? hit.dist - player.rad - 0.25 : 0;
        player.attachWeb(anchor, dir, pullDist, web.pullSpeed);
    }

    clawLunge(def: MeleeDef, duration: number): void {
        const player = this.player;
        if (!def.clawDash || player.downed || player.vehicle || player.webAnchor) return;
        const dist = math.clamp(
            player.toMouseLen - def.attack.offset.x,
            0,
            def.clawDash.distance,
        );
        if (dist < 0.5 || duration <= 0) return;
        player.dashDir = v2.normalizeSafe(player.dir, v2.create(1, 0));
        player.dashSpeed = dist / duration;
        player.dashTimeLeft = duration;
    }

    getMeleeCollider() {
        const meleeDef = GameObjectDefs[this.player.activeWeapon] as MeleeDef;
        const rot = Math.atan2(this.player.dir.y, this.player.dir.x);

        const pos = v2.add(
            meleeDef.attack.offset,
            v2.mul(v2.create(1, 0), this.player.scale - 1),
        );
        const rotated = v2.add(this.player.pos, v2.rotate(pos, rot));
        const rad = meleeDef.attack.rad;
        return collider.createCircle(rotated, rad);
    }

    /** @param alreadyHit skip these object ids, and record the ids this call hits */
    meleeDamage(alreadyHit?: Set<number>): void {
        const meleeDef = GameObjectDefs[this.activeWeapon] as MeleeDef;

        const coll = this.getMeleeCollider();
        const lineEnd = coll.rad + v2.length(v2.sub(this.player.pos, coll.pos));

        const hits: Array<{
            obj: GameObject;
            prio: number;
            pos: Vec2;
            pen: number;
            dir: Vec2;
        }> = [];

        const objs = this.player.game.grid.intersectCollider(coll);

        const obstacles = objs.filter((obj) => obj.__type === ObjectType.Obstacle);

        for (const obj of objs) {
            if (obj.__type === ObjectType.Obstacle) {
                const obstacle = obj;
                if (
                    !obstacle.dead &&
                    !obstacle.isSkin &&
                    obstacle.height >= GameConfig.player.meleeHeight &&
                    util.sameLayer(obstacle.layer, this.player.layer & 1)
                ) {
                    let collision = collider.intersectCircle(
                        obstacle.collider,
                        coll.pos,
                        coll.rad,
                    );

                    if (meleeDef.cleave) {
                        const normalized = v2.normalizeSafe(
                            v2.sub(obstacle.pos, this.player.pos),
                            v2.create(1, 0),
                        );
                        const wallCheck = collisionHelpers.intersectSegment(
                            obstacles,
                            this.player.pos,
                            normalized,
                            lineEnd,
                            obstacle.height,
                            this.player.layer,
                            false,
                        );
                        if (wallCheck && wallCheck.id !== obstacle.__id) {
                            collision = null;
                        }
                    }
                    if (collision) {
                        const pos = v2.add(
                            coll.pos,
                            v2.mul(v2.neg(collision.dir), coll.rad - collision.pen),
                        );
                        hits.push({
                            obj: obstacle,
                            pen: collision.pen,
                            prio: 1,
                            pos,
                            dir: collision.dir,
                        });
                    }
                }
            } else if (obj.__type === ObjectType.Npc) {
                if (
                    !obj.dead &&
                    obj.height >= GameConfig.player.meleeHeight &&
                    util.sameLayer(obj.layer, this.player.layer & 1)
                ) {
                    const collision = collider.intersectCircle(
                        obj.collider,
                        coll.pos,
                        coll.rad,
                    );
                    if (collision) {
                        hits.push({
                            obj,
                            pen: collision.pen,
                            prio: 1,
                            pos: v2.copy(obj.pos),
                            dir: collision.dir,
                        });
                    }
                }
            } else if (obj.__type === ObjectType.Player) {
                const player = obj;
                if (
                    player.__id !== this.player.__id &&
                    !player.dead &&
                    util.sameLayer(player.layer, this.player.layer)
                ) {
                    const propDisguise = player.propDisguise;
                    const normalized = v2.normalizeSafe(
                        v2.sub((propDisguise ?? player).pos, this.player.pos),
                        v2.create(1, 0),
                    );
                    const collision =
                        propDisguise &&
                        propDisguise.height >= GameConfig.player.meleeHeight
                            ? collider.intersectCircle(
                                  propDisguise.collider,
                                  coll.pos,
                                  coll.rad,
                              )
                            : !propDisguise
                              ? coldet.intersectCircleCircle(
                                    coll.pos,
                                    coll.rad,
                                    player.pos,
                                    player.rad,
                                )
                              : null;
                    if (
                        collision &&
                        math.eqAbs(
                            lineEnd,
                            collisionHelpers.intersectSegmentDist(
                                obstacles,
                                this.player.pos,
                                normalized,
                                lineEnd,
                                GameConfig.player.meleeHeight,
                                this.player.layer,
                                false,
                            ),
                        )
                    ) {
                        hits.push({
                            obj: player,
                            pen: collision.pen,
                            prio: player.teamId === this.player.teamId ? 2 : 0,
                            pos: propDisguise
                                ? v2.add(
                                      coll.pos,
                                      v2.mul(
                                          v2.neg(collision.dir),
                                          coll.rad - collision.pen,
                                      ),
                                  )
                                : v2.copy(player.pos),
                            dir: collision.dir,
                        });
                    }
                }
            }
        }

        if (alreadyHit) {
            for (let i = hits.length - 1; i >= 0; i--) {
                if (alreadyHit.has(hits[i].obj.__id)) hits.splice(i, 1);
            }
        }

        hits.sort((a, b) => {
            return a.prio === b.prio ? b.pen - a.pen : a.prio - b.prio;
        });

        let maxHits = hits.length;
        if (!meleeDef.cleave) maxHits = math.min(maxHits, 1);

        for (let i = 0; i < maxHits; i++) {
            const hit = hits[i];
            const obj = hit.obj;
            alreadyHit?.add(obj.__id);

            if (obj.__type === ObjectType.Obstacle) {
                this.player.punishHideAndSeekWrongPropHit();
                obj.damage({
                    amount: meleeDef.damage * meleeDef.obstacleDamage,
                    gameSourceType: this.activeWeapon,
                    damageType: GameConfig.DamageType.Player,
                    source: this.player,
                    dir: v2.neg(hit.dir),
                    weaponSourceType: this.activeWeapon,
                });
                if (obj.interactable) obj.interact(this.player);
            } else if (obj.__type === ObjectType.Npc) {
                obj.damage({
                    amount: meleeDef.damage * meleeDef.obstacleDamage,
                    gameSourceType: this.activeWeapon,
                    damageType: GameConfig.DamageType.Player,
                    source: this.player,
                    dir: v2.neg(hit.dir),
                    weaponSourceType: this.activeWeapon,
                });
            } else if (
                obj.__type === ObjectType.Player &&
                this.player.game.colorTilesManager.enabled
            ) {
                this.player.game.colorTilesManager.punch(
                    this.player,
                    obj,
                    this.punchPower,
                );
            } else if (obj.__type === ObjectType.Player) {
                const meleeDamage =
                    isAmongUsMiniGame(this.player.game.miniGame) &&
                    this.player.amongUsRole === "impostor" &&
                    this.activeWeapon === "karambit"
                        ? AmongUsRoleDefs.impostor.karambitDamage
                        : meleeDef.damage;
                obj.damage({
                    amount:
                        meleeDamage *
                        (this.player.hasPerk("shaped_glass")
                            ? PerkProperties.shaped_glass.damageMult
                            : 1) *
                        (this.player.hasPerk("melee_striker")
                            ? ((PerkProperties.melee_striker
                                  ?.meleeDamageMult as number) ?? 1)
                            : 1),
                    gameSourceType: this.activeWeapon,
                    damageType: GameConfig.DamageType.Player,
                    source: this.player,
                    dir: hit.dir,
                });
            }
        }
    }

    cookThrowable(): void {
        if (
            this.player.animType === GameConfig.Anim.Cook ||
            this.player.animType === GameConfig.Anim.Throw
        ) {
            return;
        }
        this.player.cancelAction();
        const itemDef = GameObjectDefs[this.activeWeapon];
        assert(
            itemDef.type === "throwable",
            `Invalid projectile type: ${this.activeWeapon}`,
        );

        this.cookingThrowable = true;
        this.cookTicker = 0;

        this.player.playAnim(
            GameConfig.Anim.Cook,
            itemDef.cookable ? itemDef.fuseTime : Infinity,
        );
    }

    throwThrowable(noSpeed?: boolean): void {
        if (!this.cookingThrowable) return;
        this.cookingThrowable = false;

        const cookTime = this.player.debug.throwFast ? 0 : GameConfig.player.cookTime;
        if (this.cookTicker < cookTime) {
            this.player.cancelAnim();
            return;
        }

        const oldThrowableType = this.weapons[GameConfig.WeaponSlot.Throwable].type;
        if (this.player.game.disableAirstrikes && oldThrowableType === "strobe") {
            this.player.cancelAnim();
            this.autoThrowFast = false;
            return;
        }

        const amount = this.player.invManager.get(oldThrowableType as InventoryItem);
        if (amount <= 0) {
            this.autoThrowFast = false;
            return;
        }

        // need to store this incase throwableType gets replaced with its "heavy" variant like snowball => snowball_heavy
        // used to manage inventory since snowball_heavy isnt stored in inventory, when it's thrown you decrement "snowball" from inv

        let throwableType = this.weapons[GameConfig.WeaponSlot.Throwable].type;
        let throwableDef = GameObjectDefs[throwableType];

        assert(throwableDef.type === "throwable");

        if (throwableDef.heavyType && throwableDef.changeTime) {
            if (this.cookTicker >= throwableDef.changeTime) {
                throwableType = throwableDef.heavyType;
                throwableDef = GameObjectDefs[throwableType] as ThrowableDef;
            }
        }
        assert(throwableDef.type === "throwable");

        let multiplier: number;
        if (throwableDef.forceMaxThrowDistance) {
            multiplier = 1;
        } else if (this.curWeapIdx != GameConfig.WeaponSlot.Throwable || noSpeed) {
            // if selected weapon slot is not throwable, that means player switched slots early and velocity needs to be 0
            multiplier = 0;
        } else {
            // default throw strength algorithm, just based on mouse distance from player
            multiplier =
                math.clamp(
                    this.player.toMouseLen,
                    0,
                    GameConfig.player.throwableMaxMouseDist * 1.8,
                ) / 15;
        }

        const throwStr = multiplier * throwableDef.throwPhysics.speed;

        // position of throwing hand
        let pos = v2.add(
            this.player.pos,
            v2.rotate(
                v2.create(0.5, -1.0),
                Math.atan2(this.player.dir.y, this.player.dir.x),
            ),
        );
        let closestDist = Number.MAX_VALUE;
        let spawnPos = v2.copy(pos);
        const spawnHeight = 0.5;

        // clip it to obstacles, similar to bullets
        // so it doesn't spawn inside walls
        const objs = this.player.game.grid.intersectLineSegment(this.player.pos, pos);

        for (let i = 0; i < objs.length; i++) {
            const obj = objs[i];
            if (obj.__type !== ObjectType.Obstacle) continue;

            if (
                obj.dead ||
                !obj.collidable ||
                !util.sameLayer(obj.layer, this.player.layer) ||
                obj.height < spawnHeight
            ) {
                continue;
            }

            const res = collider.intersectSegment(obj.collider, this.player.pos, pos);
            if (res) {
                const colPos = v2.add(res.point, v2.mul(res.normal, 0.01));

                const dist = v2.length(v2.sub(colPos, pos));
                if (dist < closestDist) {
                    closestDist = dist;
                    spawnPos = colPos;
                }
            }
        }

        let dir = v2.copy(this.player.dir);
        // Aim toward a point some distance infront of the player
        if (throwableDef.aimDistance > 0.0) {
            const aimTarget = v2.add(
                this.player.pos,
                v2.mul(this.player.dir, throwableDef.aimDistance),
            );
            dir = v2.normalizeSafe(v2.sub(aimTarget, spawnPos), v2.create(1.0, 0.0));
        }

        // Incorporate some of the player motion into projectile velocity
        const vel = v2.add(
            v2.mul(this.player.moveVel, throwableDef.throwPhysics.playerVelMult),
            // player mouse position is irrelevant for max throwing distance
            v2.mul(dir, throwStr),
        );

        const fuseTime = math.max(
            0.0,
            throwableDef.fuseTime - (throwableDef.cookable ? this.cookTicker : 0),
        );
        const projectile = this.player.game.projectileBarn.addProjectile(
            this.player.__id,
            throwableType,
            spawnPos,
            spawnHeight,
            this.player.layer,
            vel,
            fuseTime,
            GameConfig.DamageType.Player,
            dir,
            oldThrowableType,
        );

        if (oldThrowableType == "strobe" && throwableDef.strikeDelay) {
            const duration = 3;
            const airstrikeOffset = 5;
            let airstrikesLeft = 3;
            let strikeDelay = throwableDef.strikeDelay;

            // Randomize the direction to make strobes less predictable, was not in surviv
            let rotAngle = -Math.PI / 2;
            if (Math.random() < 0.5) {
                rotAngle *= -1;
            }

            if (this.player.hasPerk("broken_arrow")) {
                airstrikesLeft += PerkProperties.broken_arrow.bonusAirstrikes;
            }

            projectile.strobe = {
                timeToPing: strikeDelay,
                airstrikesTotal: airstrikesLeft,
                airstrikesLeft: airstrikesLeft,
                airstrikeTicker: 0,
                airstrikeDelay: duration / airstrikesLeft,
                airstrikeOffset: airstrikeOffset,
                rotAngle: rotAngle,
            };
        }

        const animationDuration = this.player.debug.throwFast
            ? 0.05
            : GameConfig.player.throwTime;
        this.player.playAnim(GameConfig.Anim.Throw, animationDuration);

        /**
         * Remove the throwable from the inventory
         * This will handle showing next throwables or switching weapons if theres none left
         */
        if (!this.player.debug.infiniteThrowables) {
            this.player.invManager.take(oldThrowableType as InventoryItem, 1);
        }
    }

    /**
     * switch weapons slot throwable to the next one in the throwables array
     * only call this method after the inventory state has been updated accordingly, this function only changes the weaponManager.weapons' state
     */
    showNextThrowable(): void {
        const slot = WeaponSlot.Throwable;
        const startingIndex = throwableList.indexOf(this.weapons[slot].type) + 1;
        for (let i = startingIndex; i < startingIndex + throwableList.length; i++) {
            const arrayIndex = i % throwableList.length;
            const type = throwableList[arrayIndex];

            if (!throwableList.includes(type)) {
                continue;
            }

            if (this.player.invManager.has(type as InventoryItem)) {
                this.setWeapon(slot, type, 0);
                return;
            }
        }

        if (this.curWeapIdx === slot) {
            const newSlot = this.weapons[this.lastWeaponIdx].type
                ? this.lastWeaponIdx
                : WeaponSlot.Melee;
            this.setCurWeapIndex(newSlot);
        }
        this.setWeapon(slot, "", 0);
    }
}
