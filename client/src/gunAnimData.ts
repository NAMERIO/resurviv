import { GameObjectDefs } from "../../shared/defs/gameObjectDefs";
import type { GunDef } from "../../shared/defs/gameObjects/gunDefs";
import { math } from "../../shared/utils/math";
import { type Vec2, v2 } from "../../shared/utils/v2";
import {
    type AnimDef,
    type AnimImage,
    Animations,
    Bones,
    effect,
    frame,
    IdlePoses,
    Pose,
} from "./animData";

type ReloadStyle =
    | { kind: "mag"; prop: string; well: number }
    | { kind: "lmg" }
    | { kind: "pistol"; prop: string }
    | { kind: "revolver"; prop: string }
    | { kind: "shell"; prop: string }
    | { kind: "break"; prop: string }
    | { kind: "round"; prop: string }
    | { kind: "clip"; prop: string };

type CycleStyle = "bolt" | "pump" | "lever";

interface GunAnimDef {
    reload: ReloadStyle;
    reloadAlt?: ReloadStyle;
    cycle?: CycleStyle;
}

const mag = (name: string) => `gun-mag-${name}.img`;
const ammo = (name: string) => `gun-ammo-${name}.img`;

const magSwap = (name: string, well: number): ReloadStyle => ({
    kind: "mag",
    prop: mag(name),
    well,
});

const GunAnimDefs: Record<string, GunAnimDef> = {
    mp5: { reload: magSwap("smg", 8) },
    mac10: { reload: magSwap("smg", 0) },
    ump9: { reload: magSwap("smg", 8) },
    vector: { reload: magSwap("smg", 7) },
    vector45: { reload: magSwap("smg", 7) },
    scorpion: { reload: magSwap("smg", 7) },
    m1a1: { reload: magSwap("smg", 9) },
    vss: { reload: magSwap("sniper", 10) },
    hk416: { reload: magSwap("ar", 11) },
    m4a1: { reload: magSwap("ar", 11) },
    mk12: { reload: magSwap("ar", 11) },
    l86: { reload: magSwap("ar", 11) },
    famas: { reload: magSwap("ar", -8) },
    scar: { reload: magSwap("ar", 11) },
    imbel: { reload: magSwap("ar", 11) },
    ak47: { reload: magSwap("ak", 11) },
    an94: { reload: magSwap("ak", 11) },
    groza: { reload: magSwap("ak", -8) },
    grozas: { reload: magSwap("ak", -8) },
    m39: { reload: magSwap("dmr", 11) },
    svd: { reload: magSwap("dmr", 11) },
    svd_winter: { reload: magSwap("dmr", 11) },
    scarssr: { reload: magSwap("dmr", 11) },
    mkg45: { reload: magSwap("dmr", 10) },
    bar: { reload: magSwap("dmr", 11) },
    m249: { reload: { kind: "lmg" } },
    pkp: { reload: { kind: "lmg" } },
    qbb97: { reload: { kind: "lmg" } },
    dp28: { reload: { kind: "lmg" } },
    potato_smg: { reload: { kind: "lmg" } },
    sv98: { reload: magSwap("sniper", 11), cycle: "bolt" },
    sv98_winter: { reload: magSwap("sniper", 11), cycle: "bolt" },
    awc: { reload: magSwap("sniper", 11), cycle: "bolt" },
    awc_winter: { reload: magSwap("sniper", 11), cycle: "bolt" },
    blr: { reload: magSwap("sniper", 10), cycle: "lever" },
    mosin: {
        reload: { kind: "round", prop: ammo("round") },
        reloadAlt: { kind: "clip", prop: ammo("clip") },
        cycle: "bolt",
    },
    scout_elite: {
        reload: { kind: "round", prop: ammo("round") },
        reloadAlt: { kind: "clip", prop: ammo("clip") },
        cycle: "bolt",
    },
    model94: { reload: { kind: "round", prop: ammo("round") }, cycle: "lever" },
    garand: { reload: { kind: "clip", prop: ammo("enbloc") } },
    m870: { reload: { kind: "shell", prop: ammo("shell") }, cycle: "pump" },
    spas12: { reload: { kind: "shell", prop: ammo("shell") }, cycle: "pump" },
    m1100: { reload: { kind: "shell", prop: ammo("shell") } },
    m1014: { reload: { kind: "shell", prop: ammo("shell") } },
    saiga: { reload: magSwap("shotgun", 11) },
    spas16: { reload: magSwap("shotgun", 11) },
    usas: { reload: magSwap("drum", 12) },
    mp220: { reload: { kind: "break", prop: ammo("shells") } },
    m79: { reload: { kind: "break", prop: ammo("40mm") } },
    m9: { reload: { kind: "pistol", prop: mag("pistol") } },
    glock: { reload: { kind: "pistol", prop: mag("pistol") } },
    p30l: { reload: { kind: "pistol", prop: mag("pistol") } },
    m1911: { reload: { kind: "pistol", prop: mag("pistol") } },
    deagle: { reload: { kind: "pistol", prop: mag("pistol") } },
    m93r: { reload: magSwap("pistol", 0) },
    ot38: { reload: { kind: "revolver", prop: ammo("speedloader") } },
    ots38: { reload: { kind: "revolver", prop: ammo("speedloader") } },
    colt45: { reload: { kind: "revolver", prop: ammo("speedloader") } },
};

