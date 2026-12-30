import * as PIXI from "pixi.js-legacy";
import { type NpcDef, NpcDefs } from "../../../shared/defs/npcDefs";
import { getVehicleGear } from "../../../shared/defs/vehicleDefs";
import type { ObjectData, ObjectType } from "../../../shared/net/objectSerializeFns";
import type { Collider } from "../../../shared/utils/coldet";
import { collider } from "../../../shared/utils/collider";
import { math } from "../../../shared/utils/math";
import { util } from "../../../shared/utils/util";
import { type Vec2, v2 } from "../../../shared/utils/v2";
import type { AudioManager } from "../audioManager";
import type { Camera } from "../camera";
import type { Ctx } from "../game";
import { SnapshotBuffer } from "../interpClock";
import type { SoundHandle } from "../lib/createJS";
import type { Map } from "../map";
import type { Renderer } from "../renderer";
import type { ParticleBarn } from "./particles";
import type { AbstractObject, Player } from "./player";

const SpriteAnimDefs = {
    fusion_motherShip: {
        sprites: [
            "map-spaceship-fusion-01.img",
            "map-spaceship-fusion-02.img",
            "map-spaceship-fusion-03.img",
            "map-spaceship-fusion-04.img",
        ],
        loop: true,
        speed: 7,
        play: true,
    },
    base_motherShip: {
        sprites: ["map-spaceship-01.img"],
        loop: false,
        speed: 10,
        play: false,
    },
    load_motherShip: {
        sprites: [
            "map-loading-blast-01.img",
            "map-loading-blast-02.img",
            "map-loading-blast-03.img",
            "map-loading-blast-04.img",
            "map-loading-blast-05.img",
            "map-loading-blast-06.img",
            "map-loading-blast-07.img",
            "map-loading-blast-08.img",
            "map-loading-blast-09.img",
            "map-loading-blast-10.img",
            "map-loading-blast-11.img",
        ],
        loop: false,
        speed: 30,
        play: true,
    },
    skitter_base: {
        sprites: [
            "map-skitter-walking-01.img",
            "map-skitter-walking-02.img",
            "map-skitter-walking-03.img",
            "map-skitter-walking-04.img",
        ],
        loop: true,
        speed: 30,
        play: true,
    },
    vehicle_idle: {
        sprites: [] as string[],
        loop: false,
        speed: 0,
        play: false,
    },
    vehicle_drive: {
        sprites: [] as string[],
        loop: false,
        speed: 0,
        play: false,
    },
    none: {
        sprites: [] as string[],
        loop: false,
        speed: 0,
        play: false,
    },
};

const motherShipTravelSpinSpeed = 0.25;
const motherShipAimTurnSpeed = Math.PI * 2;
const vehicleSkidLifetime = 3;
const vehicleSkidZOrd = 9;
const vehicleSkidSampleInterval = 0.025;
const vehicleSkidMaxSegmentDistance = 2.5;
const vehicleFrontTireTrackHalfWidth = 1.48;
const vehicleFrontTireAxleOffset = 2.05;

interface VehicleSkidSegment {
    start: Vec2;
    end: Vec2;
    age: number;
}

export class Npc implements AbstractObject {
    __id!: number;
    __type!: ObjectType.Npc;
    active!: boolean;

    sprite = new PIXI.AnimatedSprite([PIXI.Texture.EMPTY]);
    gunSprite = new PIXI.Sprite();
    targetSprite = new PIXI.Sprite();
    skidGraphics = new PIXI.Graphics();
    steeringSprite = new PIXI.Sprite();
    paintSprite = new PIXI.Sprite();
    steeringPaintSprite = new PIXI.Sprite();
    frontTireGraphics = [new PIXI.Graphics(), new PIXI.Graphics()];
    soundLoadingInstance: SoundHandle | null = null;
    soundChargeLoading: SoundHandle | null = null;
    engineSoundInstance: SoundHandle | null = null;
    driftSoundInstance: SoundHandle | null = null;
    brakeSoundCooldown = 0;
    burbleSoundCooldown = 0;

