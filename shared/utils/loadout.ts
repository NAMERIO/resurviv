import { z } from "zod";

import { GameObjectDefs } from "../defs/gameObjectDefs";
import {
    DamageStreakDefs,
    DefaultStreakType,
} from "../defs/gameObjects/damageStreakDefs";
import { UnlockDefs } from "../defs/gameObjects/unlockDefs";
import { GameConfig } from "../gameConfig";
import { deepEqual } from "./deepEqual";

export type Item = {
    id?: string;
    type: string;
    timeAcquired: number;
    source: string;
    maker: string;
    kills: number;
    wins: number;
    holders: number;
    status?: ItemStatus;
    ackd?: ItemStatus.Ackd;
    ticketLocked?: boolean;
};

export const loadoutSchema = z.object({
    outfit: z.string(),
    melee: z.string(),
    heal: z.string(),
    boost: z.string(),
    death_effect: z.string(),
    player_icon: z.string(),
    primary: z.string(),
    secondary: z.string(),
    perk: z.string(),
    streak: z.string(),
    gun_skins: z.array(z.string()).default([]),
    crosshair: z.object({
        type: z.string(),
        color: z.number(),
        size: z.string(),
        stroke: z.string(),
        thickness: z.string().default("0.00"),
    }),
    emotes: z.array(z.string()).min(6).max(10),
});

export type Loadout = z.infer<typeof loadoutSchema>;
export type Crosshair = Loadout["crosshair"];

export enum ItemStatus {
    New,
    Confirmed,
    Ackd,
}

