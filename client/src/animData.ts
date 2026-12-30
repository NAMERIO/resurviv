import { GameObjectDefs } from "../../shared/defs/gameObjectDefs";
import type { MeleeDef } from "../../shared/defs/gameObjects/meleeDefs";
import { GameConfig } from "../../shared/gameConfig";
import { math } from "../../shared/utils/math";
import { assert } from "../../shared/utils/util";
import { type Vec2, v2 } from "../../shared/utils/v2";
import type { AnimCtx, Player } from "./objects/player";

export function frame(
    time: number,
    bones: Partial<Record<Bones, Pose>>,
    easing?: (t: number) => number,
) {
    return {
        time,
        bones,
        easing,
    };
}

type AnimKeys = {
    [K in keyof Player]: ((
        this: Player,
        ctx: AnimCtx,
        arg: Record<string, unknown>,
    ) => void) extends Player[K]
        ? K
        : never;
}[keyof Player];

export function effect<K extends AnimKeys>(
    time: number,
    fn: K,
    args?: Parameters<Player[K]>[1],
) {
    return {
        time,
        fn,
        args,
    };
}

export class Pose {
    constructor(
        public pivot = v2.create(0, 0),
        public rot = 0,
        public pos = v2.create(0, 0),
    ) {
        this.pivot = v2.copy(pivot);
        this.rot = rot;
        this.pos = v2.copy(pos);
    }

    copy(pose: Pose) {
        v2.set(this.pivot, pose.pivot);
        this.rot = pose.rot;
        v2.set(this.pos, pose.pos);
    }

    rotate(angle: number) {
        this.rot = angle;
        return this;
    }

    offset(pos: Vec2) {
        this.pos = v2.copy(pos);
        return this;
    }

    static identity = new Pose(v2.create(0, 0));

    static lerp(t: number, poseA: Pose, poseB: Pose) {
        const result: Pose = new Pose();
        result.pos = v2.lerp(t, poseA.pos, poseB.pos);
        result.rot = math.lerp(t, poseA.rot, poseB.rot);
        result.pivot = v2.lerp(t, poseA.pivot, poseB.pivot);
        return result;
    }
}

export enum Bones {
    HandL,
    HandR,
    FootL,
    FootR,
    MeleeL,
    MeleeR,
}
assert(Object.keys(Bones).length % 2 == 0);

export const IdlePoses: Record<string, Partial<Record<Bones, Pose>>> = {
    fists: {
        [Bones.HandL]: new Pose(v2.create(14, -12.25)),
        [Bones.HandR]: new Pose(v2.create(14, 12.25)),
    },
    slash: {
        [Bones.HandL]: new Pose(v2.create(18, -8.25)),
        [Bones.HandR]: new Pose(v2.create(6, 20.25)),
    },
    meleeTwoHanded: {
        [Bones.HandL]: new Pose(v2.create(10.5, -14.25)),
        [Bones.HandR]: new Pose(v2.create(18, 6.25)),
    },
    meleeKatana: {
        [Bones.HandL]: new Pose(v2.create(8.5, 13.25)),
        [Bones.HandR]: new Pose(v2.create(-3, 17.75)),
    },
    meleeNaginata: {
        [Bones.HandL]: new Pose(v2.create(19, -7.25)),
        [Bones.HandR]: new Pose(v2.create(8.5, 24.25)),
    },
    machete: {
        [Bones.HandL]: new Pose(v2.create(14, -12.25)),
        [Bones.HandR]: new Pose(v2.create(1, 17.75)),
    },
    cutlass: {
        [Bones.HandL]: new Pose(v2.create(14, -12.25)),
        [Bones.HandR]: new Pose(v2.create(6, 16)),
    },
    rifle: {
        [Bones.HandL]: new Pose(v2.create(28, 5.25)),
        [Bones.HandR]: new Pose(v2.create(14, 1.75)),
    },
    dualRifle: {
        [Bones.HandL]: new Pose(v2.create(5.75, -16)),
        [Bones.HandR]: new Pose(v2.create(5.75, 16)),
    },
    bullpup: {
        [Bones.HandL]: new Pose(v2.create(28, 5.25)),
        [Bones.HandR]: new Pose(v2.create(24, 1.75)),
    },
    launcher: {
        [Bones.HandL]: new Pose(v2.create(20, 10)),
        [Bones.HandR]: new Pose(v2.create(2, 22)),
    },
    pistol: {
        [Bones.HandL]: new Pose(v2.create(14, 1.75)),
        [Bones.HandR]: new Pose(v2.create(14, 1.75)),
    },
    dualPistol: {
        [Bones.HandL]: new Pose(v2.create(15.75, -8.75)),
        [Bones.HandR]: new Pose(v2.create(15.75, 8.75)),
    },
    throwable: {
        [Bones.HandL]: new Pose(v2.create(15.75, -9.625)),
        [Bones.HandR]: new Pose(v2.create(15.75, 9.625)),
    },
    downed: {
        [Bones.HandL]: new Pose(v2.create(14, -12.25)),
        [Bones.HandR]: new Pose(v2.create(14, 12.25)),
        [Bones.FootL]: new Pose(v2.create(-15.75, -9)),
        [Bones.FootR]: new Pose(v2.create(-15.75, 9)),
    },
    motorcycle: {
        [Bones.HandL]: new Pose(v2.create(21.5, -18.5)),
        [Bones.HandR]: new Pose(v2.create(21.5, 18.5)),
    },
    nunchucks: {
        [Bones.HandL]: new Pose(v2.create(17, -12.25)),
        [Bones.HandR]: new Pose(v2.create(17, 12.25)),
    },
    meleeLasrSwrd: {
        [Bones.HandL]: new Pose(v2.create(12, 12.5)),
        [Bones.HandR]: new Pose(v2.create(7, 22)),
    },
};

const def = GameObjectDefs as unknown as Record<string, MeleeDef>;

interface Effect<K extends AnimKeys = AnimKeys> {
    time: number;
    fn: K;
    args?: Parameters<Player[K]>[1];
}

export interface AnimImage {
    sprite: string;
    attach: "body" | "handL" | "handR";
    pos: Vec2;
    rot: number;
    scale: Vec2;
    tint?: number;
    alpha?: number;
    startTime?: number;
    endTime?: number;
    onTop?: boolean;
}

function grip(pos: Vec2, rot = 0) {
    return new Pose(v2.create(0, 0), rot, pos);
}

function restPose(type: string) {
    const idle = IdlePoses[def[type].anim.idlePose] ?? IdlePoses.fists;
    return { l: idle[Bones.HandL]!.pivot, r: idle[Bones.HandR]!.pivot };
}

function weaponAngle(type: string) {
    const img = def[type].worldImg!;
    const center = v2.rotate(
        v2.create(img.pos.x * img.scale.x, img.pos.y * img.scale.y),
        img.rot,
    );
    return Math.atan2(center.y, center.x);
}

function bladeSlide(
    type: string,
    hand: Vec2,
    angle: number,
    from: number,
    to: number,
    duration: number,
) {
    const rest = restPose(type);
    const rot = angle - weaponAngle(type);
    const along = (dist: number) =>
        v2.add(hand, v2.mul(v2.create(Math.cos(angle), Math.sin(angle)), dist));
    return {
        keyframes: [
            frame(0, { [Bones.HandL]: grip(rest.l), [Bones.HandR]: grip(rest.r) }),
            frame(duration * 0.25, {
                [Bones.HandL]: grip(along(from)),
                [Bones.HandR]: grip(hand, rot),
            }),
            frame(duration * 0.63, {
                [Bones.HandL]: grip(along(to)),
                [Bones.HandR]: grip(hand, rot),
            }),
            frame(duration * 0.75, {
                [Bones.HandL]: grip(v2.lerp(0.35, along(to), rest.l)),
                [Bones.HandR]: grip(hand, rot),
            }),
            frame(duration, { [Bones.HandL]: grip(rest.l), [Bones.HandR]: grip(rest.r) }),
        ],
        effects: [],
        leftHandOntop: true,
    };
}