    paintTint: number | null = null;
    isNew = false;
    exploded = false;
    type = "";
    obstacleType = "";
    layer = 0;
    healthT = 1;
    dead = false;
    teamId = 0;
    posOld = v2.create(0, 0);
    pos = v2.create(0, 0);
    visualPos = v2.create(0, 0);
    visualPosOld = v2.create(0, 0);
    rot = 0;
    visualRot = 0;
    vehicleVisualRot = 0;
    vehicleVisualRotOld = 0;
    vehicleInterpTicker = 0;
    vehicleSnapshots = new SnapshotBuffer();
    scale = 1;
    speed = 0;
    gear = 0;
    driftIntensity = 0;
    steering = 0;
    visualSteering = 0;
    visualSteeringOld = 0;
    driftSmokeTicker = 0;
    skidSampleTicker = 0;
    skidSegments: VehicleSkidSegment[] = [];
    skidLastTirePositions: Vec2[] | null = null;
    imgScale = 1;
    collider!: Collider;
    state: string | null = null;
    stepDistance = 0;
    invisibleTicker = false;
    targetActive = false;
    targetPos = v2.create(0, 0);

    constructor() {
        this.sprite.anchor.set(0.5, 0.5);
        this.sprite.visible = false;
        this.gunSprite.texture = PIXI.Texture.EMPTY;
        this.gunSprite.anchor.set(0.5, 0.5);
        this.gunSprite.visible = false;
        this.sprite.addChild(this.gunSprite);
        this.steeringSprite.visible = false;
        this.paintSprite.anchor.set(0.5, 0.5);
        this.sprite.addChild(this.paintSprite);
        this.steeringSprite.addChild(this.steeringPaintSprite);
        this.targetSprite.texture = PIXI.Texture.EMPTY;
        this.targetSprite.anchor.set(0.5, 0.5);
        this.targetSprite.tint = 0xffffff;
        this.targetSprite.visible = false;
        for (const tire of this.frontTireGraphics) {
            tire.beginFill(0x0b0c0e);
            tire.drawRoundedRect(-0.65, -0.24, 1.3, 0.48, 0.2);
            tire.endFill();
            tire.lineStyle(0.045, 0x565960, 0.9);
            tire.drawRoundedRect(-0.55, -0.16, 1.1, 0.32, 0.13);
            tire.visible = false;
        }
    }

    m_init() {
        this.paintTint = null;
        this.isNew = false;
        this.exploded = false;
        this.sprite.visible = false;
        this.steeringSprite.visible = false;
        this.gunSprite.visible = false;
        this.targetSprite.visible = false;
        this.targetActive = false;
        this.state = null;
        this.stepDistance = 0;
        this.soundLoadingInstance = null;
        this.soundChargeLoading = null;
        this.engineSoundInstance = null;
        this.driftSoundInstance = null;
        this.brakeSoundCooldown = 0;
        this.burbleSoundCooldown = 0;
        this.gear = 0;
        this.driftSmokeTicker = 0;
        this.steering = 0;
        this.visualSteering = 0;
        this.visualSteeringOld = 0;
        this.skidSampleTicker = 0;
        this.skidSegments.length = 0;
        this.skidLastTirePositions = null;
        this.skidGraphics.clear();
        this.skidGraphics.visible = false;
        for (const tire of this.frontTireGraphics) {
            tire.visible = false;
        }
        this.vehicleInterpTicker = 0;
        this.vehicleSnapshots.clear();
    }

    m_free() {
        this.sprite.visible = false;
        this.steeringSprite.visible = false;
        this.gunSprite.visible = false;
        this.targetSprite.visible = false;
        this.skidGraphics.clear();
        this.skidGraphics.visible = false;
        for (const tire of this.frontTireGraphics) {
            tire.visible = false;
        }
        this.skidSegments.length = 0;
        this.skidLastTirePositions = null;
        this.soundLoadingInstance?.stop();
        this.soundChargeLoading?.stop();
        this.engineSoundInstance?.stop();
        this.driftSoundInstance?.stop();
        this.soundLoadingInstance = null;
        this.soundChargeLoading = null;
        this.engineSoundInstance = null;
        this.driftSoundInstance = null;
        this.burbleSoundCooldown = 0;
        this.gear = 0;
    }