export const DroppedMagSprites = [
    mag("ar"),
    mag("ak"),
    mag("smg"),
    mag("pistol"),
    mag("dmr"),
    mag("sniper"),
    mag("shotgun"),
    mag("drum"),
    "gun-m249-bot-01.img",
    "gun-pkp-bot-01.img",
    "gun-qbb97-bot-01.img",
    "gun-dp28-top-01.img",
    "gun-potato-smg-top-01.img",
];

const PROP_SCALE = v2.create(0.3, 0.3);
const POUCH = v2.create(10, -14);

interface GunFrame {
    t: number;
    l: Vec2;
    r: Vec2;
    rRot?: number;
    lRot?: number;
    easing?: (t: number) => number;
}

interface GunRig {
    def: GunDef;
    restL: Vec2;
    restR: Vec2;
    leftHandOffset: Vec2;
}

function gunRig(type: string): GunRig {
    const def = GameObjectDefs[type] as GunDef;
    const pose = def.pistol
        ? IdlePoses.pistol
        : def.isBullpup
          ? IdlePoses.bullpup
          : def.isLauncher
            ? IdlePoses.launcher
            : IdlePoses.rifle;
    const leftHandOffset = def.worldImg.leftHandOffset ?? v2.create(0, 0);
    return {
        def,
        restL: v2.add(pose[Bones.HandL]!.pivot, leftHandOffset),
        restR: pose[Bones.HandR]!.pivot,
        leftHandOffset,
    };
}

function buildKeyframes(rig: GunRig, duration: number, frames: GunFrame[]) {
    return frames.map((f) =>
        frame(
            f.t * duration,
            {
                [Bones.HandL]: new Pose(
                    v2.create(0, 0),
                    f.lRot ?? 0,
                    v2.sub(f.l, rig.leftHandOffset),
                ),
                [Bones.HandR]: new Pose(v2.create(0, 0), f.rRot ?? 0, f.r),
            },
            f.easing,
        ),
    );
}

function propImage(
    sprite: string,
    duration: number,
    start: number,
    end: number,
    reach = 9,
    rot = -Math.PI / 2,
): AnimImage {
    return {
        sprite,
        attach: "handL",
        pos: v2.create(0, -reach),
        rot,
        scale: PROP_SCALE,
        startTime: start * duration,
        endTime: end * duration,
        onTop: false,
    };
}

function gunMagWell(rig: GunRig) {
    const magImg = rig.def.worldImg.magImg!;
    const origin = v2.add(
        rig.restR,
        v2.add(v2.create(-4.25, -1.75), rig.def.worldImg.gunOffset ?? v2.create(0, 0)),
    );
    return v2.add(origin, v2.create(-magImg.pos.y, magImg.pos.x));
}

