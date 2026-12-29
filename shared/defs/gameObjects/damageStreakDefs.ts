export interface DamageStreakDef {
    readonly type: "streak";
    readonly name: string;
    readonly lore: string;
    readonly rewardType: "perk" | "gun" | "dash" | "role";
    readonly rewardItem: string;
    readonly duration: number;
    readonly dashDistance?: number;
    readonly dashDamage?: number;
    readonly dashBoostDuration?: number;
    readonly damageRequirement?: number;
    readonly cooldown?: number;
    readonly lootImg: {
        sprite: string;
        tint: number;
        border: string;
        borderTint: number;
        scale: number;
    };
    readonly sound: {
        activate: string;
    };
}

export const StreakThresholds = {
    firstActivation: 300,
    increment: 400,
    get(activationIndex: number): number {
        return (
            StreakThresholds.firstActivation +
            activationIndex * StreakThresholds.increment
        );
    },
};

export const DamageStreakDefs: Record<string, DamageStreakDef> = {
    streak_invigorated: {
        type: "streak",
        name: "Invigorated",
        lore: "Shoot and quick switch twice as fast with no gun slowdown for 10 seconds, but take 50% more damage.",
        rewardType: "perk",
        rewardItem: "streak_invigorated_effect",
        duration: 10,
        lootImg: {
            sprite: "loot-perk-rapid-bullet.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xff4400,
            scale: 0.275,
        },
        sound: { activate: "perk_pickup_01" },
    },
    streak_heavy_hitter: {
        type: "streak",
        name: "Heavy Hitter",
        lore: "Obtain a Rainbow Blaster for 10 seconds!",
        rewardType: "gun",
        rewardItem: "rainbow_blaster",
        duration: 10,
        lootImg: {
            sprite: "loot-weapon-rainbow-blaster.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffaa00,
            scale: 0.275,
        },
        sound: { activate: "perk_pickup_01" },
    },
    streak_juggernaut: {
        type: "streak",
        name: "Juggernaut",
        lore: "Take 30% less damage and regenerate 5 health per second for 10 seconds!",
        rewardType: "perk",
        rewardItem: "streak_juggernaut_effect",
        duration: 10,
        lootImg: {
            sprite: "loot-perk-aoe-heal.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xff0000,
            scale: 0.275,
        },
        sound: { activate: "perk_pickup_01" },
    },
    streak_dash: {
        type: "streak",
        name: "Dash",
        lore: "Dash in your movement direction, or forward while standing still. Deals 50 damage to players you hit, then gives +15% speed for 3 seconds.",
        rewardType: "dash",
        rewardItem: "",
        duration: 0.3,
        dashDistance: 14,
        dashDamage: 50,
        dashBoostDuration: 3,
        damageRequirement: 225,
        lootImg: {
            sprite: "loot-perk-dash.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0x55ccff,
            scale: 0.275,
        },
        sound: { activate: "perk_pickup_01" },
    },
    streak_specter: {
        type: "streak",
        name: "Specter",
        lore: "+15% speed and phase through objects for 10 seconds, but not walls. Phasing cancels healing and reloading.",
        rewardType: "perk",
        rewardItem: "streak_specter_effect",
        duration: 10,
        damageRequirement: 400,
        lootImg: {
            sprite: "loot-perk-specter.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0x55ccff,
            scale: 0.275,
        },
        sound: { activate: "perk_pickup_01" },
    },
    streak_vanish: {
        type: "streak",
        name: "Vanish",
        lore: "Pop smoke, go invisible and move through walls with +20% speed for 1.5 seconds, or until you shoot. Can't pass through walls underground.",
        rewardType: "perk",
        rewardItem: "streak_vanish_effect",
        duration: 1.5,
        damageRequirement: 225,
        cooldown: 5,
        lootImg: {
            sprite: "loot-perk-vanish.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0x8899aa,
            scale: 0.275,
        },
        sound: { activate: "perk_pickup_01" },
    },
    streak_samurai: {
        type: "streak",
        name: "Samurai",
        lore: "Gain windwalk, melee runner, juggernaut, but become confined to a katana. Swing just before a bullet lands to send it back. Immune to snow.",
        rewardType: "role",
        rewardItem: "samurai",
        duration: 10,
        lootImg: {
            sprite: "loot-perk-samurai.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0x55ccff,
            scale: 0.275,
        },
        sound: { activate: "perk_pickup_01" },
    },
    streak_bloodlust: {
        type: "streak",
        name: "Bloodlust",
        lore: "+7.5% movement and reload speed and 4 health per second for 10 seconds. Each kill stacks the effects and adds 3 seconds.",
        rewardType: "perk",
        rewardItem: "streak_bloodlust_effect",
        duration: 10,
        damageRequirement: 400,
        lootImg: {
            sprite: "loot-perk-takedown.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xcc0022,
            scale: 0.275,
        },
        sound: { activate: "perk_pickup_01" },
    },
};

export const DefaultStreakType = "streak_invigorated";

export const DamageStreakProperties = {
    streak_invigorated_effect: {
        fireDelayMult: 0.5,
        switchDelayMult: 0.5,
        damageTakenMult: 1.5,
    },
    streak_bloodlust_effect: {
        moveSpeedPerStack: 0.075,
        reloadSpeedPerStack: 0.075,
        healthRegenPerStack: 4,
        killDuration: 3,
        maxDuration: 60,
    },
    streak_dash_boost: {
        speedMult: 1.15,
    },
    streak_juggernaut_effect: {
        damageReduction: 0.3,
        healthRegen: 5,
    },
    streak_specter_effect: {
        speedMult: 1.15,
    },
    streak_vanish_effect: {
        speedMult: 1.2,
    },
};
