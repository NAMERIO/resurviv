import { GameObjectDefs } from "../../../shared/defs/gameObjectDefs";
import type { GunDef } from "../../../shared/defs/gameObjects/gunDefs";
import { UnlockDefs } from "../../../shared/defs/gameObjects/unlockDefs";
import { GameConfig, WeaponSlot } from "../../../shared/gameConfig";
import { ObjectType } from "../../../shared/net/objectSerializeFns";
import { isBattleRoyaleMapName } from "../battleroyale/helpers";
import type { Player } from "../game/objects/player";
import { GamePlugin, type PlayerDamageEvent } from "../game/pluginManager";
import { isAmongUsMiniGame } from "../game/privateLobbyMiniGames";

/**
 * Checks if an item is present in the player's loadout
 */
export const isItemInLoadout = (
    item: string,
    category: string,
    ownedItems?: Set<string>,
) => {
    if (ownedItems && !ownedItems.has(item)) return false;
    // Commented out to allow restricted items to work
    if (!UnlockDefs.unlock_default.unlocks.includes(item)) return false;

    const def = GameObjectDefs[item];
    if (!def || def.type !== category) return false;

    return true;
};

export function onPlayerJoin(data: Player) {
    if (isBattleRoyaleMapName(data.game.mapName)) return;

    data.scope =
        isAmongUsMiniGame(data.game.miniGame) || data.game.map.amongUsMode
            ? "1xscope"
            : "4xscope";
    data.zoom = data.scopeZoomRadius[data.scope];
    data.boost = 100;
    data.weaponManager.setCurWeapIndex(WeaponSlot.Primary);
    if (!isAmongUsMiniGame(data.game.miniGame) && !data.game.map.amongUsMode) {
        data.addPerk("endless_ammo", false);
        if (!data.game.map.perkMode) data.addPerk("takedown", false);
    }
}

const perks = [
    "broken_arrow",
    "steelskin",
    "leadership",
    "flak_jacket",
    "martyrdom",
    "fabricate",
    "explosive",
    "tree_climbing",
    "windwalk",
    "splinter",
    "small_arms",
    "field_medic",
    "scavenger",
    "chambered",
];

const droppablePerks = ["ap_rounds", "self_revive", "pyro", "phoenix"];