    m_updateData(
        data: ObjectData<ObjectType.Npc>,
        fullUpdate: boolean,
        isNew: boolean,
        ctx: Ctx,
    ) {
        if (fullUpdate) {
            this.type = data.type;
            this.obstacleType = data.obstacleType;
            this.layer = data.layer;
            this.healthT = data.healthT;
            this.dead = data.dead;
            this.teamId = data.teamId;
        }

        const def = NpcDefs[this.type];
        if (!def) return;
        const isVehicle = !!def.vehicle;

        if (isNew && (!isVehicle || this.type === "motherShip")) {
            ctx.resourceManager?.loadAtlas("contact");
            this.targetSprite.texture = PIXI.Texture.from("map-target.img");
        }

        if (isVehicle && !isNew) {
            this.visualPosOld = v2.copy(this.visualPos);
            this.vehicleVisualRotOld = this.vehicleVisualRot;
            this.visualSteeringOld = this.visualSteering;
            this.vehicleInterpTicker = 0;
        }
        this.posOld = isNew ? v2.copy(data.pos) : v2.copy(this.pos);
        this.pos = v2.copy(data.pos);
        if (isVehicle) {
            this.vehicleSnapshots.push(data.pos, v2.create(1, 0), isNew);
        }
        this.rot = data.ori;
        this.scale = data.scale;
        const previousSpeed = this.speed;
        const previousGear = this.gear;
        this.speed = data.speed;
        this.driftIntensity = data.driftIntensity;
        this.steering = data.steering;
        this.gear = isVehicle ? getVehicleGear(def.vehicle!, math.max(this.speed, 0)) : 0;
        this.imgScale = def.img.scale;
        this.collider = collider.transform(def.collision, this.pos, this.rot, this.scale);
        this.invisibleTicker = data.invisibleTicker;
        this.targetActive = data.targetActive;
        if (data.targetActive) this.targetPos = v2.copy(data.targetPos);
        this.targetSprite.visible = data.targetActive;
        this.sprite.alpha = this.dead ? 0.75 : this.invisibleTicker ? 0.2 : def.img.alpha;

        if (isNew) {
            this.isNew = true;
            this.exploded = ctx.map.deadObstacleIds.includes(this.__id);
            this.visualRot = this.rot;
            this.visualPos = v2.copy(this.pos);
            this.visualPosOld = v2.copy(this.pos);
            this.vehicleVisualRot = this.rot;
            this.vehicleVisualRotOld = this.rot;
            this.visualSteering = this.steering;
            this.visualSteeringOld = this.steering;
        }

        const wasDriving = this.state === "drive";
        const state = def.states.find((candidate) => candidate.name === data.state);
        if (data.state !== this.state) {
            this.setState(def, state?.animation ?? "none");
            this.state = data.state;
            if (isVehicle) {
                if (data.state === "drive" && !wasDriving) {
                    ctx.audioManager.playSound(def.vehicle?.sound.start ?? "", {
                        channel: "sfx",
                        soundPos: this.pos,
                        layer: this.layer,
                    });
                } else if (data.state !== "drive" && wasDriving) {
                    this.engineSoundInstance?.stop();
                    this.engineSoundInstance = null;
                    ctx.audioManager.playSound(def.vehicle?.sound.stop ?? "", {
                        channel: "sfx",
                        soundPos: this.pos,
                        layer: this.layer,
                    });
                }
            }
        }
        if (
            isVehicle &&
            data.state === "drive" &&
            this.brakeSoundCooldown <= 0 &&
            Math.abs(previousSpeed) > 2 &&
            Math.sign(previousSpeed) === Math.sign(this.speed) &&
            Math.abs(previousSpeed) - Math.abs(this.speed) > 0.45
        ) {
            ctx.audioManager.playSound(def.vehicle?.sound.brake ?? "", {
                channel: "sfx",
                soundPos: this.pos,
                layer: this.layer,
                volumeScale: 0.55,
            });
            this.brakeSoundCooldown = 0.45;
        }
        if (
            isVehicle &&
            !isNew &&
            data.state === "drive" &&
            previousGear > 0 &&
            this.gear > previousGear
        ) {
            this.emitExhaustEffect(ctx, def, true);
        } else if (
            isVehicle &&
            !isNew &&
            data.state === "drive" &&
            this.speed > 3.5 &&
            previousSpeed - this.speed > 0.08 &&
            this.burbleSoundCooldown <= 0
        ) {
            this.emitExhaustEffect(ctx, def, false);
            this.burbleSoundCooldown = util.random(0.48, 0.72);
        }
    }