function shaftSlide(type: string, start: number, duration: number) {
    const rest = restPose(type);
    const choked = v2.lerp(start, rest.l, rest.r);
    return {
        keyframes: [
            frame(0, { [Bones.HandL]: grip(choked), [Bones.HandR]: grip(rest.r, 0.2) }),
            frame(duration * 0.2, {
                [Bones.HandL]: grip(choked),
                [Bones.HandR]: grip(rest.r, 0.2),
            }),
            frame(duration * 0.65, {
                [Bones.HandL]: grip(rest.l),
                [Bones.HandR]: grip(rest.r),
            }),
            frame(duration * 0.8, {
                [Bones.HandL]: grip(v2.add(rest.l, v2.create(3, 0))),
                [Bones.HandR]: grip(v2.add(rest.r, v2.create(3, 0))),
            }),
            frame(duration, { [Bones.HandL]: grip(rest.l), [Bones.HandR]: grip(rest.r) }),
        ],
        effects: [],
    };
}

function palmTap(type: string, reach: number) {
    const rest = restPose(type);
    const hand = v2.create(14, 12.25);
    const angle = weaponAngle(type) - 0.4;
    const palm = v2.add(hand, v2.mul(v2.create(Math.cos(angle), Math.sin(angle)), reach));
    const cocked = grip(hand, 0.35);
    const tap = grip(hand, -0.4);
    return {
        keyframes: [
            frame(0, { [Bones.HandL]: grip(rest.l), [Bones.HandR]: grip(rest.r) }),
            frame(0.15, { [Bones.HandL]: grip(palm), [Bones.HandR]: cocked }),
            frame(0.27, { [Bones.HandL]: grip(palm), [Bones.HandR]: tap }),
            frame(0.42, { [Bones.HandL]: grip(palm), [Bones.HandR]: cocked }),
            frame(0.54, { [Bones.HandL]: grip(palm), [Bones.HandR]: tap }),
            frame(0.8, { [Bones.HandL]: grip(rest.l), [Bones.HandR]: grip(rest.r) }),
        ],
        effects: [],
    };
}

function guitarStrum(type: string, duration: number) {
    const img = def[type].worldImg!;
    const rest = restPose(type);
    const s = img.scale.x;
    const rot = Math.PI / 2 - img.rot;
    const strumAt = 38;
    const hand = v2.create(21, 9);
    const chord = (fret: number) => v2.add(hand, v2.create(0, s * (fret - strumAt)));
    const hold = (d: number, fret: number) => ({
        [Bones.HandL]: grip(chord(fret)),
        [Bones.HandR]: grip(v2.add(hand, v2.create(d, 0))),
        [Bones.MeleeR]: new Pose(
            v2.create(d - s * img.pos.y, s * (strumAt + img.pos.x)),
            rot,
        ),
    });
    const t = (f: number) => duration * f;
    const strums: Array<[number, number, number]> = [
        [0.24, 3, -30],
        [0.31, -3, -30],
        [0.37, 3, -30],
        [0.43, -3, -30],
        [0.5, 3, -22],
        [0.57, -3, -22],
        [0.63, 3, -22],
        [0.69, -3, -22],
        [0.76, 3, -30],
        [0.83, 0, -30],
    ];
    return {
        keyframes: [
            frame(0, {
                [Bones.HandL]: grip(rest.l),
                [Bones.HandR]: grip(rest.r),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)),
            }),
            frame(t(0.16), hold(0, -30), math.easeOutSine),
            ...strums.map(([f, d, fret]) =>
                frame(t(f), hold(d, fret), math.easeInOutSine),
            ),
            frame(t(0.88), hold(0, -30)),
            frame(
                duration,
                {
                    [Bones.HandL]: grip(rest.l),
                    [Bones.HandR]: grip(rest.r),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0)),
                },
                math.easeInOutSine,
            ),
        ],
        effects: [effect(t(0.2), "animPlaySound", { sound: "idle" })],
        leftHandOntop: true,
    };
}

const nunchucksDef = GameObjectDefs.nunchucks as MeleeDef;
const nunHeld = nunchucksDef.worldImg!.rot;
const nunFold = nunchucksDef.swingImg!.rot;
const nunRestHeld = nunHeld;
const nunRestFree = nunHeld + nunFold;
const nunL: [number, number] = [17, -12.25];
const nunR: [number, number] = [17, 12.25];
const nunGuard: [number, number] = [17, -12];
const nunCatch: [number, number] = [17, -14];

function nunchucks(l: [number, number], r: [number, number], held: number, free: number) {
    return {
        [Bones.HandL]: grip(v2.create(l[0], l[1])),
        [Bones.HandR]: grip(v2.create(r[0], r[1])),
        [Bones.MeleeR]: new Pose(v2.create(0, 0), held - nunHeld),
        [Bones.MeleeL]: new Pose(v2.create(0, 0), free - held - nunFold),
    };
}

export interface AnimDef {
    keyframes: Array<{
        time: number;
        bones: Partial<Record<Bones, Pose>>;
        easing?: (t: number) => number;
    }>;
    effects: Effect[];
    images?: AnimImage[];
    leftHandOntop?: boolean;
    hideGunMag?: { start: number; end: number };
}