export function onPlayerKill(data: Omit<PlayerDamageEvent, "amount">) {
    if (data.player.perkSelectionPending) return;
    if (isBattleRoyaleMapName(data.player.game.mapName)) return;

    const amongUsMode =
        isAmongUsMiniGame(data.player.game.miniGame) || data.player.game.map.amongUsMode;

    if (data.player.game.aliveCount < 5) {
        data.player.game.playerBarn.emotes.push({
            playerId: 0,
            pos: data.player.pos,
            type: "ping_death",
            isPing: true,
            itemType: "",
        });
    }

    // remove all perks but drop droppable ones
    data.player.perks.forEach((perk) => {
        if (
            !amongUsMode &&
            !data.player.game.disablePerks &&
            droppablePerks.includes(perk.type)
        ) {
            data.player.game.lootBarn.addLoot(
                perk.type,
                data.player.pos,
                data.player.layer,
                1,
            );
        }
        data.player.removePerk(perk.type);
    });

    // drop a new perk
    if (
        !amongUsMode &&
        !data.player.game.disablePerks &&
        !data.player.game.noLoot &&
        data.source?.__id !== data.player.__id &&
        data.damageType !== GameConfig.DamageType.Bleeding &&
        Math.random() < 0.4
    ) {
        const perk = perks[Math.floor(Math.random() * perks.length)];
        data.player.game.lootBarn.addLoot(perk, data.player.pos, data.player.layer, 1);
    }

    let normalHelmet = ["helmet01", "helmet02", "helmet03"].includes(data.player.helmet);
    data.player.backpack = "backpack00";
    data.player.scope = "1xscope";
    data.player.helmet = normalHelmet ? "" : data.player.helmet;
    data.player.chest = "";

    if (isItemInLoadout(data.player.outfit, "outfit")) {
        data.player.outfit = "outfitBase";
    }

    data.player.weaponManager.setCurWeapIndex(WeaponSlot.Melee);

    // clear inventory to prevent loot from dropping;
    data.player.invManager.emptyAll();

    {
        // don't drop the melee weapon if it's selected from the loadout
        if (isItemInLoadout(data.player.weapons[WeaponSlot.Melee].type, "melee")) {
            data.player.weapons[WeaponSlot.Melee].type = "fists";
        }
        const primary = data.player.weapons[WeaponSlot.Primary];
        if (isItemInLoadout(primary.type, "gun")) {
            primary.type = "";
            primary.ammo = 0;
            primary.cooldown = 0;
        }

        const secondary = data.player.weapons[WeaponSlot.Secondary];
        if (isItemInLoadout(secondary.type, "gun")) {
            secondary.type = "";
            secondary.ammo = 0;
            secondary.cooldown = 0;
        }
    }

    // give the killer nades and gun ammo and inventory ammo
    if (data.source?.__type === ObjectType.Player && !data.player.game.noLoot) {
        const killer = data.source;
        if (killer.inventory["frag"] == 0) {
            killer.weapons[WeaponSlot.Throwable].type = "frag";
        }
        killer.invManager.set("frag", Math.min(killer.inventory["frag"] + 3, 9));
        killer.invManager.set("mirv", Math.min(killer.inventory["mirv"] + 1, 3));

        if (Math.random() < 0.2) {
            const strobeChance =
                !data.player.game.disableAirstrikes &&
                Math.random() < (data.player.game.mapName === "desert" ? 0.6 : 0.2);
            if (strobeChance) {
                killer.invManager.set(
                    "strobe",
                    Math.min(killer.inventory["strobe"] + 1, 1),
                );
            } else {
                killer.invManager.set("mine", Math.min(killer.inventory["mine"] + 1, 2));
            }
        }

        if (
            data.player.game.mapName === "snow" ||
            data.player.game.mapName === "woods_snow"
        ) {
            killer.invManager.set(
                "snowball",
                Math.min(killer.inventory["snowball"] + 3, 8),
            );
        }
        // killer.invManager.set(
        //     "nitroLace",
        //     Math.min(killer.inventory["nitroLace"] + 1, 15),
        // );

        killer.inventoryDirty = true;
        killer.weapsDirty = true;

        function loadAmmo(slot: WeaponSlot) {
            const weapon = killer.weapons[slot];
            if (weapon.type) {
                const gunDef = GameObjectDefs[weapon.type] as GunDef;
                if (killer.hasPerk("firepower")) {
                    killer.weapons[slot] = {
                        ...weapon,
                        ammo: calculateAmmoToGive(
                            weapon.type,
                            weapon.ammo,
                            gunDef.extendedClip,
                        ),
                    };
                } else {
                    killer.weapons[slot] = {
                        ...weapon,
                        ammo: calculateAmmoToGive(
                            weapon.type,
                            weapon.ammo,
                            gunDef.maxClip,
                        ),
                    };
                }
            }
        }

        loadAmmo(WeaponSlot.Primary);
        loadAmmo(WeaponSlot.Secondary);
    }
}

export default class DeathMatchPlugin extends GamePlugin {
    protected override initListeners(): void {
        this.on("playerJoin", onPlayerJoin);
        this.on("playerKill", onPlayerKill);
    }
}

const customReloadPercentage: Record<string, number> = {
    sv98: 10,
    awm: 0,
    pkp: 30,
    lasr_gun: 7,
    lasr_gun_dual: 14,
};
function calculateAmmoToGive(type: string, currAmmo: number, maxClip: number): number {
    const amount = customReloadPercentage[type] ?? 50;
    if (amount === 0) return currAmmo;
    return Math.floor(Math.min(currAmmo + (maxClip * amount) / 100, maxClip));
}