function magSwapAnim(
    rig: GunRig,
    duration: number,
    well: Vec2,
    prop: string,
    propRot: number,
    propReach: number,
    hideGunMag: boolean,
): AnimDef {
    const { restL, restR } = rig;
    const grab = v2.add(well, v2.create(0, 4));
    const pulled = v2.add(well, v2.create(-3, 14));
    const slap = v2.add(well, v2.create(1.5, 3));
    return {
        keyframes: buildKeyframes(rig, duration, [
            { t: 0, l: restL, r: restR },
            { t: 0.12, l: grab, r: restR, rRot: 0.12, easing: math.easeOutSine },
            { t: 0.24, l: pulled, r: restR, rRot: 0.12, easing: math.easeInSine },
            { t: 0.45, l: POUCH, r: restR, rRot: 0.12, easing: math.easeInOutSine },
            { t: 0.7, l: grab, r: restR, rRot: 0.12, easing: math.easeInOutSine },
            { t: 0.78, l: slap, r: restR, rRot: 0.04, easing: math.easeOutQuart },
            { t: 0.92, l: restL, r: restR, easing: math.easeInOutSine },
            { t: 1, l: restL, r: restR },
        ]),
        effects: [effect(0.24 * duration, "animDropMag", { sprite: prop })],
        images: [
            propImage(prop, duration, 0.12, 0.24, propReach, propRot),
            propImage(prop, duration, 0.4, 0.72, propReach, propRot),
        ],
        hideGunMag: hideGunMag
            ? { start: 0.12 * duration, end: 0.72 * duration }
            : undefined,
    };
}

function pistolAnim(rig: GunRig, duration: number, prop: string): AnimDef {
    const { restL, restR } = rig;
    const free = v2.add(restR, v2.create(-2, 7));
    const insert = v2.add(restR, v2.create(-2, 4.5));
    const slap = v2.add(restR, v2.create(-1, 3));
    return {
        keyframes: buildKeyframes(rig, duration, [
            { t: 0, l: restL, r: restR },
            { t: 0.1, l: free, r: restR, rRot: 0.25, easing: math.easeOutSine },
            { t: 0.4, l: POUCH, r: restR, rRot: 0.25, easing: math.easeInOutSine },
            { t: 0.68, l: insert, r: restR, rRot: 0.25, easing: math.easeInOutSine },
            { t: 0.76, l: slap, r: restR, rRot: 0.1, easing: math.easeOutQuart },
            { t: 0.9, l: restL, r: restR, easing: math.easeInOutSine },
            { t: 1, l: restL, r: restR },
        ]),
        effects: [
            effect(0.12 * duration, "animDropMag", { sprite: prop, fromGrip: true }),
        ],
        images: [propImage(prop, duration, 0.35, 0.72, 8)],
    };
}

function revolverAnim(rig: GunRig, duration: number, prop: string): AnimDef {
    const { restL, restR } = rig;
    const cylinder = v2.add(restR, v2.create(-1, 5));
    return {
        keyframes: buildKeyframes(rig, duration, [
            { t: 0, l: restL, r: restR },
            { t: 0.12, l: cylinder, r: restR, rRot: -0.45, easing: math.easeOutSine },
            { t: 0.22, l: cylinder, r: restR, rRot: -0.6 },
            { t: 0.45, l: POUCH, r: restR, rRot: -0.6, easing: math.easeInOutSine },
            { t: 0.7, l: cylinder, r: restR, rRot: -0.6, easing: math.easeInOutSine },
            { t: 0.82, l: cylinder, r: restR, rRot: 0, easing: math.easeOutQuart },
            { t: 0.92, l: restL, r: restR, easing: math.easeInOutSine },
            { t: 1, l: restL, r: restR },
        ]),
        effects: [effect(0.2 * duration, "animEjectCasings", { count: 5 })],
        images: [propImage(prop, duration, 0.38, 0.74, 8.5, 0)],
    };
}