export const Animations: Record<string, AnimDef> = {
    none: {
        keyframes: [],
        effects: [],
    },
    bazooka_reload: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(20, 10)),
                [Bones.HandR]: new Pose(v2.create(2, 22)),
                [Bones.FootL]: new Pose(v2.create(0, 0)),
                [Bones.FootR]: new Pose(v2.create(0, 0)),
            }),
            frame(0.44, {
                [Bones.HandL]: new Pose(v2.create(16.17, -12.23)),
                [Bones.HandR]: new Pose(v2.create(2, 22)),
                [Bones.FootL]: new Pose(v2.create(0, 0)),
                [Bones.FootR]: new Pose(v2.create(0, 0)),
            }),
            frame(1.01, {
                [Bones.HandL]: new Pose(v2.create(40.49, 14.86)),
                [Bones.HandR]: new Pose(v2.create(2, 22)),
                [Bones.FootL]: new Pose(v2.create(0, 0)),
                [Bones.FootR]: new Pose(v2.create(0, 0)),
            }),
            frame(1.41, {
                [Bones.HandL]: new Pose(v2.create(37.71, 15.9)),
                [Bones.HandR]: new Pose(v2.create(2, 22)),
                [Bones.FootL]: new Pose(v2.create(0, 0)),
                [Bones.FootR]: new Pose(v2.create(0, 0)),
            }),
        ],
        effects: [],
        images: [
            {
                sprite: "proj-bazooka-tip.img",
                attach: "handL",
                pos: v2.create(5.74, -0.73),
                rot: 1.5432,
                scale: v2.create(0.25, 0.25),
                tint: 0xffffff,
                alpha: 1,
                startTime: 0.44,
                endTime: 3,
                onTop: false,
            },
        ],
    },
    fists: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(14, 12.25)) }),
            frame(def.fists.attack.damageTimes[0], {
                [Bones.HandR]: new Pose(v2.create(29.75, 1.75)),
            }),
            frame(def.fists.attack.cooldownTime, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def.fists.attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    clawLunge: {
        keyframes: (() => {
            const dash = def.steel_claws.clawDash!.duration;
            const hit = def.steel_claws.attack.damageTimes[0];
            const end = def.steel_claws.attack.cooldownTime;
            const hands = (
                lx: number,
                ly: number,
                lr: number,
                rx: number,
                ry: number,
                rr: number,
            ) => ({
                [Bones.HandL]: new Pose(v2.create(0, 0), lr, v2.create(lx, ly)),
                [Bones.HandR]: new Pose(v2.create(0, 0), rr, v2.create(rx, ry)),
            });
            return [
                frame(0, hands(14, -12.25, 0, 14, 12.25, 0)),
                frame(dash * 0.25, hands(3, -17, -0.55, 3, 17, 0.55)),
                frame(dash * 0.85, hands(32, -6, 0.1, 32, 6, -0.1)),
                frame(dash, hands(30, -14, -0.5, 30, 14, 0.5)),
                frame(hit, hands(26, 11, 0.9, 26, -11, -0.9)),
                frame(hit + 0.1, hands(22, 12, 1.0, 22, -12, -1.0)),
                frame(end * 0.9, hands(14, -12.25, 0, 14, 12.25, 0)),
                frame(end, hands(14, -12.25, 0, 14, 12.25, 0)),
            ];
        })(),
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def.steel_claws.clawDash!.duration, "animPlaySound", {
                sound: "swing",
            }),
        ],
    },
    cut: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(14, 12.25)) }),
            frame(def.fists.attack.damageTimes[0] * 0.25, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(-Math.PI * 0.35),
            }),
            frame(def.fists.attack.damageTimes[0] * 1.25, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(Math.PI * 0.35),
            }),
            frame(def.fists.attack.cooldownTime, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def.fists.attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    cutReverse: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(1, 17.75)) }),
            frame(def.fists.attack.damageTimes[0] * 0.4, {
                [Bones.HandR]: new Pose(v2.create(25, 6.25)).rotate(Math.PI * 0.3),
            }),
            frame(def.fists.attack.damageTimes[0] * 1.4, {
                [Bones.HandR]: new Pose(v2.create(25, 6.25)).rotate(-Math.PI * 0.5),
            }),
            frame(def.fists.attack.cooldownTime, {
                [Bones.HandR]: new Pose(v2.create(1, 17.75)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def.fists.attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    thrust: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(14, 12.25)) }),
            frame(def.fists.attack.damageTimes[0] * 0.4, {
                [Bones.HandR]: new Pose(v2.create(5, 12.25)).rotate(Math.PI * 0.1),
            }),
            frame(def.fists.attack.damageTimes[0] * 1.4, {
                [Bones.HandR]: new Pose(v2.create(25, 6.25)).rotate(-Math.PI * 0),
            }),
            frame(def.fists.attack.cooldownTime, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def.fists.attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    slash: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(18, -8.25)),
                [Bones.HandR]: new Pose(v2.create(6, 20.25)),
            }),
            frame(def.fists.attack.damageTimes[0], {
                [Bones.HandL]: new Pose(v2.create(6, -22.25)),
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(-Math.PI * 0.6),
            }),
            frame(def.fists.attack.cooldownTime, {
                [Bones.HandL]: new Pose(v2.create(18, -8.25)),
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(0),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def.fists.attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    sawInspect: bladeSlide("saw", v2.create(10, 17), -1.15, 12, 36, 0.9),
    naginataReady: shaftSlide("naginata", 0.55, 0.9),
    crowbarTap: palmTap("crowbar", 24),
    spadeTap: palmTap("spade", 26),
    hookTap: palmTap("hook", 20),
    batTap: (() => {
        const img = def.bat_harley.worldImg!;
        const end = def.bat_harley.anim.idleAnimTime!;
        const t = (f: number) => end * f;
        const idle = IdlePoses.meleeTwoHanded;
        const rest = {
            [Bones.HandL]: idle[Bones.HandL]!,
            [Bones.HandR]: idle[Bones.HandR]!,
            [Bones.MeleeR]: new Pose(),
        };
        const hand = v2.create(8, 16);
        const regrip = new Pose(v2.create(0, 0), 0, v2.create(68 - img.pos.x, 0));
        const tapAngle = -1.05;
        const reach = 38;
        const palm = grip(
            v2.add(
                hand,
                v2.create(Math.cos(tapAngle) * reach, Math.sin(tapAngle) * reach),
            ),
        );
        const hold = (angle: number) => ({
            [Bones.HandL]: palm,
            [Bones.HandR]: grip(hand, angle - img.rot),
            [Bones.MeleeR]: regrip,
        });
        return {
            keyframes: [
                frame(0, rest),
                frame(t(0.22), hold(-0.7), math.easeOutSine),
                frame(t(0.32), hold(tapAngle), math.easeInSine),
                frame(t(0.44), hold(-0.7), math.easeOutSine),
                frame(t(0.54), hold(tapAngle), math.easeInSine),
                frame(t(0.66), hold(-0.7), math.easeOutSine),
                frame(t(0.76), hold(tapAngle), math.easeInSine),
                frame(end, rest, math.easeInOutSine),
            ],
            effects: [],
        };
    })(),
    nunchucksStrike: (() => {
        const hit = nunchucksDef.attack.damageTimes[0];
        const end = nunchucksDef.attack.cooldownTime;
        return {
            keyframes: [
                frame(0, nunchucks(nunL, nunR, nunRestHeld, nunRestFree)),
                frame(0.1, nunchucks(nunGuard, [6, 22], 1.7, -0.4), math.easeOutSine),
                frame(0.17, nunchucks(nunGuard, [13, 22], 0.7, 3.1)),
                frame(hit, nunchucks([19, -9], [24, 8], -0.5, -0.45), math.easeInSine),
                frame(
                    hit + 0.07,
                    nunchucks([18, -10], [23, 6], -0.75, -1.4),
                    math.easeOutSine,
                ),
                frame(hit + 0.18, nunchucks(nunCatch, [19, 13], -1, -1.85)),
                frame(
                    end,
                    nunchucks(nunL, nunR, nunRestHeld, nunRestFree),
                    math.easeInOutSine,
                ),
            ],
            effects: [
                effect(0.05, "animPlaySound", { sound: "swing" }),
                effect(0.17, "animPlaySound", { sound: "swing" }),
                effect(hit, "animMeleeCollision", {}),
            ],
        };
    })(),
    nunchucksBackhand: (() => {
        const hit = nunchucksDef.attack.damageTimes[0];
        const end = nunchucksDef.attack.cooldownTime;
        return {
            keyframes: [
                frame(0, nunchucks(nunL, nunR, nunRestHeld, nunRestFree)),
                frame(0.1, nunchucks([17, -14], [20, 2], -1.4, -2.8), math.easeOutSine),
                frame(0.17, nunchucks([16, -15], [18, -2], -1.6, -3.6)),
                frame(hit, nunchucks([18, -10], [24, 10], 0.15, 0.2), math.easeInSine),
                frame(
                    hit + 0.07,
                    nunchucks(nunGuard, [22, 14], 0.5, 1.25),
                    math.easeOutSine,
                ),
                frame(hit + 0.18, nunchucks(nunCatch, [19, 15], -0.6, -0.9)),
                frame(
                    end,
                    nunchucks(nunL, nunR, nunRestHeld, nunRestFree),
                    math.easeInOutSine,
                ),
            ],
            effects: [
                effect(0.05, "animPlaySound", { sound: "swing" }),
                effect(0.17, "animPlaySound", { sound: "swing" }),
                effect(hit, "animMeleeCollision", {}),
            ],
        };
    })(),
    nunchucksDeploy: (() => {
        const end = nunchucksDef.anim.deployAnimTime!;
        const t = (f: number) => end * f;
        return {
            keyframes: [
                frame(0, nunchucks(nunGuard, [10, 22], 1, 1)),
                frame(t(0.25), nunchucks(nunGuard, [14, 20], 0.4, 3.6)),
                frame(t(0.5), nunchucks(nunGuard, [10, 23], 1, 6.2)),
                frame(t(0.75), nunchucks(nunCatch, [18, 16], -0.3, 7)),
                frame(
                    end,
                    nunchucks(nunL, nunR, nunRestHeld, nunRestFree + Math.PI * 2),
                    math.easeOutSine,
                ),
            ],
            effects: [
                effect(0, "animPlaySound", { sound: "deploy" }),
                effect(t(0.2), "animPlaySound", { sound: "swing" }),
                effect(t(0.55), "animPlaySound", { sound: "swing" }),
            ],
        };
    })(),
    nunchucksTwirl: (() => {
        const end = nunchucksDef.anim.idleAnimTime!;
        return {
            keyframes: [
                frame(0, nunchucks(nunL, nunR, nunRestHeld, nunRestFree)),
                frame(0.15, nunchucks(nunGuard, [16, 22], 1.2, 0.3), math.easeInSine),
                frame(0.35, nunchucks(nunGuard, [12, 24], 0.6, 3)),
                frame(0.55, nunchucks(nunGuard, [16, 22], 1.2, 5.7)),
                frame(0.75, nunchucks(nunGuard, [12, 24], 0.6, 8.4)),
                frame(0.92, nunchucks([18, -10], [24, 9], -0.4, 12.17)),
                frame(1.08, nunchucks(nunCatch, [19, 13], -0.8, 11), math.easeOutSine),
                frame(
                    end,
                    nunchucks(nunL, nunR, nunRestHeld, nunRestFree + Math.PI * 4),
                    math.easeInOutSine,
                ),
            ],
            effects: [
                effect(0.15, "animPlaySound", { sound: "swing" }),
                effect(0.4, "animPlaySound", { sound: "swing" }),
                effect(0.65, "animPlaySound", { sound: "swing" }),
                effect(0.9, "animPlaySound", { sound: "swing" }),
            ],
        };
    })(),
    guitarStrum: guitarStrum("guitar", def.guitar.anim.idleAnimTime!),
    guitarDeploy: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(10.5, -14.25)).rotate(Math.PI * 0.85),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)).rotate(Math.PI * 0.85),
            }),
            frame(
                def.guitar.anim.deployAnimTime! * 0.72,
                {
                    [Bones.HandL]: new Pose(v2.create(10.5, -14.25)).rotate(
                        -Math.PI * 0.08,
                    ),
                    [Bones.HandR]: new Pose(v2.create(18, 6.25)).rotate(-Math.PI * 0.08),
                },
                math.easeOutSine,
            ),
            frame(
                def.guitar.anim.deployAnimTime!,
                {
                    [Bones.HandL]: new Pose(v2.create(10.5, -14.25)),
                    [Bones.HandR]: new Pose(v2.create(18, 6.25)),
                },
                math.easeInOutSine,
            ),
        ],
        effects: [],
    },
    knuckles_slam: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.MeleeR]: new Pose(v2.create(-5, 24))
                    .rotate(-Math.PI * 3)
                    .offset(v2.create(-20, 0)),
            }),
            frame(0.3, {
                [Bones.HandL]: new Pose(v2.create(18, -6)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(-10, 18))
                    .rotate(-Math.PI * 0.4)
                    .offset(v2.create(-20, 0)),
            }),
            frame(0.35, {
                [Bones.HandL]: new Pose(v2.create(18, -6)),
                [Bones.HandR]: new Pose(v2.create(23, -6)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0))
                    .rotate(-Math.PI * 0.4)
                    .offset(v2.create(0, 0)),
            }),
            frame(
                0.45,
                {
                    [Bones.HandL]: new Pose(v2.create(18, -6)),
                    [Bones.HandR]: new Pose(v2.create(27, -13)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(-Math.PI * 0.4)
                        .offset(v2.create(0, 0)),
                },
                math.easeOutQuart,
            ),
            frame(
                0.65,
                {
                    [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                    [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(0)
                        .offset(v2.create(0, 0)),
                },
                math.easeInSine,
            ),
        ],
        effects: [],
    },
    knuckles_spin: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(20, 6.25)).rotate(-Math.PI * 0.4),
                [Bones.MeleeR]: new Pose(v2.create(0, 32))
                    .rotate(-Math.PI * 3.5)
                    .offset(v2.create(20, 10)),
            }),
            frame(0.2, {
                [Bones.HandL]: new Pose(v2.create(20, 6.25)).rotate(-Math.PI * 0.2),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(-14, 16))
                    .rotate(-Math.PI * 1.75)
                    .offset(v2.create(20, 10)),
            }),
            frame(0.4, {
                [Bones.HandL]: new Pose(v2.create(20, 6.25)),
                [Bones.HandR]: new Pose(v2.create(19, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0))
                    .rotate(-Math.PI * 0.25)
                    .offset(v2.create(0, 0)),
            }),
            frame(
                0.525,
                {
                    [Bones.HandL]: new Pose(v2.create(17, -3.25)),
                    [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(0)
                        .offset(v2.create(0, 0)),
                },
                math.easeInOutSine,
            ),
        ],
        effects: [
            effect(0.35, "animPlaySound", { sound: "deploy" }),
            effect(0.8, "animPlaySound", { sound: "deploy" }),
        ],
    },
    karambit_spin: {
        keyframes: [
            frame(0, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(Math.PI * 0.35),
                [Bones.MeleeR]: new Pose(v2.create(0, 0))
                    .rotate(Math.PI * 7)
                    .offset(v2.create(17.5, 5)),
            }),
            frame(
                0.575,
                {
                    [Bones.HandR]: new Pose(v2.create(6, 20.25)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(0)
                        .offset(v2.create(17.5, 5)),
                },
                math.easeOutSine,
            ),
            frame(0.65, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0))
                    .rotate(0)
                    .offset(v2.create(0, 0)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "deploy" }),
            effect(0.1, "animPlaySound", { sound: "swing" }),
            effect(0.2, "animPlaySound", { sound: "swing" }),
            effect(0.3, "animPlaySound", { sound: "swing" }),
        ],
    },
    karambit_rapidSpin: {
        keyframes: [
            frame(0, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(Math.PI * 0.35),
                [Bones.MeleeR]: new Pose(v2.create(0, 0))
                    .rotate(Math.PI * 3)
                    .offset(v2.create(17.5, 5)),
            }),
            frame(
                0.45,
                {
                    [Bones.HandR]: new Pose(v2.create(20, 10.25)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(Math.PI * -1.3)
                        .offset(v2.create(17.5, 5)),
                },
                math.easeOutSine,
            ),
            frame(
                0.65,
                {
                    [Bones.HandR]: new Pose(v2.create(6, 20.25)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(0)
                        .offset(v2.create(0, 0)),
                },
                math.easeInSine,
            ),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "deploy" }),
            effect(0.125, "animPlaySound", { sound: "swing" }),
            effect(0.25, "animPlaySound", { sound: "swing" }),
        ],
    },
    bayonet_unsheathe: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)).rotate(-Math.PI * 0.25),
                [Bones.HandR]: new Pose(v2.create(1, 17.75)).rotate(-Math.PI),
                [Bones.MeleeR]: new Pose(v2.create(0, 0))
                    .rotate(0)
                    .offset(v2.create(0, 0)),
            }),
            frame(
                0.3,
                {
                    [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                    [Bones.HandR]: new Pose(v2.create(1, 17.75)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(Math.PI * 0.05)
                        .offset(v2.create(0, 0)),
                },
                math.easeInSine,
            ),
            frame(
                0.4,
                {
                    [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                    [Bones.HandR]: new Pose(v2.create(1, 17.75)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(Math.PI * 0.35)
                        .offset(v2.create(0, 0)),
                },
                math.easeOutSine,
            ),
            frame(
                0.65,
                {
                    [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                    [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(0)
                        .offset(v2.create(0, 0)),
                },
                math.easeInSine,
            ),
        ],
        effects: [],
    },
    huntsman_catch: {
        keyframes: [
            frame(
                0,
                {
                    [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(Math.PI * 0.5),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(Math.PI * 3)
                        .offset(v2.create(0, 0)),
                },
                math.easeInSine,
            ),
            frame(0.25, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(Math.PI * 0.25),
                [Bones.MeleeR]: new Pose(v2.create(-20, 0))
                    .rotate(Math.PI * 1.5)
                    .offset(v2.create(0, 0)),
            }),
            frame(0.45, {
                [Bones.HandR]: new Pose(v2.create(28, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0))
                    .rotate(Math.PI * 0.15)
                    .offset(v2.create(0, 0)),
            }),
            frame(
                0.475,
                {
                    [Bones.HandR]: new Pose(v2.create(31, 12.25)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(Math.PI * 0.15)
                        .offset(v2.create(0, 0)),
                },
                math.easeOutSine,
            ),
            frame(
                0.675,
                {
                    [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(0)
                        .offset(v2.create(0, 0)),
                },
                math.easeInOutSine,
            ),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "deploy" }),
            effect(0.45, "animPlaySound", { sound: "swing" }),
        ],
    },
    machete_deploy: {
        keyframes: [
            frame(0, {
                [Bones.HandR]: new Pose(v2.create(1, 17.75)).rotate(Math.PI * 0.35),
                [Bones.MeleeR]: new Pose(v2.create(0, 0))
                    .rotate(Math.PI * 0.85)
                    .offset(v2.create(0, 0)),
            }),
            frame(
                0.35,
                {
                    [Bones.HandR]: new Pose(v2.create(1, 17.75)).rotate(Math.PI * -0.15),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(Math.PI * -0.1)
                        .offset(v2.create(0, 0)),
                },
                math.easeOutSine,
            ),
            frame(
                0.45,
                {
                    [Bones.HandR]: new Pose(v2.create(1, 17.75)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(0)
                        .offset(v2.create(0, 0)),
                },
                math.easeInOutSine,
            ),
        ],
        effects: [effect(0, "animPlaySound", { sound: "deploy" })],
    },
    meleeTwoHanded_deploy: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(10.5, -14.25)).rotate(Math.PI * -0.15),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)),
                [Bones.MeleeR]: new Pose(v2.create(12, 24.25))
                    .rotate(Math.PI * -1.4)
                    .offset(v2.create(55, 0)),
            }),
            frame(
                0.35,
                {
                    [Bones.HandL]: new Pose(v2.create(10.5, -14.25)),
                    [Bones.HandR]: new Pose(v2.create(18, 6.25)),
                    [Bones.MeleeR]: new Pose(v2.create(8, 20.25))
                        .rotate(0)
                        .offset(v2.create(55, 0)),
                },
                math.easeInSine,
            ),
            frame(
                0.425,
                {
                    [Bones.HandR]: new Pose(v2.create(13, 7.25)),
                    [Bones.MeleeR]: new Pose(v2.create(3, 21.25))
                        .rotate(Math.PI * 0.1)
                        .offset(v2.create(62, 0)),
                },
                math.easeOutSine,
            ),
            frame(
                0.5,
                {
                    [Bones.HandR]: new Pose(v2.create(18, 6.25)),
                    [Bones.MeleeR]: new Pose(v2.create(8, 20.25))
                        .rotate(0)
                        .offset(v2.create(62, 0)),
                },
                math.easeInOutSine,
            ),
        ],
        effects: [effect(0, "animPlaySound", { sound: "deploy" })],
    },
    cutlass_unsheathe: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)).rotate(Math.PI * -0.2),
                [Bones.HandR]: new Pose(v2.create(18, -6)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 1.1),
            }),
            frame(
                0.35,
                {
                    [Bones.HandL]: new Pose(v2.create(14, -12.25)).rotate(
                        Math.PI * -0.25,
                    ),
                    [Bones.HandR]: new Pose(v2.create(35, 20)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 1.25),
                },
                math.easeInExpo,
            ),
            frame(
                0.55,
                {
                    [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                    [Bones.HandR]: new Pose(v2.create(6, 16)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 2),
                },
                math.easeOutSine,
            ),
        ],
        effects: [effect(0, "animPlaySound", { sound: "deploy" })],
    },
    katana_unsheathe_01: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(8.5, 13.25)).rotate(Math.PI * -0.75),
                [Bones.HandR]: new Pose(v2.create(18, -6)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 0.31),
            }),
            frame(
                0.3,
                {
                    [Bones.HandL]: new Pose(v2.create(8.5, 13.25)).rotate(Math.PI * -0.8),
                    [Bones.HandR]: new Pose(v2.create(45, 28)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 0.29),
                },
                math.easeInExpo,
            ),
            frame(
                0.4,
                {
                    [Bones.HandL]: new Pose(v2.create(8.5, 13.25)).rotate(Math.PI * -0.8),
                    [Bones.HandR]: new Pose(v2.create(28, 15)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 0.5),
                },
                math.easeOutSine,
            ),
            frame(0.425, {
                [Bones.HandL]: new Pose(v2.create(8.5, 13.25)).rotate(Math.PI * -0.8),
                [Bones.HandR]: new Pose(v2.create(28, 15)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 0.5),
            }),
            frame(
                0.75,
                {
                    [Bones.HandL]: new Pose(v2.create(8.5, 13.25)),
                    [Bones.HandR]: new Pose(v2.create(-3, 17.75)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 2),
                },
                math.easeInSine,
            ),
        ],
        effects: [effect(0, "animPlaySound", { sound: "deploy" })],
    },
    katana_unsheathe_02: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(8.5, 13.25)).rotate(Math.PI * -0.75),
                [Bones.HandR]: new Pose(v2.create(18, -6)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 0.31),
            }),
            frame(
                0.325,
                {
                    [Bones.HandL]: new Pose(v2.create(8.5, 13.25)).rotate(Math.PI * -0.8),
                    [Bones.HandR]: new Pose(v2.create(40, 24)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 0.29),
                },
                math.easeInExpo,
            ),
            frame(
                0.75,
                {
                    [Bones.HandL]: new Pose(v2.create(8.5, 13.25)),
                    [Bones.HandR]: new Pose(v2.create(-3, 17.75)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 2),
                },
                math.easeOutSine,
            ),
        ],
        effects: [effect(0, "animPlaySound", { sound: "deploy" })],
    },
    karambit_frontSpin: {
        keyframes: [
            frame(0, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0))
                    .rotate(0)
                    .offset(v2.create(0, 0)),
            }),
            frame(
                0.2,
                {
                    [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(Math.PI * 0.1),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(Math.PI * 0.3)
                        .offset(v2.create(17.5, 5)),
                },
                math.easeOutSine,
            ),
            frame(
                0.6,
                {
                    [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(Math.PI * -0.1),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(-Math.PI * 4)
                        .offset(v2.create(17.5, 5)),
                },
                math.easeInSine,
            ),
            frame(
                0.7,
                {
                    [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(Math.PI * -0.1),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(-Math.PI * 4.5)
                        .offset(v2.create(17.5, 5)),
                },
                math.easeOutSine,
            ),
            frame(
                0.85,
                {
                    [Bones.HandR]: new Pose(v2.create(6, 20.25)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(-Math.PI * 4)
                        .offset(v2.create(0, 0)),
                },
                math.easeInSine,
            ),
        ],
        effects: [
            effect(0.325, "animPlaySound", { sound: "swing" }),
            effect(0.475, "animPlaySound", { sound: "swing" }),
        ],
    },
    karambit_backSpin: {
        keyframes: [
            frame(0, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0))
                    .rotate(0)
                    .offset(v2.create(0, 0)),
            }),
            frame(
                0.2,
                {
                    [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(Math.PI * -0.1),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(-Math.PI * 0.5)
                        .offset(v2.create(17.5, 5)),
                },
                math.easeOutSine,
            ),
            frame(
                0.6,
                {
                    [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(Math.PI * 0.1),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(Math.PI * 4)
                        .offset(v2.create(17.5, 5)),
                },
                math.easeInSine,
            ),
            frame(
                0.7,
                {
                    [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(Math.PI * 0.1),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(Math.PI * 4.3)
                        .offset(v2.create(17.5, 5)),
                },
                math.easeOutSine,
            ),
            frame(
                0.85,
                {
                    [Bones.HandR]: new Pose(v2.create(6, 20.25)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(Math.PI * 4)
                        .offset(v2.create(0, 0)),
                },
                math.easeInSine,
            ),
        ],
        effects: [
            effect(0.325, "animPlaySound", { sound: "swing" }),
            effect(0.475, "animPlaySound", { sound: "swing" }),
        ],
    },
    knife_inspect: {
        keyframes: [
            frame(
                0,
                {
                    [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                    [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(0)
                        .offset(v2.create(0, 0)),
                },
                math.easeInOutSine,
            ),
            frame(
                0.35,
                {
                    [Bones.HandL]: new Pose(v2.create(21, 8)),
                    [Bones.HandR]: new Pose(v2.create(21, 17.25)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(Math.PI * -0.2)
                        .offset(v2.create(0, 0)),
                },
                math.easeInOutSine,
            ),
            frame(
                0.5,
                {
                    [Bones.HandL]: new Pose(v2.create(21, -10)),
                    [Bones.HandR]: new Pose(v2.create(21, 17.25)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(Math.PI * -0.25)
                        .offset(v2.create(0, 0)),
                },
                math.easeInOutSine,
            ),
            frame(
                0.8,
                {
                    [Bones.HandL]: new Pose(v2.create(14, -12.25)).rotate(
                        Math.PI * -0.05,
                    ),
                    [Bones.HandR]: new Pose(v2.create(21, 17.25)).rotate(Math.PI * -0.35),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(Math.PI * -0.925)
                        .offset(v2.create(0, 0)),
                },
                math.easeInOutSine,
            ),
            frame(0.85, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)).rotate(Math.PI * -0.05),
                [Bones.HandR]: new Pose(v2.create(21, 17.25)).rotate(Math.PI * -0.35),
                [Bones.MeleeR]: new Pose(v2.create(0, 0))
                    .rotate(Math.PI * -0.925)
                    .offset(v2.create(0, 0)),
            }),
            frame(
                1.15,
                {
                    [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                    [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(0)
                        .offset(v2.create(0, 0)),
                },
                math.easeInOutSine,
            ),
        ],
        effects: [
            effect(0.35, "animPlaySound", { sound: "deploy" }),
            effect(0.8, "animPlaySound", { sound: "deploy" }),
        ],
    },
    knuckles_bash: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0))
                    .rotate(0)
                    .offset(v2.create(0, 0)),
            }),
            frame(
                0.15,
                {
                    [Bones.HandL]: new Pose(v2.create(16, -18)),
                    [Bones.HandR]: new Pose(v2.create(16, 18)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(Math.PI * -0.25)
                        .offset(v2.create(0, 0)),
                },
                math.easeOutSine,
            ),
            frame(0.2, {
                [Bones.HandL]: new Pose(v2.create(16, -18)),
                [Bones.HandR]: new Pose(v2.create(16, 18)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0))
                    .rotate(Math.PI * -0.25)
                    .offset(v2.create(0, 0)),
            }),
            frame(
                0.35,
                {
                    [Bones.HandL]: new Pose(v2.create(16, -18)).rotate(Math.PI * 0.2),
                    [Bones.HandR]: new Pose(v2.create(16, 18)).rotate(Math.PI * -0.2),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(Math.PI * -0.25)
                        .offset(v2.create(0, 0)),
                },
                math.easeOutBounce,
            ),
            frame(0.45, {
                [Bones.HandL]: new Pose(v2.create(16, -18)).rotate(Math.PI * 0.2),
                [Bones.HandR]: new Pose(v2.create(16, 18)).rotate(Math.PI * -0.2),
                [Bones.MeleeR]: new Pose(v2.create(0, 0))
                    .rotate(Math.PI * -0.2)
                    .offset(v2.create(0, 0)),
            }),
            frame(
                0.7,
                {
                    [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                    [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                    [Bones.MeleeR]: new Pose(v2.create(0, 0))
                        .rotate(0)
                        .offset(v2.create(0, 0)),
                },
                math.easeOutQuad,
            ),
        ],
        effects: [effect(0.25, "animPlaySound", { sound: "idle" })],
    },
    butterflyFlip: {
        keyframes: [
            frame(0, {
                [Bones.HandR]: new Pose(v2.create(11, 14.5)).rotate(-Math.PI * 0.08),
            }),
            frame(0.2, {
                [Bones.HandR]: new Pose(v2.create(12.5, 13.5)).rotate(Math.PI * 0.08),
            }),
            frame(0.4, {
                [Bones.HandR]: new Pose(v2.create(14, 12.5)).rotate(-Math.PI * 0.04),
            }),
            frame(0.6, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
            }),
        ],
        effects: [],
    },
    hook: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(14, 12.25)) }),
            frame(def.hook.attack.damageTimes[0] * 0.25, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(Math.PI * 0.1),
            }),
            frame(def.hook.attack.damageTimes[0], {
                [Bones.HandR]: new Pose(v2.create(24, 1.75)),
            }),
            frame(def.hook.attack.damageTimes[0] + 0.05, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(Math.PI * -0.3),
            }),
            frame(def.hook.attack.damageTimes[0] + 0.1, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def.hook.attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    pan: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(14, 12.25)) }),
            frame(0.15, {
                [Bones.HandR]: new Pose(v2.create(22, -8.25)).rotate(-Math.PI * 0.2),
            }),
            frame(0.25, {
                [Bones.HandR]: new Pose(v2.create(28, -8.25)).rotate(Math.PI * 0.5),
            }),
            frame(0.55, { [Bones.HandR]: new Pose(v2.create(14, 12.25)) }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def.pan.attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    axeSwing: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(10.5, -14.25)),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)),
            }),
            frame(def.woodaxe.attack.damageTimes[0] * 0.4, {
                [Bones.HandL]: new Pose(v2.create(9, -14.25)).rotate(Math.PI * 0.4),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)).rotate(Math.PI * 0.4),
            }),
            frame(def.woodaxe.attack.damageTimes[0], {
                [Bones.HandL]: new Pose(v2.create(9, -14.25)).rotate(-Math.PI * 0.4),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)).rotate(-Math.PI * 0.4),
            }),
            frame(def.woodaxe.attack.cooldownTime, {
                [Bones.HandL]: new Pose(v2.create(10.5, -14.25)),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)),
            }),
        ],
        effects: [
            effect(def.woodaxe.attack.damageTimes[0], "animPlaySound", {
                sound: "swing",
            }),
            effect(def.woodaxe.attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    hammerSwing: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(10.5, -14.25)),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)),
            }),
            frame(def.stonehammer.attack.damageTimes[0] * 0.4, {
                [Bones.HandL]: new Pose(v2.create(9, -14.25)).rotate(Math.PI * 0.4),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)).rotate(Math.PI * 0.4),
            }),
            frame(def.stonehammer.attack.damageTimes[0], {
                [Bones.HandL]: new Pose(v2.create(9, -14.25)).rotate(-Math.PI * 0.4),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)).rotate(-Math.PI * 0.4),
            }),
            frame(def.stonehammer.attack.cooldownTime, {
                [Bones.HandL]: new Pose(v2.create(10.5, -14.25)),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)),
            }),
        ],
        effects: [
            effect(def.stonehammer.attack.damageTimes[0], "animPlaySound", {
                sound: "swing",
            }),
            effect(def.stonehammer.attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    guitarSmash: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(10.5, -14.25)),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)),
            }),
            frame(
                def.guitar.attack.damageTimes[0] * 0.45,
                {
                    [Bones.HandL]: new Pose(v2.create(8, -14.25)).rotate(Math.PI * 0.55),
                    [Bones.HandR]: new Pose(v2.create(16, 6.25)).rotate(Math.PI * 0.55),
                },
                math.easeOutSine,
            ),
            frame(
                def.guitar.attack.damageTimes[0],
                {
                    [Bones.HandL]: new Pose(v2.create(10, -14.25)).rotate(
                        -Math.PI * 0.35,
                    ),
                    [Bones.HandR]: new Pose(v2.create(19, 6.25)).rotate(-Math.PI * 0.35),
                },
                math.easeInSine,
            ),
            frame(def.guitar.attack.cooldownTime, {
                [Bones.HandL]: new Pose(v2.create(10.5, -14.25)),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)),
            }),
        ],
        effects: [
            effect(def.guitar.attack.damageTimes[0], "animPlaySound", {
                sound: "swing",
            }),
            effect(def.guitar.attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    katanaSwing: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(8.5, 13.25)),
                [Bones.HandR]: new Pose(v2.create(-3, 17.75)),
            }),
            frame(def.katana.attack.damageTimes[0] * 0.3, {
                [Bones.HandL]: new Pose(v2.create(8.5, 13.25)).rotate(Math.PI * 0.2),
                [Bones.HandR]: new Pose(v2.create(-3, 17.75)).rotate(Math.PI * 0.2),
            }),
            frame(def.katana.attack.damageTimes[0] * 0.9, {
                [Bones.HandL]: new Pose(v2.create(8.5, 13.25)).rotate(-Math.PI * 1.2),
                [Bones.HandR]: new Pose(v2.create(-3, 17.75)).rotate(-Math.PI * 1.2),
            }),
            frame(def.katana.attack.cooldownTime, {
                [Bones.HandL]: new Pose(v2.create(8.5, 13.25)),
                [Bones.HandR]: new Pose(v2.create(-3, 17.75)),
            }),
        ],
        effects: [
            effect(def.katana.attack.damageTimes[0], "animPlaySound", {
                sound: "swing",
            }),
            effect(def.katana.attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    naginataSwing: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(19, -7.25)),
                [Bones.HandR]: new Pose(v2.create(8.5, 24.25)),
            }),
            frame(def.naginata.attack.damageTimes[0] * 0.3, {
                [Bones.HandL]: new Pose(v2.create(19, -7.25)).rotate(Math.PI * 0.3),
                [Bones.HandR]: new Pose(v2.create(8.5, 24.25)).rotate(Math.PI * 0.3),
            }),
            frame(def.naginata.attack.damageTimes[0] * 0.9, {
                [Bones.HandL]: new Pose(v2.create(19, -7.25)).rotate(-Math.PI * 0.85),
                [Bones.HandR]: new Pose(v2.create(8.5, 24.25)).rotate(-Math.PI * 0.85),
            }),
            frame(def.naginata.attack.cooldownTime, {
                [Bones.HandL]: new Pose(v2.create(19, -7.25)),
                [Bones.HandR]: new Pose(v2.create(8.5, 24.25)),
            }),
        ],
        effects: [
            effect(def.naginata.attack.damageTimes[0], "animPlaySound", {
                sound: "swing",
            }),
            effect(def.naginata.attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    sawSwing: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(1, 17.75)) }),
            frame(def.saw.attack.damageTimes[0] * 0.4, {
                [Bones.HandR]: new Pose(v2.create(25, 6.25)).rotate(Math.PI * 0.3),
            }),
            frame(def.saw.attack.damageTimes[0], {
                [Bones.HandR]: new Pose(v2.create(25, 6.25)).rotate(-Math.PI * 0.3),
            }),
            frame(def.saw.attack.damageTimes[1] - 0.1, {
                [Bones.HandR]: new Pose(v2.create(25, 17.75)).rotate(-Math.PI * 0.25),
            }),
            frame(def.saw.attack.damageTimes[1] * 0.6, {
                [Bones.HandR]: new Pose(v2.create(-36, 7.75)).rotate(-Math.PI * 0.25),
            }),
            frame(def.saw.attack.damageTimes[1] + 0.2, {
                [Bones.HandR]: new Pose(v2.create(1, 17.75)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(0.4, "animPlaySound", { sound: "swing" }),
            effect(def.saw.attack.damageTimes[0], "animMeleeCollision", {}),
            effect(def.saw.attack.damageTimes[1], "animMeleeCollision", {
                playerHit: "playerHit2",
            }),
        ],
    },
    cutReverseShort: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(1, 17.75)) }),
            frame(def.saw.attack.damageTimes[0] * 0.4, {
                [Bones.HandR]: new Pose(v2.create(25, 6.25)).rotate(Math.PI * 0.3),
            }),
            frame(def.saw.attack.damageTimes[0], {
                [Bones.HandR]: new Pose(v2.create(25, 6.25)).rotate(-Math.PI * 0.3),
            }),
            frame(def.fists.attack.cooldownTime, {
                [Bones.HandR]: new Pose(v2.create(14, 17.75)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def.fists.attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    cook: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(15.75, -9.625)),
                [Bones.HandR]: new Pose(v2.create(15.75, 9.625)),
            }),
            frame(0.1, {
                [Bones.HandL]: new Pose(v2.create(14, -1.75)),
                [Bones.HandR]: new Pose(v2.create(14, 1.75)),
            }),
            frame(0.3, {
                [Bones.HandL]: new Pose(v2.create(14, -1.75)),
                [Bones.HandR]: new Pose(v2.create(14, 1.75)),
            }),
            frame(0.4, {
                [Bones.HandL]: new Pose(v2.create(22.75, -1.75)),
                [Bones.HandR]: new Pose(v2.create(1.75, 14)),
            }),
            frame(99999, {
                [Bones.HandL]: new Pose(v2.create(22.75, -1.75)),
                [Bones.HandR]: new Pose(v2.create(1.75, 14)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "pullPin" }),
            effect(0.1, "animSetThrowableState", { state: "cook" }),
        ],
    },
    throw: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(22.75, -1.75)),
                [Bones.HandR]: new Pose(v2.create(1.75, 14.175)),
            }),
            frame(0.15, {
                [Bones.HandL]: new Pose(v2.create(5.25, -15.75)),
                [Bones.HandR]: new Pose(v2.create(29.75, 1.75)),
            }),
            frame(0.15 + GameConfig.player.throwTime, {
                [Bones.HandL]: new Pose(v2.create(15.75, -9.625)),
                [Bones.HandR]: new Pose(v2.create(15.75, 9.625)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "throwing" }),
            effect(0, "animSetThrowableState", { state: "throwing" }),
            effect(0, "animThrowableParticles", {}),
        ],
    },
    crawl_forward: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.FootL]: new Pose(v2.create(-15.75, -9)),
            }),
            frame(GameConfig.player.crawlTime * 0.33, {
                [Bones.HandL]: new Pose(v2.create(19.25, -10.5)),
                [Bones.FootL]: new Pose(v2.create(-20.25, -9)),
            }),
            frame(GameConfig.player.crawlTime * 0.66, {
                [Bones.HandL]: new Pose(v2.create(5.25, -15.75)),
                [Bones.FootL]: new Pose(v2.create(-11.25, -9)),
            }),
            frame(GameConfig.player.crawlTime * 1, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.FootL]: new Pose(v2.create(-15.75, -9)),
            }),
        ],
        effects: [],
    },
    crawl_backward: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.FootL]: new Pose(v2.create(-15.75, -9)),
            }),
            frame(GameConfig.player.crawlTime * 0.33, {
                [Bones.HandL]: new Pose(v2.create(5.25, -15.75)),
                [Bones.FootL]: new Pose(v2.create(-11.25, -9)),
            }),
            frame(GameConfig.player.crawlTime * 0.66, {
                [Bones.HandL]: new Pose(v2.create(19.25, -10.5)),
                [Bones.FootL]: new Pose(v2.create(-20.25, -9)),
            }),
            frame(GameConfig.player.crawlTime * 1, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.FootL]: new Pose(v2.create(-15.75, -9)),
            }),
        ],
        effects: [],
    },
    revive: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
            }),
            frame(0.2, {
                [Bones.HandL]: new Pose(v2.create(24.5, -8.75)),
                [Bones.HandR]: new Pose(v2.create(5.25, 21)),
            }),
            frame(0.2 + GameConfig.player.reviveDuration, {
                [Bones.HandL]: new Pose(v2.create(24.5, -8.75)),
                [Bones.HandR]: new Pose(v2.create(5.25, 21)),
            }),
        ],
        effects: [],
    },
    lasrSwrdSwing: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(12, 12.5)),
                [Bones.HandR]: new Pose(v2.create(7, 22)),
            }),
            frame(def.lasr_swrd_01.attack.damageTimes[0] * 0.4, {
                [Bones.HandL]: new Pose(v2.create(12, 12.5)).rotate(Math.PI * 0.2),
                [Bones.HandR]: new Pose(v2.create(7, 22)).rotate(Math.PI * 0.2),
            }),
            frame(def.lasr_swrd_01.attack.damageTimes[0] * 0.7, {
                [Bones.HandL]: new Pose(v2.create(12, 12.5)).rotate(-Math.PI * 1.1),
                [Bones.HandR]: new Pose(v2.create(7, 22)).rotate(-Math.PI * 1.1),
            }),
            frame(def.lasr_swrd_01.attack.cooldownTime, {
                [Bones.HandL]: new Pose(v2.create(12, 12.5)),
                [Bones.HandR]: new Pose(v2.create(7, 22)),
            }),
        ],
        effects: [
            effect(0.0, "animPlaySound", { sound: "swing" }),
            effect(0.25, "animMeleeCollision", {}),
        ],
    },
    lasrSwrd_pose_1: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(10.5, 0.0)).rotate(Math.PI * 0.3),
                [Bones.HandR]: new Pose(v2.create(18.0, 0.5)).rotate(Math.PI * 0.3),
            }),
            frame(def.lasr_swrd_01.attack.damageTimes[0] * 0.5, {
                [Bones.HandL]: new Pose(v2.create(10.5, 0.0)).rotate(-Math.PI * 0.2),
                [Bones.HandR]: new Pose(v2.create(18.0, 0.5)).rotate(-Math.PI * 0.2),
            }),
            frame(def.lasr_swrd_01.attack.damageTimes[0], {
                [Bones.HandL]: new Pose(v2.create(10.5, 0.0)),
                [Bones.HandR]: new Pose(v2.create(18.0, 0.5)),
            }),
        ],
        effects: [
            effect(def.lasr_swrd_01.attack.damageTimes[0], "animPlaySound", {
                sound: "lasr_swing_01",
            }),
            effect(def.lasr_swrd_01.attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    lasrSwrd_pose_2: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(10.5, 0.0)).rotate(-Math.PI * 0.2),
                [Bones.HandR]: new Pose(v2.create(18.0, 0.5)).rotate(-Math.PI * 0.2),
            }),
            frame(def.lasr_swrd_01.attack.damageTimes[0] * 0.5, {
                [Bones.HandL]: new Pose(v2.create(10.5, 0.0)).rotate(Math.PI * 0.2),
                [Bones.HandR]: new Pose(v2.create(18.0, 0.5)).rotate(Math.PI * 0.2),
            }),
            frame(def.lasr_swrd_01.attack.damageTimes[0], {
                [Bones.HandL]: new Pose(v2.create(10.5, 0.0)),
                [Bones.HandR]: new Pose(v2.create(18.0, 0.5)),
            }),
        ],
        effects: [
            effect(def.lasr_swrd_01.attack.damageTimes[0], "animPlaySound", {
                sound: "lasr_swing_01",
            }),
            effect(def.lasr_swrd_01.attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    lasrSwrd_pose_3: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(10.5, 0.0)).rotate(Math.PI * 0.1),
                [Bones.HandR]: new Pose(v2.create(18.0, 0.5)).rotate(Math.PI * 0.1),
            }),
            frame(def.lasr_swrd_01.attack.damageTimes[0] * 0.5, {
                [Bones.HandL]: new Pose(v2.create(10.5, 0.0)).rotate(-Math.PI * 0.3),
                [Bones.HandR]: new Pose(v2.create(18.0, 0.5)).rotate(-Math.PI * 0.3),
            }),
            frame(def.lasr_swrd_01.attack.damageTimes[0], {
                [Bones.HandL]: new Pose(v2.create(10.5, 0.0)),
                [Bones.HandR]: new Pose(v2.create(18.0, 0.5)),
            }),
        ],
        effects: [
            effect(def.lasr_swrd_01.attack.damageTimes[0], "animPlaySound", {
                sound: "lasr_swing_01",
            }),
            effect(def.lasr_swrd_01.attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
};
