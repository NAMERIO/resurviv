export const PerkProperties = {
    leadership: {
        minBoost: 100,
        scale: 0.25,
    },
    leadership2: {
        minBoost: 100,
    },
    assume_leadership: {
        minBoost: 50,
        scale: 0.15,
    },
    steelskin: {
        scale: 0.4,
        damageReduction: 0.45,
    },
    flak_jacket: {
        scale: 0.1,
        damageReduction: 0.1,
        explosionDamageReduction: 0.9,
    },
    small_arms: {
        scale: -0.25,
    },
    splinter: {
        mainDamageMult: 0.6,
        splitsDamageMult: 0.5,
    },
    ap_rounds: {
        armorPenetration: 0.8,
        obstacleMult: 1.5,
    },
    trick_size: {
        scale: 0.25,
    },
    final_bugle: {
        scaleOnDeath: 0.2,
    },
    broken_arrow: {
        bonusAirstrikes: 2,
    },
    fabricate: {
        refillInterval: 12, // means refill every x seconds
        giveInterval: 0.08, // interval between each grenade being given until the backpack is full
    },
    throw_slow: {
        slowDuration: 1.0,
    },
    low_hp_surge: {
        speedMult: 1.3,
        duration: 1.5,
        threshold: 30,
    },
    mine_master: {
        mineDamageMult: 0.2,
    },
    gotw: {
        scale: 0.2,
        healthRegen: 1, // per second
    },
    field_medic: {
        speedBoost: 1,
    },
    tree_climbing: {
        waterSpeedBoost: 2,
    },
    melee_runner: {
        meleeSpeedMult: 1.25,
    },
    melee_striker: {
        meleeDamageMult: 1.5,
    },
    gun_master: {
        gunDamageMult: 1.1,
    },
    first_hit: {
        firstShieldReduction: 0.25,
        firstShieldBreakMs: 300,
    },
    armor_master: {
        armorBonus: 0.1,
    },
    quick_reload: {
        reloadTimeMult: 0.7,
    },
    bonus_9mm: {
        spreadMul: 1.1,
        speedMult: 1.25,
        distanceMult: 1.25,
    },
    rare_potato: {
        quality: 1,
    },
    high_velocity: {
        speedMult: 1.4,
        distanceMult: 1.3,
    },
    camper: {
        stillTime: 1,
        moveCooldown: 5,
        zoomMult: 1.75,
        speedMult: 1.5,
        damageMult: 1.12,
        spreadMult: 0.5,
    },
    overpressure: {
        spreadMult: 1.15,
        damageMult: 1.1,
        speedMult: 1.1,
        distanceMult: 1.1,
    },
    shaped_glass: {
        damageMult: 2,
        healthMult: 0.2,
    },
    heavy_duty: {
        spreadMult: 0.5,
        speedMult: 1.2,
    },
    // map of ammo type to perk that boosts that ammo
    ammoBonuses: {
        "9mm": ["treat_9mm", "bonus_9mm"],
        "762mm": ["treat_762"],
        "556mm": ["treat_556"],
        "12gauge": ["treat_12g"],
        "45acp": ["bonus_45"],
    } as Record<string, string[]>,
    ammoBonusDamageMult: 1.08,
    phoenix: {
        passiveDamage: 1,
        passiveTickRate: 1,
        healRate: 2,
        healTickRate: 0.5,
        burnImmunity: true,
    },
    pyro: {
        fireRangeMult: 1.2,
        fireDamageMult: 1.2,
    },
};

export interface PerkDef {
    readonly type: "perk";
    name: string;
    lore?: string;
    lootImg: {
        sprite: string;
        tint: number;
        border: string;
        borderTint: number;
        scale: number;
    };
    sound: {
        pickup: string;
    };
    emoteOnPickup?: string;
}