    private setState(def: NpcDef, animationName: keyof typeof SpriteAnimDefs) {
        const animation = SpriteAnimDefs[animationName];
        const sprites = this.dead
            ? [def.img.residue]
            : def.vehicle && this.type !== "motherShip"
              ? [def.img.sprite]
              : animation.sprites;
        this.sprite.stop();
        this.sprite.textures =
            sprites.length > 0
                ? sprites.map((sprite) => PIXI.Texture.from(sprite))
                : [PIXI.Texture.EMPTY];
        this.sprite.anchor.set(0.5, 0.5);
        this.sprite.tint = def.img.tint;
        this.sprite.alpha = this.dead ? 0.75 : def.img.alpha;
        this.sprite.visible = sprites.length > 0;
        this.gunSprite.texture = def.gunImg
            ? PIXI.Texture.from(def.gunImg.sprite)
            : PIXI.Texture.EMPTY;
        this.gunSprite.position.set(500, 0);
        const steeringImg = def.vehicle?.steeringImg;
        this.steeringSprite.visible = !this.dead && !!steeringImg;
        if (steeringImg) {
            this.steeringSprite.texture = PIXI.Texture.from(steeringImg.sprite);
            this.steeringSprite.anchor.set(steeringImg.anchor.x, steeringImg.anchor.y);
            this.steeringSprite.tint = def.img.tint;
        }
        const paint = def.vehicle?.paint;
        this.paintSprite.visible = !!paint;
        this.steeringPaintSprite.visible = !!paint;
        if (paint) {
            this.paintSprite.texture = PIXI.Texture.from(paint.sprite);
            this.steeringPaintSprite.texture = PIXI.Texture.from(paint.steeringSprite);
            this.steeringPaintSprite.anchor.copyFrom(this.steeringSprite.anchor);
            this.setPaintTint(this.paintTint ?? paint.tint);
        }
        this.gunSprite.visible = !this.dead && !!def.gunImg;

        if (!this.dead && animation.play) {
            this.sprite.loop = animation.loop;
            this.sprite.animationSpeed = animation.speed / 100;
            this.sprite.play();
        }
    }

    setPaintTint(tint: number) {
        this.paintTint = tint;
        this.paintSprite.tint = tint;
        this.steeringPaintSprite.tint = tint;
    }

    getInteraction() {
        if (!NpcDefs[this.type]?.vehicle || this.dead || this.state === "drive") {
            return null;
        }
        return {
            action: "game-drive",
            object: NpcDefs[this.type].vehicle!.displayName,
        };
    }