export const loadout = {
    ItemStatus,
    validate: (userLoadout: Loadout): Loadout => {
        const getGameType = (type: string, gameType: string, defaultValue: string) => {
            const def = GameObjectDefs[gameType];
            if (def && def.type == type) {
                return gameType;
            }
            return defaultValue;
        };
        const getFloat = (flt: string, defaultValue: number) => {
            const val = parseFloat(flt);
            if (Number.isNaN(val)) {
                return defaultValue;
            }
            return val;
        };
        const mergedLoadout = {
            ...{
                crosshair: {
                    type: "",
                    color: 0xffffff,
                    size: 1,
                    stroke: 0,
                    thickness: 0,
                },
                emotes: [],
                streak: DefaultStreakType,
                gun_skins: [],
            },
            ...userLoadout,
        } as Loadout;
        const validatedLoadout: Loadout = {
            outfit: getGameType("outfit", mergedLoadout.outfit, "outfitBase"),
            melee: getGameType("melee", mergedLoadout.melee, "fists"),
            heal: getGameType("heal_effect", mergedLoadout.heal, "heal_basic"),
            boost: getGameType("boost_effect", mergedLoadout.boost, "boost_basic"),
            death_effect: getGameType(
                "death_effect",
                mergedLoadout.death_effect,
                "death_basic",
            ),
            player_icon: getGameType("emote", mergedLoadout.player_icon, ""),
            primary: getGameType("gun", mergedLoadout.primary, "mosin"),
            secondary: getGameType("gun", mergedLoadout.secondary, "mosin"),
            perk: getGameType("perk", mergedLoadout.perk, ""),
            streak: DamageStreakDefs[mergedLoadout.streak]
                ? mergedLoadout.streak
                : DefaultStreakType,
            gun_skins: [],
            crosshair: {
                type:
                    mergedLoadout.crosshair.type === "crosshair_custom_image"
                        ? "crosshair_custom_image"
                        : getGameType(
                              "crosshair",
                              mergedLoadout.crosshair.type,
                              "crosshair_default",
                          ),
                color:
                    parseInt(mergedLoadout.crosshair.color as unknown as string) ||
                    0xffffff,
                size: getFloat(mergedLoadout.crosshair.size, 1).toFixed(2),
                stroke: getFloat(mergedLoadout.crosshair.stroke, 0).toFixed(2),
                thickness: getFloat(mergedLoadout.crosshair.thickness, 0).toFixed(2),
            },
            emotes: [] as string[],
        };

        const gunSkins = Array.isArray(mergedLoadout.gun_skins)
            ? mergedLoadout.gun_skins
            : [];
        const equippedGuns = [validatedLoadout.primary, validatedLoadout.secondary];
        const hasSlotLayout = gunSkins.length === equippedGuns.length;
        for (let slot = 0; slot < equippedGuns.length; slot++) {
            const skinType = hasSlotLayout
                ? gunSkins[slot]
                : gunSkins.find((legacySkinType) => {
                      const skinDef = GameObjectDefs[legacySkinType];
                      return (
                          skinDef?.type === "gun_skin" &&
                          skinDef.gunType === equippedGuns[slot]
                      );
                  });
            const skinDef = GameObjectDefs[skinType || ""];
            validatedLoadout.gun_skins.push(
                skinDef?.type === "gun_skin" && skinDef.gunType === equippedGuns[slot]
                    ? skinType!
                    : "",
            );
        }

        const defaultEmotes = GameConfig.defaultEmoteLoadout.slice();
        for (let i = 0; i < GameConfig.EmoteSlot.Count; i++) {
            const inputEmote =
                i < mergedLoadout.emotes.length ? mergedLoadout.emotes[i] : "";
            validatedLoadout.emotes.push(
                getGameType("emote", inputEmote, defaultEmotes[i]),
            );
        }
        return validatedLoadout;
    },
    validateWithAvailableItems: (userLoadout: Loadout, userItems: { type: string }[]) => {
        const unlockedItems = new Set([
            ...(userItems?.map((item) => item.type) || []),
            ...UnlockDefs.unlock_default.unlocks,
        ]);
        const checkTypeExists = (type: string) => {
            if (type && unlockedItems.has(type)) {
                return type;
            }
            return "";
        };
        const newLoadout: Loadout = {
            ...{
                crosshair: {},
                emotes: [],
            },
            ...userLoadout,
        };
        const itemsToCheck = [
            "outfit",
            "melee",
            "primary",
            "secondary",
            "heal",
            "boost",
            "death_effect",
            "player_icon",
            "perk",
        ] as const;

        itemsToCheck.forEach((item) => {
            newLoadout[item] = checkTypeExists(newLoadout[item]);
        });
        newLoadout.gun_skins = (newLoadout.gun_skins || [])
            .map((skin) => checkTypeExists(skin))
            .slice(0, 2);

        // streak uses DamageStreakDefs keys, not GameObjectDefs
        if (!newLoadout.streak || !DamageStreakDefs[newLoadout.streak]) {
            newLoadout.streak = DefaultStreakType;
        }

        if (newLoadout.crosshair.type === "crosshair_custom_image") {
        } else {
            newLoadout.crosshair.type = checkTypeExists(newLoadout.crosshair.type);
        }

        newLoadout.emotes = newLoadout.emotes.map((emote) => checkTypeExists(emote));

        return loadout.validate(newLoadout);
    },
    defaultLoadout: () => loadout.validate({} as Loadout),
    modified: (a: Loadout, b: Loadout) => !deepEqual(a, b),
    getUserAvailableItems: (heroItems: Item[]) => {
        const items: typeof heroItems = [];
        // Add default items
        const unlockDefaultDef =
            GameObjectDefs.unlock_default as unknown as (typeof UnlockDefs)["unlock_default"];
        for (let i = 0; i < unlockDefaultDef.unlocks.length; i++) {
            const unlock = unlockDefaultDef.unlocks[i];
            items.push({
                type: unlock,
                source: "unlock_default",
                timeAcquired: 0,
                maker: "Stock",
                kills: 0,
                wins: 0,
                holders: 1,
                ackd: loadout.ItemStatus.Ackd,
            });
        }
        items.push({
            type: "crosshair_custom_image",
            source: "custom",
            timeAcquired: 0,
            maker: "Stock",
            kills: 0,
            wins: 0,
            holders: 1,
            ackd: loadout.ItemStatus.Ackd,
        });
        for (let i = 0; i < heroItems.length; i++) {
            items.push(heroItems[i]);
        }
        return items;
    },
};
export default loadout;