function shellAnim(rig: GunRig, duration: number, prop: string): AnimDef {
    const { restL, restR } = rig;
    const port = v2.add(restR, v2.create(5, 4));
    const push = v2.add(restR, v2.create(7, 2.5));
    return {
        keyframes: buildKeyframes(rig, duration, [
            { t: 0, l: restL, r: restR },
            { t: 0.3, l: POUCH, r: restR, rRot: 0.08, easing: math.easeInOutSine },
            { t: 0.62, l: port, r: restR, rRot: 0.15, easing: math.easeInOutSine },
            { t: 0.74, l: push, r: restR, rRot: 0.15, easing: math.easeOutQuart },
            { t: 1, l: restL, r: restR, easing: math.easeInOutSine },
        ]),
        effects: [],
        images: [propImage(prop, duration, 0.18, 0.7, 7.5)],
    };
}

function breakAnim(rig: GunRig, duration: number, prop: string): AnimDef {
    const { restL, restR } = rig;
    const breech = v2.add(restR, v2.create(6, 4));
    return {
        keyframes: buildKeyframes(rig, duration, [
            { t: 0, l: restL, r: restR },
            { t: 0.15, l: breech, r: restR, rRot: 0.4, easing: math.easeOutSine },
            { t: 0.25, l: breech, r: restR, rRot: 0.45 },
            { t: 0.48, l: POUCH, r: restR, rRot: 0.45, easing: math.easeInOutSine },
            { t: 0.72, l: breech, r: restR, rRot: 0.45, easing: math.easeInOutSine },
            { t: 0.84, l: breech, r: restR, rRot: 0, easing: math.easeInSine },
            { t: 0.94, l: restL, r: restR, easing: math.easeInOutSine },
            { t: 1, l: restL, r: restR },
        ]),
        effects: [effect(0.22 * duration, "animEjectCasings", { count: 2 })],
        images: [propImage(prop, duration, 0.4, 0.74, 8)],
    };
}

function boltPositions(rig: GunRig) {
    return {
        bolt: v2.add(rig.restR, v2.create(4, 9.5)),
        boltBack: v2.add(rig.restR, v2.create(-1.5, 10)),
        port: v2.add(rig.restR, v2.create(7, 3)),
        top: v2.add(rig.restR, v2.create(6, 0.5)),
    };
}

function roundAnim(rig: GunRig, duration: number, prop: string): AnimDef {
    const { restL, restR } = rig;
    const { bolt, boltBack, port } = boltPositions(rig);
    return {
        keyframes: buildKeyframes(rig, duration, [
            { t: 0, l: restL, r: restR },
            { t: 0.12, l: bolt, r: restR, easing: math.easeOutSine },
            { t: 0.22, l: boltBack, r: restR, easing: math.easeOutQuart },
            { t: 0.45, l: POUCH, r: restR, easing: math.easeInOutSine },
            { t: 0.65, l: port, r: restR, easing: math.easeInOutSine },
            { t: 0.77, l: boltBack, r: restR, easing: math.easeInOutSine },
            { t: 0.86, l: bolt, r: restR, easing: math.easeOutQuart },
            { t: 1, l: restL, r: restR, easing: math.easeInOutSine },
        ]),
        effects: [],
        images: [propImage(prop, duration, 0.35, 0.68, 7.5)],
    };
}

function clipAnim(rig: GunRig, duration: number, prop: string): AnimDef {
    const { restL, restR } = rig;
    const { bolt, boltBack, top } = boltPositions(rig);
    const pressed = v2.add(top, v2.create(0, 1.5));
    return {
        keyframes: buildKeyframes(rig, duration, [
            { t: 0, l: restL, r: restR },
            { t: 0.1, l: bolt, r: restR, easing: math.easeOutSine },
            { t: 0.18, l: boltBack, r: restR, easing: math.easeOutQuart },
            { t: 0.4, l: POUCH, r: restR, easing: math.easeInOutSine },
            { t: 0.6, l: top, r: restR, easing: math.easeInOutSine },
            { t: 0.72, l: pressed, r: restR, easing: math.easeInSine },
            { t: 0.84, l: boltBack, r: restR, easing: math.easeInOutSine },
            { t: 0.92, l: bolt, r: restR, easing: math.easeOutQuart },
            { t: 1, l: restL, r: restR, easing: math.easeInOutSine },
        ]),
        effects: [],
        images: [propImage(prop, duration, 0.32, 0.74, 9, 0)],
    };
}