    update(
        dt: number,
        map: Map,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
        activePlayer: Player,
        renderer: Renderer,
        camera: Camera,
    ) {
        this.brakeSoundCooldown = Math.max(0, this.brakeSoundCooldown - dt);
        this.burbleSoundCooldown = Math.max(0, this.burbleSoundCooldown - dt);
        const def = NpcDefs[this.type];
        if (!def) return;

        if (this.type === "motherShip") {
            const locallyDriven =
                activePlayer.m_netData.m_vehicleId === this.__id && !activePlayer.isNew;
            this.visualPos = locallyDriven
                ? v2.copy(activePlayer.m_visualPos)
                : v2.copy(this.pos);
            if (this.state === "drive") {
                this.visualRot = this.rot;
                this.vehicleVisualRot = this.rot;
            } else if (this.state === "cannon" && this.targetActive) {
                const angleDiff = math.angleDiff(this.visualRot, this.rot);
                const maxTurn = motherShipAimTurnSpeed * dt;
                this.visualRot += math.clamp(angleDiff, -maxTurn, maxTurn);
            } else if (!this.targetActive) {
                this.visualRot += motherShipTravelSpinSpeed * dt;
            }
            this.visualRot = math.fmod(this.visualRot + Math.PI, Math.PI * 2) - Math.PI;

            const intersectsPlayer = collider.intersectCircle(
                this.collider,
                activePlayer.m_pos,
                activePlayer.m_rad,
            );
            this.sprite.alpha = this.invisibleTicker
                ? 0.2
                : intersectsPlayer
                  ? 0.5
                  : this.dead
                    ? 0.75
                    : 1;
            if (
                (!this.soundLoadingInstance ||
                    !audioManager.isSoundPlaying(this.soundLoadingInstance)) &&
                !activePlayer.m_netData.m_dead
            ) {
                this.soundLoadingInstance = audioManager.playSound("mothership_mov_01", {
                    channel: "activePlayer",
                    soundPos: this.pos,
                    fallOff: 3,
                    layer: this.layer,
                    filter: "muffled",
                });
            }
        } else if (this.type === "skitter") {
            this.stepDistance += v2.length(v2.sub(this.posOld, this.pos));
            if (this.stepDistance > 3 && !this.dead && !activePlayer.m_netData.m_dead) {
                this.stepDistance = 0;
                audioManager.playGroup("footstep_skitter", {
                    soundPos: this.pos,
                    fallOff: 3,
                    layer: this.layer,
                    filter: "muffled",
                });
            }
        } else if (def.vehicle) {
            this.vehicleInterpTicker += dt;
            const locallyDriven =
                activePlayer.m_netData.m_vehicleId === this.__id && !activePlayer.isNew;
            if (locallyDriven) {
                this.visualPos = v2.copy(activePlayer.m_visualPos);
            } else if (camera.m_interpEnabled) {
                const bufferedPos = v2.create(0, 0);
                if (this.vehicleSnapshots.sample(bufferedPos, null)) {
                    this.visualPos = bufferedPos;
                } else {
                    const interpolationT = math.clamp(
                        this.vehicleInterpTicker /
                            Math.max(camera.m_interpInterval, 0.001),
                        0,
                        1,
                    );
                    this.visualPos = v2.lerp(interpolationT, this.visualPosOld, this.pos);
                }
            } else {
                this.visualPos = v2.copy(this.pos);
            }
            const rotationT = camera.m_interpEnabled
                ? math.clamp(
                      this.vehicleInterpTicker / Math.max(camera.m_interpInterval, 0.001),
                      0,
                      1,
                  )
                : 1;
            this.vehicleVisualRot =
                this.vehicleVisualRotOld +
                math.angleDiff(this.vehicleVisualRotOld, this.rot) * rotationT;
            this.visualSteering = math.lerp(
                rotationT,
                this.visualSteeringOld,
                this.steering,
            );
            this.updateDriftSmoke(dt, particleBarn, def);
            this.updateSkidMarks(dt, camera, renderer, def);
            this.updateFrontTires(camera, renderer, def);

            const driving = this.state === "drive" && !this.dead;
            const drifting =
                driving &&
                this.driftIntensity >= def.vehicle.drift.smokeThreshold &&
                Math.abs(this.speed) >= def.vehicle.drift.minSpeed;
            if (
                driving &&
                (!this.engineSoundInstance ||
                    !audioManager.isSoundPlaying(this.engineSoundInstance))
            ) {
                this.engineSoundInstance = audioManager.playSound(
                    def.vehicle?.sound.loop ?? "",
                    {
                        channel: "sfx",
                        soundPos: this.pos,
                        layer: this.layer,
                        loop: true,
                        volumeScale: 0.7,
                    },
                );
            }
            if (this.engineSoundInstance) {
                audioManager.updateSound(this.engineSoundInstance, "sfx", this.pos, {
                    layer: this.layer,
                    rangeMult: 1.25,
                    volumeScale: driving ? 0.7 : 0,
                });
                const speedT = math.clamp(
                    Math.abs(this.speed) / (def.vehicle?.maxForwardSpeed ?? 26),
                    0,
                    1,
                );
                const vehicle = def.vehicle;
                if (vehicle && this.speed > 0 && this.gear > 0) {
                    const gearMinSpeed =
                        this.gear === 1
                            ? 0
                            : vehicle.transmission.gearSpeeds[this.gear - 2];
                    const gearMaxSpeed =
                        vehicle.transmission.gearSpeeds[this.gear - 1] ??
                        vehicle.maxForwardSpeed;
                    const rpmT = math.clamp(
                        (this.speed - gearMinSpeed) /
                            math.max(gearMaxSpeed - gearMinSpeed, 0.01),
                        0,
                        1,
                    );
                    this.engineSoundInstance.detune =
                        vehicle.effects.engineDetune +
                        (-260 + rpmT * 760) * vehicle.effects.engineDetuneRange;
                } else {
                    this.engineSoundInstance.detune =
                        def.vehicle.effects.engineDetune +
                        (-180 + speedT * 420) * def.vehicle.effects.engineDetuneRange;
                }
            }
            if (!driving && this.engineSoundInstance) {
                this.engineSoundInstance.stop();
                this.engineSoundInstance = null;
            }
            if (
                drifting &&
                (!this.driftSoundInstance ||
                    !audioManager.isSoundPlaying(this.driftSoundInstance))
            ) {
                this.driftSoundInstance = audioManager.playSound(
                    def.vehicle.sound.drift,
                    {
                        channel: "sfx",
                        soundPos: this.pos,
                        layer: this.layer,
                        volumeScale: 0.68,
                    },
                );
            }
            if (this.driftSoundInstance) {
                audioManager.updateSound(this.driftSoundInstance, "sfx", this.pos, {
                    layer: this.layer,
                    rangeMult: 1.2,
                    volumeScale: drifting ? 0.68 : 0,
                });
            }
            if (!drifting && this.driftSoundInstance) {
                this.driftSoundInstance.stop();
                this.driftSoundInstance = null;
            }
        }

        if (this.dead && !this.exploded) {
            map.deadObstacleIds.push(this.__id);
            this.exploded = true;
            if (!this.isNew) {
                const aabb = collider.toAabb(this.collider);
                const extent = v2.mul(v2.sub(aabb.max, aabb.min), 0.5);
                const center = v2.add(aabb.min, extent);
                const particleCount = Math.floor(util.random(5, 11));
                for (let i = 0; i < particleCount; i++) {
                    const velocity = v2.mul(v2.randomUnit(), util.random(5, 15));
                    particleBarn.addParticle(
                        def.explodeParticle,
                        this.layer,
                        center,
                        velocity,
                    );
                }
                if (this.type === "skitter") {
                    audioManager.playSound("skitter_destroy_01", {
                        channel: "sfx",
                        soundPos: center,
                        layer: this.layer,
                        filter: "muffled",
                    });
                }
            }
        }

        if (this.sprite.visible && this.state) {
            let zOrd = this.dead ? 5 : def.img.zIdx;
            let layer = this.layer;
            if (
                !this.dead &&
                zOrd >= 50 &&
                this.layer === 0 &&
                activePlayer.layer === 0
            ) {
                zOrd += 100;
                layer |= 2;
            }
            renderer.addPIXIObj(
                this.sprite,
                layer,
                zOrd,
                Math.floor(this.scale * 1000) * 65535 + this.__id,
            );

            if (this.steeringSprite.visible) {
                renderer.addPIXIObj(this.steeringSprite, layer, zOrd - 0.1, this.__id);
            }

            if (this.targetSprite.visible) {
                renderer.addPIXIObj(
                    this.targetSprite,
                    this.layer,
                    31,
                    this.__id + 524288,
                );
            }

            if (
                this.state === "cannon" &&
                (!this.soundChargeLoading ||
                    !audioManager.isSoundPlaying(this.soundChargeLoading)) &&
                !activePlayer.m_netData.m_dead
            ) {
                this.soundChargeLoading = audioManager.playSound("mothership_reload_01", {
                    channel: "activePlayer",
                    soundPos: this.pos,
                    fallOff: 3,
                    layer: this.layer,
                    filter: "muffled",
                });
            }
        }

        this.isNew = false;
    }

