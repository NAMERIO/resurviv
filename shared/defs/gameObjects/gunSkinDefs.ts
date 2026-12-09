import { Rarity } from "../../gameConfig";

export interface GunSkinDef {
    readonly type: "gun_skin";
    name: string;
    lore?: string;
    rarity: Rarity;
    gunType: string;
    worldImg: {
        sprite: string;
        onLoadComplete?: string;
        tint?: number;
    };
}

export const GunSkinDefs: Record<string, GunSkinDef> = {
    mosin_gilded: {
        type: "gun_skin",
        name: "Gilded Mosin",
        rarity: Rarity.Mythic,
        gunType: "mosin",
        worldImg: {
            sprite: "gun-mosin-gilded.img",
        },
    },
    mosin_camo: {
        type: "gun_skin",
        name: "Camo Mosin",
        rarity: Rarity.Epic,
        gunType: "mosin",
        worldImg: {
            sprite: "gun-mosin-camo.img",
        },
    },
    spas16_jackolantern: {
        type: "gun_skin",
        name: "Jack-o'-Lantern SPAS-12",
        lore: "Carved fresh every Halloween. Loaded with candy corn.",
        rarity: Rarity.Mythic,
        gunType: "spas12",
        worldImg: {
            sprite: "gun-spas16-jackolantern.img",
        },
    },
    spas16_gilded: {
        type: "gun_skin",
        name: "Gilded SPAS-12",
        lore: "Covered in a layer of gold. Shines brighter than the sun.",
        rarity: Rarity.Mythic,
        gunType: "spas12",
        worldImg: {
            sprite: "gun-spas16-gilded.img",
        },
    },
    spas16_crimson: {
        type: "gun_skin",
        name: "Crimson SPAS-12",
        lore: "Drenched in a deep crimson hue. Strikes fear into the hearts of enemies.",
        rarity: Rarity.Mythic,
        gunType: "spas12",
        worldImg: {
            sprite: "gun-spas16-crimson.img",
        },
    },
    mp220_candycane: {
        type: "gun_skin",
        name: "Candy Cane MP220",
        lore: "Two barrels, twice the sugar.",
        rarity: Rarity.Rare,
        gunType: "mp220",
        worldImg: {
            sprite: "gun-mp220-candycane.img",
        },
    },
    mosin_frostbite: {
        type: "gun_skin",
        name: "Frostbite Mosin",
        lore: "One shot and they're out cold.",
        rarity: Rarity.Epic,
        gunType: "mosin",
        worldImg: {
            sprite: "gun-mosin-frostbite.img",
        },
    },
    vector_kitsune: {
        type: "gun_skin",
        name: "Kitsune Vector",
        lore: "Quick, clever and always hungry.",
        rarity: Rarity.Epic,
        gunType: "vector",
        worldImg: {
            sprite: "gun-vector-kitsune.img",
        },
    },
    scar_pharaoh: {
        type: "gun_skin",
        name: "Pharaoh SCAR-H",
        lore: "Buried with a king. Dug up for you.",
        rarity: Rarity.Mythic,
        gunType: "scar",
        worldImg: {
            sprite: "gun-scar-pharaoh.img",
        },
    },
};