export const PerkDefs: Record<string, PerkDef> = {
    leadership: {
        name: "Leadership",
        lore: "Max adrenaline. But you increased size.",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-leadership.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    leadership2: {
        name: "Leadership",
        lore: "Max adrenaline all time.",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-leadership.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    assume_leadership: {
        name: "Assume Leadership",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-assume-leadership.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    firepower: {
        name: "Firepower",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-firepower.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    gotw: {
        name: "Gift of the Wild",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-gotw.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    windwalk: {
        name: "Windwalk",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-windwalk.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    rare_potato: {
        name: "Rare Potato",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-rare-potato.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    aoe_heal: {
        name: "Mass Medicate",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-aoe-heal.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    endless_ammo: {
        name: "Endless Ammo",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-endless-ammo.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    steelskin: {
        name: "Steelskin",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-steelskin.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    ap_rounds: {
        name: "AP Rounds",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-ap-rounds.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    splinter: {
        name: "Splinter Rounds",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-splinter.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    small_arms: {
        name: "Small Arms",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-small-arms.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    takedown: {
        name: "Takedown",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-takedown.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    field_medic: {
        name: "Field Medic",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-field-medic.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    tree_climbing: {
        name: "Tree Climbing",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-tree-climbing.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    scavenger: {
        name: "Scavenger",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-scavenger.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    scavenger_adv: {
        name: "Master Scavenger",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-scavenger_adv.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    pirate: {
        name: "Pirate's Bounty",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-pirate.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    hunted: {
        name: "The Hunted",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-hunted.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    chambered: {
        name: "One In The Chamber",
        lore: "First and last round in each magazine deal bonus damage. Does not apply to shotguns.",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-chambered.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    martyrdom: {
        name: "Martyrdom",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-martyrdom.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    targeting: {
        name: "Targeting",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-targeting.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    bonus_45: {
        name: ".45 in the Chamber",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-bonus-45.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    broken_arrow: {
        name: "Broken Arrow",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-broken-arrow.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    fabricate: {
        name: "Fabricate",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-fabricate.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    self_revive: {
        name: "Revivify",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-self-revive.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    bonus_9mm: {
        name: "9mm Overpressure",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-bonus-9mm.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    flak_jacket: {
        name: "Flak Jacket",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-flak-jacket.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    explosive: {
        name: "Explosive Rounds",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-explosive.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    bonus_assault: {
        name: "Hollow-Points",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-bonus-assault.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    inspiration: {
        name: "Inspiration",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-inspiration.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: { pickup: "perk_pickup_01" },
    },
    final_bugle: {
        name: "Last Breath",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-final-bugle.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: { pickup: "perk_pickup_01" },
    },
    high_velocity: {
        name: "High-Velocity Rounds",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-high-velocity.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: { pickup: "perk_pickup_01" },
    },

    // Halloween Perks
    halloween_mystery: {
        name: "Trick or Treat?",
        type: "perk",
        lootImg: {
            sprite: "loot-perk-halloween-mystery.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    trick_nothing: {
        name: "One With Nothing",
        type: "perk",
        emoteOnPickup: "emote_trick_nothing",
        lootImg: {
            sprite: "loot-perk-trick-nothing.img",
            tint: 0xffffff,
            border: "loot-circle-outer-04.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    trick_size: {
        name: "Feedership",
        type: "perk",
        emoteOnPickup: "emote_trick_size",
        lootImg: {
            sprite: "loot-perk-trick-size.img",
            tint: 0xffffff,
            border: "loot-circle-outer-04.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    trick_m9: {
        name: "Dev Troll Special",
        type: "perk",
        emoteOnPickup: "emote_trick_m9",
        lootImg: {
            sprite: "loot-perk-trick-m9.img",
            tint: 0xffffff,
            border: "loot-circle-outer-04.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    trick_chatty: {
        name: "Gabby Ghost",
        type: "perk",
        emoteOnPickup: "emote_trick_chatty",
        lootImg: {
            sprite: "loot-perk-trick-chatty.img",
            tint: 0xffffff,
            border: "loot-circle-outer-04.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    trick_drain: {
        name: "That Sucks",
        type: "perk",
        emoteOnPickup: "emote_trick_drain",
        lootImg: {
            sprite: "loot-perk-trick-drain.img",
            tint: 0xffffff,
            border: "loot-circle-outer-04.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    treat_9mm: {
        name: "Candy Corn",
        type: "perk",
        emoteOnPickup: "emote_treat_9mm",
        lootImg: {
            sprite: "loot-perk-treat-9mm.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    treat_12g: {
        name: "Red Jelly Beans",
        type: "perk",
        emoteOnPickup: "emote_treat_12g",
        lootImg: {
            sprite: "loot-perk-treat-12g.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    treat_556: {
        name: "Sour Apple Belt",
        type: "perk",
        emoteOnPickup: "emote_treat_556",
        lootImg: {
            sprite: "loot-perk-treat-556.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    treat_762: {
        name: "Blueberry Taffy",
        type: "perk",
        emoteOnPickup: "emote_treat_762",
        lootImg: {
            sprite: "loot-perk-treat-762.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    treat_super: {
        name: "Full Size OKAMI Bar",
        type: "perk",
        emoteOnPickup: "emote_treat_super",
        lootImg: {
            sprite: "loot-perk-treat-super.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },

    // Cosmetic Perks
    turkey_shoot: {
        name: "Perky Shoot",
        type: "perk",
        emoteOnPickup: "emote_turkeyanimal",
        lootImg: {
            sprite: "loot-perk-turkey_shoot.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    melee_runner: {
        name: "Melee Runner",
        type: "perk",
        lore: "Move 20% faster while your melee is equipped.",
        lootImg: {
            sprite: "loot-perk-melee-runner.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    throw_slow: {
        name: "Sticky Throw",
        type: "perk",
        lore: "Your throwables briefly slow enemies they hit.",
        lootImg: {
            sprite: "loot-perk-sticky-throw.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    low_hp_surge: {
        name: "Last Stand",
        type: "perk",
        lore: "Gain a short burst of speed when you drop below 30 HP.",
        lootImg: {
            sprite: "loot-perk-low-hp-surge.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    melee_striker: {
        name: "Melee Striker",
        type: "perk",
        lore: "Your melee attacks deal 50% more damage.",
        lootImg: {
            sprite: "loot-perk-melee-striker.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    gun_master: {
        name: "Gun Master",
        type: "perk",
        lore: "Your guns deal 10% more damage.",
        lootImg: {
            sprite: "loot-perk-gun-master.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    first_hit: {
        name: "First Shield",
        type: "perk",
        lore: "When at full health, the first hit you take deals 25% less damage.",
        lootImg: {
            sprite: "loot-perk-shield.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    armor_master: {
        name: "Armor Master",
        type: "perk",
        lore: "Your helmet and chest reduce 10% more damage.",
        lootImg: {
            sprite: "loot-perk-armor_master.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    quick_reload: {
        name: "Quick Reload",
        type: "perk",
        lore: "Reloads weapons 30% faster (does not affect SPAS-12, M1100, or M1014)",
        lootImg: {
            sprite: "loot-perk-quick-reload.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    mine_master: {
        name: "Mine Master",
        type: "perk",
        lore: "Take 80% less damage from mines and gain an extra mine when you kill someone with a mine.",
        lootImg: {
            sprite: "loot-perk-mine-master.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    streak_invigorated_effect: {
        name: "Invigorated",
        type: "perk",
        lore: "Shoot and quick switch twice as fast with no gun slowdown, but take 50% more damage.",
        lootImg: {
            sprite: "loot-perk-rapid-bullet.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xff4400,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    streak_bloodlust_effect: {
        name: "Bloodlust",
        type: "perk",
        lore: "Faster movement and reloading with health regen. Kills stack the effects.",
        lootImg: {
            sprite: "loot-perk-takedown.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xcc0022,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    streak_juggernaut_effect: {
        name: "Juggernaut",
        type: "perk",
        lore: "Take 30% less damage and regenerate health for a limited time!",
        lootImg: {
            sprite: "loot-perk-steelskin.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xff0000,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    phoenix: {
        name: "Phoenix",
        type: "perk",
        lore: "Heal from fire, lava, or burning effect. Take small passive damage on land. Immune to burn DoT and Flamethrower.",
        lootImg: {
            sprite: "loot-perk-phoenix.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    pyro: {
        name: "Pyro",
        type: "perk",
        lore: "Increases the range and damage of the Flamethrower and any weapon modified by Nitro Lace by 20%.",
        lootImg: {
            sprite: "loot-perk-pyro.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    camper: {
        name: "Camper",
        type: "perk",
        lore: "Stand still for 1 second to gain scope zoom, bullet speed, damage and accuracy. Moving breaks it for 5 seconds.",
        lootImg: {
            sprite: "loot-perk-camper.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    overpressure: {
        name: "Overpressure",
        type: "perk",
        lore: "More bullet damage, speed and range, but more spread.",
        lootImg: {
            sprite: "loot-perk-overpressure.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    shaped_glass: {
        name: "Shaped Glass",
        type: "perk",
        lore: "Deal 100% more base damage, but have only 20% of your maximum health.",
        lootImg: {
            sprite: "loot-perk-shaped-glass.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    heavy_duty: {
        name: "Heavy Duty Attachments",
        type: "perk",
        lore: "Half the spread, faster bullets and thicker tracers.",
        lootImg: {
            sprite: "loot-perk-heavy-duty.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0xffffff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    streak_specter_effect: {
        name: "Specter",
        type: "perk",
        lore: "Move faster and phase through objects, but not walls. Phasing cancels healing and reloading.",
        lootImg: {
            sprite: "loot-perk-specter.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0x55ccff,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
    streak_vanish_effect: {
        name: "Vanish",
        type: "perk",
        lore: "Invisible, faster and able to move through walls above ground until the effect ends or you shoot.",
        lootImg: {
            sprite: "loot-perk-vanish.img",
            tint: 0xffffff,
            border: "loot-circle-outer-03.img",
            borderTint: 0x8899aa,
            scale: 0.275,
        },
        sound: {
            pickup: "perk_pickup_01",
        },
    },
};