    render(camera: Camera) {
        const isVehicle = !!NpcDefs[this.type]?.vehicle;
        const renderPos = isVehicle ? this.visualPos : this.pos;
        const screenPos = camera.m_pointToScreen(renderPos);
        const screenScale = camera.m_pixels(this.scale * this.imgScale);
        this.sprite.position.set(screenPos.x, screenPos.y);
        this.sprite.scale.set(screenScale, screenScale);
        this.sprite.rotation =
            this.type === "motherShip"
                ? -this.visualRot
                : isVehicle
                  ? -this.vehicleVisualRot + Math.PI * 0.5
                  : -this.rot;

        const steeringImg = NpcDefs[this.type]?.vehicle?.steeringImg;
        if (steeringImg && this.steeringSprite.visible) {
            const forward = v2.create(
                Math.cos(this.vehicleVisualRot),
                Math.sin(this.vehicleVisualRot),
            );
            const pivotPos = camera.m_pointToScreen(
                v2.add(renderPos, v2.mul(forward, steeringImg.pivotOffset * this.scale)),
            );
            this.steeringSprite.position.set(pivotPos.x, pivotPos.y);
            this.steeringSprite.scale.set(screenScale, screenScale);
            this.steeringSprite.rotation = this.sprite.rotation - this.getSteerAngle();
            this.steeringSprite.alpha = this.sprite.alpha;
        }

        if (this.targetActive) {
            const targetScreenPos = camera.m_pointToScreen(this.targetPos);
            const targetScreenScale = camera.m_pixels(0.5);
            this.targetSprite.position.set(targetScreenPos.x, targetScreenPos.y);
            this.targetSprite.scale.set(targetScreenScale, targetScreenScale);
            this.targetSprite.rotation = 0;
        }
    }