function reloadAnim(type: string, style: ReloadStyle, duration: number): AnimDef {
    const rig = gunRig(type);
    const well = (offset: number) => v2.create(rig.restR.x + offset, 0);
    switch (style.kind) {
        case "mag":
            return magSwapAnim(
                rig,
                duration,
                well(style.well),
                style.prop,
                -Math.PI / 2,
                9,
                false,
            );
        case "lmg":
            return magSwapAnim(
                rig,
                duration,
                gunMagWell(rig),
                rig.def.worldImg.magImg!.sprite,
                Math.PI / 2,
                6,
                true,
            );
        case "pistol":
            return pistolAnim(rig, duration, style.prop);
        case "revolver":
            return revolverAnim(rig, duration, style.prop);
        case "shell":
            return shellAnim(rig, duration, style.prop);
        case "break":
            return breakAnim(rig, duration, style.prop);
        case "round":
            return roundAnim(rig, duration, style.prop);
        case "clip":
            return clipAnim(rig, duration, style.prop);
    }
}

function cycleAnim(type: string, style: CycleStyle, duration: number): AnimDef {
    const rig = gunRig(type);
    const { restL, restR } = rig;
    let frames: GunFrame[];
    if (style === "pump") {
        const back = v2.add(restL, v2.create(-7, 0));
        frames = [
            { t: 0, l: restL, r: restR },
            { t: 0.2, l: restL, r: restR },
            { t: 0.38, l: back, r: restR, easing: math.easeOutQuart },
            { t: 0.58, l: restL, r: restR, easing: math.easeInOutSine },
        ];
    } else if (style === "lever") {
        const down = v2.add(restR, v2.create(-1, 3));
        frames = [
            { t: 0, l: restL, r: restR },
            { t: 0.2, l: restL, r: restR },
            { t: 0.36, l: restL, r: down, rRot: -0.12, easing: math.easeOutQuart },
            { t: 0.55, l: restL, r: restR, easing: math.easeInOutSine },
        ];
    } else {
        const { bolt, boltBack } = boltPositions(rig);
        frames = [
            { t: 0, l: restL, r: restR },
            { t: 0.18, l: bolt, r: restR, easing: math.easeInOutSine },
            { t: 0.34, l: boltBack, r: restR, easing: math.easeOutQuart },
            { t: 0.5, l: bolt, r: restR, easing: math.easeInOutSine },
            { t: 0.72, l: restL, r: restR, easing: math.easeInOutSine },
        ];
    }
    return { keyframes: buildKeyframes(rig, duration, frames), effects: [] };
}

export function gunReloadAnimName(type: string, alt: boolean) {
    const name = `${alt ? "gunReloadAlt" : "gunReload"}:${type}`;
    return Animations[name] ? name : undefined;
}

export function gunCycleAnimName(type: string) {
    const name = `gunCycle:${type}`;
    return Animations[name] ? name : undefined;
}

export function isGunAnim(name: string) {
    return name.startsWith("gunReload") || name.startsWith("gunCycle:");
}

for (const [type, anims] of Object.entries(GunAnimDefs)) {
    const def = GameObjectDefs[type] as GunDef | undefined;
    if (def?.type !== "gun") continue;
    Animations[`gunReload:${type}`] = reloadAnim(type, anims.reload, def.reloadTime);
    if (anims.reloadAlt && def.reloadTimeAlt) {
        Animations[`gunReloadAlt:${type}`] = reloadAnim(
            type,
            anims.reloadAlt,
            def.reloadTimeAlt,
        );
    }
    if (anims.cycle && def.pullDelay) {
        Animations[`gunCycle:${type}`] = cycleAnim(type, anims.cycle, def.pullDelay);
    }
}