    getSteerAngle() {
        const vehicle = NpcDefs[this.type]?.vehicle;
        if (!vehicle) return 0;
        const speedT = math.clamp(Math.abs(this.speed) / vehicle.maxForwardSpeed, 0, 1);
        return (
            this.visualSteering *
            math.lerp(
                speedT,
                vehicle.handling.lowSpeedSteerAngle,
                vehicle.handling.highSpeedSteerAngle,
            )
        );
    }

    private updateDriftSmoke(dt: number, particleBarn: ParticleBarn, def: NpcDef) {
        const drift = def.vehicle?.drift;
        if (
            !drift ||
            this.dead ||
            this.state !== "drive" ||
            this.driftIntensity < drift.smokeThreshold ||
            Math.abs(this.speed) < drift.minSpeed
        ) {
            this.driftSmokeTicker = 0;
            return;
        }

        this.driftSmokeTicker -= dt;
        if (this.driftSmokeTicker > 0) return;
        this.driftSmokeTicker = math.lerp(this.driftIntensity, 0.09, 0.025);

        const forward = v2.create(
            Math.cos(this.vehicleVisualRot),
            Math.sin(this.vehicleVisualRot),
        );
        const side = v2.perp(forward);
        const singleTrack = def.vehicle!.effects.tireTrackHalfWidth === 0;
        const rearCenter = v2.add(
            this.visualPos,
            v2.mul(forward, singleTrack ? -def.vehicle!.handling.wheelBase * 0.5 : -2.45),
        );
        for (const sideOffset of singleTrack ? [0] : [-1.15, 1.15]) {
            const pos = v2.add(rearCenter, v2.mul(side, sideOffset));
            const velocity = v2.add(
                v2.mul(forward, -util.random(0.35, 0.9)),
                v2.mul(side, util.random(-0.45, 0.45)),
            );
            particleBarn.addParticle(
                "vehicleTireSmoke",
                this.layer,
                pos,
                velocity,
                0.75 + this.driftIntensity * 0.45,
                util.random(0, Math.PI * 2),
                null,
                21,
            );
        }
    }

    private updateSkidMarks(dt: number, camera: Camera, renderer: Renderer, def: NpcDef) {
        for (const segment of this.skidSegments) {
            segment.age += dt;
        }
        this.skidSegments = this.skidSegments.filter(
            (segment) => segment.age < vehicleSkidLifetime,
        );

        const drift = def.vehicle?.drift;
        const drifting =
            !!drift &&
            !this.dead &&
            this.state === "drive" &&
            this.driftIntensity >= drift.smokeThreshold &&
            Math.abs(this.speed) >= drift.minSpeed;

        if (!drifting) {
            this.skidSampleTicker = 0;
            this.skidLastTirePositions = null;
        } else {
            this.skidSampleTicker -= dt;
            if (this.skidSampleTicker <= 0) {
                this.skidSampleTicker = vehicleSkidSampleInterval;
                const forward = v2.create(
                    Math.cos(this.vehicleVisualRot),
                    Math.sin(this.vehicleVisualRot),
                );
                const side = v2.perp(forward);
                const halfWheelBase = def.vehicle!.handling.wheelBase * 0.5;
                const trackHalfWidth = def.vehicle!.effects.tireTrackHalfWidth;
                const sideOffsets =
                    trackHalfWidth === 0 ? [0] : [-trackHalfWidth, trackHalfWidth];
                const tirePositions: Vec2[] = [];

                for (const forwardOffset of [halfWheelBase, -halfWheelBase]) {
                    const axleCenter = v2.add(
                        this.visualPos,
                        v2.mul(forward, forwardOffset),
                    );
                    for (const sideOffset of sideOffsets) {
                        tirePositions.push(v2.add(axleCenter, v2.mul(side, sideOffset)));
                    }
                }

                if (this.skidLastTirePositions) {
                    for (let i = 0; i < tirePositions.length; i++) {
                        const start = this.skidLastTirePositions[i];
                        const end = tirePositions[i];
                        const distance = v2.length(v2.sub(end, start));
                        if (
                            distance >= 0.01 &&
                            distance <= vehicleSkidMaxSegmentDistance
                        ) {
                            this.skidSegments.push({
                                start: v2.copy(start),
                                end: v2.copy(end),
                                age: 0,
                            });
                        }
                    }
                }
                this.skidLastTirePositions = tirePositions;
            }
        }

        this.skidGraphics.clear();
        this.skidGraphics.visible = this.skidSegments.length > 0;
        if (!this.skidGraphics.visible) return;

        const lineWidth = Math.max(camera.m_scaleToScreen(0.42), 6);
        for (const segment of this.skidSegments) {
            const fadeT = math.clamp((vehicleSkidLifetime - segment.age) / 0.65, 0, 1);
            const start = camera.m_pointToScreen(segment.start);
            const end = camera.m_pointToScreen(segment.end);
            this.skidGraphics.lineStyle({
                width: lineWidth,
                color: 0x151515,
                alpha: 0.48 * fadeT,
                cap: PIXI.LINE_CAP.ROUND,
                join: PIXI.LINE_JOIN.ROUND,
            });
            this.skidGraphics.moveTo(start.x, start.y);
            this.skidGraphics.lineTo(end.x, end.y);
        }
        renderer.addPIXIObj(this.skidGraphics, this.layer, vehicleSkidZOrd, this.__id);
    }

    private updateFrontTires(camera: Camera, renderer: Renderer, def: NpcDef) {
        const vehicle = def.vehicle;
        const visible =
            !!vehicle?.effects.steeringTires &&
            !this.dead &&
            this.state === "drive" &&
            Math.abs(this.visualSteering) > 0.02;
        for (const tire of this.frontTireGraphics) {
            tire.visible = visible;
        }
        if (!visible || !vehicle) return;

        const forward = v2.create(
            Math.cos(this.vehicleVisualRot),
            Math.sin(this.vehicleVisualRot),
        );
        const side = v2.perp(forward);
        const frontAxleCenter = v2.add(
            this.visualPos,
            v2.mul(forward, vehicleFrontTireAxleOffset),
        );
        const tireRotation = -(this.vehicleVisualRot + this.getSteerAngle());
        const tireScale = camera.m_scaleToScreen(1);

        for (let i = 0; i < this.frontTireGraphics.length; i++) {
            const sideOffset =
                i === 0
                    ? -vehicleFrontTireTrackHalfWidth
                    : vehicleFrontTireTrackHalfWidth;
            const tirePos = camera.m_pointToScreen(
                v2.add(frontAxleCenter, v2.mul(side, sideOffset)),
            );
            const tire = this.frontTireGraphics[i];
            tire.position.set(tirePos.x, tirePos.y);
            tire.scale.set(tireScale, tireScale);
            tire.rotation = tireRotation;
            renderer.addPIXIObj(tire, this.layer, 21.5, this.__id * 2 + i);
        }
    }

    private emitExhaustEffect(ctx: Ctx, def: NpcDef, shifting: boolean) {
        const vehicle = def.vehicle;
        if (!vehicle) return;

        const forward = v2.create(Math.cos(this.rot), Math.sin(this.rot));
        const side = v2.perp(forward);
        const rearCenter = v2.add(
            this.pos,
            v2.mul(forward, -vehicle.effects.exhaustBack),
        );
        const exhaustSides = vehicle.effects.exhaustSides;
        const exhaustOffsets = shifting
            ? exhaustSides
            : [util.randomItem(exhaustSides) ?? 0];

        for (const sideOffset of exhaustOffsets) {
            const pos = v2.add(rearCenter, v2.mul(side, sideOffset));
            const velocity = v2.add(
                v2.mul(forward, util.random(-3.2, -2.2)),
                v2.mul(side, util.random(-0.3, 0.3)),
            );
            ctx.particleBarn.addParticle(
                "vehicleExhaustFlame",
                this.layer,
                pos,
                velocity,
                shifting ? 1 : 0.72,
                -this.rot,
                null,
                21,
            );
            if (shifting) {
                ctx.particleBarn.addParticle(
                    "vehicleTireSmoke",
                    this.layer,
                    pos,
                    v2.mul(forward, -0.8),
                    0.42,
                    util.random(0, Math.PI * 2),
                    null,
                    21,
                );
            }
        }

        if (shifting) {
            ctx.audioManager.playSound(vehicle.sound.shift, {
                channel: "sfx",
                soundPos: this.pos,
                layer: this.layer,
                fallOff: 2,
                rangeMult: 1.15,
                volumeScale: 0.75,
            });
        } else {
            ctx.audioManager.playGroup(vehicle.sound.burble, {
                soundPos: this.pos,
                layer: this.layer,
                fallOff: 2,
                rangeMult: 1.1,
                volumeScale: 0.5,
                detune: util.random(-140, 90),
            });
        }
    }
}
