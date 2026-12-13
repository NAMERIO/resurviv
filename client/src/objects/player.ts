import * as PIXI from "pixi.js-legacy";
import { AmongUsRoleDefs } from "../../../shared/defs/amongUsRoleDefs";
import { GameObjectDefs, type LootDef } from "../../../shared/defs/gameObjectDefs";
import { DamageStreakDefs } from "../../../shared/defs/gameObjects/damageStreakDefs";
import type { DeathEffectDef } from "../../../shared/defs/gameObjects/deathEffectDefs";
import type {
    BackpackDef,
    BoostDef,
    ChestDef,
    HealDef,
    HelmetDef,
} from "./../../../shared/defs/gameObjects/gearDefs";
import type { GunDef } from "../../../shared/defs/gameObjects/gunDefs";
import type { GunSkinDef } from "../../../shared/defs/gameObjects/gunSkinDefs";
import type { MeleeDef } from "../../../shared/defs/gameObjects/meleeDefs";
import type { OutfitDef } from "../../../shared/defs/gameObjects/outfitDefs";
import type { RoleDef } from "../../../shared/defs/gameObjects/roleDefs";
import type { ThrowableDef } from "../../../shared/defs/gameObjects/throwableDefs";
import { MapObjectDefs } from "../../../shared/defs/mapObjectDefs";
import type { ObstacleDef } from "../../../shared/defs/mapObjectsTyping";
import { NpcDefs } from "../../../shared/defs/npcDefs";
import {
    Action,
    Anim,
    GameConfig,
    HasteType,
    Input,
    type WeaponSlot,
} from "../../../shared/gameConfig";
import type { ObjectData, ObjectType } from "../../../shared/net/objectSerializeFns";
import {
    type DeveloperPlayerVitals,
    type GroupStatus,
    getPlayerStatusUpdateRate,
    type LocalDataWithDirty,
    type PlayerInfo,
    type PlayerStatus,
} from "../../../shared/net/updateMsg";
import { coldet } from "../../../shared/utils/coldet";
import { collider } from "../../../shared/utils/collider";
import { collisionHelpers } from "../../../shared/utils/collisionHelpers";
import { math } from "../../../shared/utils/math";
import type { River } from "../../../shared/utils/river";
import { util } from "../../../shared/utils/util";
import { type Vec2, v2 } from "../../../shared/utils/v2";
import { Animations, Bones, IdlePoses, Pose } from "../animData";
import type { AudioManager } from "../audioManager";
import type { Camera } from "../camera";
import type { DebugRenderOpts } from "../config";
import { debugLines } from "../debug/debugLines";
import { device } from "../device";
import { errorLogManager } from "../errorLogs";
import type { Ctx } from "../game";
import { gameMod } from "../gameMod";
import { graphicsSettings } from "../graphics";
import { gunCycleAnimName, gunReloadAnimName, isGunAnim } from "../gunAnimData";
import { helpers } from "../helpers";
import type { InputHandler } from "../input";
import type { InputBinds } from "./../inputBinds";
import { SnapshotBuffer } from "../interpClock";
import type { SoundHandle } from "../lib/createJS";
import type { Map } from "../map";
import type { Renderer } from "../renderer";
import type { UiManager2 } from "../ui/ui2";
import type { LootBarn } from "./loot";
import { Pool } from "./objectPool";
import type { Obstacle } from "./obstacle";
import type { Emitter, ParticleBarn } from "./particles";
import { halloweenSpriteMap } from "./projectile";
import { createCasingParticle } from "./shot";

const removeAlguienClient = (() => {
    try {
        return localStorage.getItem("remove-alguien-client") === "true";
    } catch {
        return false;
    }
})();

const submergeMaskScaleFactor = 0.1;

function perksEqual(a: Array<{ type: string }>, b: Array<{ type: string }>) {
    if (a.length != b.length) {
        return false;
    }
    for (let i = 0; i < a.length; i++) {
        if (a[i].type != b[i].type) {
            return false;
        }
    }
    return true;
}
function createPlayerNameText() {
    const nameStyle = {
        fontFamily: "Roboto Condensed, Arial, sans-serif",
        fontWeight: "bold",
        fontSize: device.pixelRatio > 1 ? 30 : 22,
        align: "center",
        fill: 65535,
        stroke: 0,
        strokeThickness: 0,
        dropShadow: true,
        dropShadowColor: "#000000",
        dropShadowBlur: 1,
        dropShadowAngle: Math.PI / 3,
        dropShadowDistance: 1,
    } satisfies Partial<PIXI.ITextStyle>;
    const nameText = new PIXI.Text("", nameStyle);
    nameText.anchor.set(0.5, 0.5);
    nameText.scale.set(0.5, 0.5);
    nameText.position.set(0, 30);
    nameText.visible = false;
    return nameText;
}

function drawDeveloperVitals(gfx: PIXI.Graphics, health: number, boost: number) {
    const width = 48;
    const height = 5;
    const x = -width / 2;
    const healthY = -38;
    const boostY = -31;
    const healthT = math.clamp(health / 100, 0, 1);
    let healthColor = 0xff0000;
    if (health > 25) {
        if (math.eqAbs(health, 100, 0.2)) {
            healthColor = 0xb3b3b3;
        } else if (health >= 75) {
            healthColor = 0xffffff;
        } else {
            const green = Math.floor(45 + ((112 - 45) / 45) * health);
            const blue = Math.floor(45 + ((112 - 45) / 45) * health);
            healthColor = (0xff << 16) | (green << 8) | blue;
        }
    }

    gfx.clear();
    // Match the game's health counter: translucent rounded base and its
    // grey/white/pink/red health progression.
    gfx.beginFill(0x000000, 0.4).drawRoundedRect(x, healthY, width, height, 2).endFill();
    if (healthT > 0) {
        gfx.beginFill(healthColor)
            .drawRoundedRect(x, healthY, math.max(1, width * healthT), height, 2)
            .endFill();
    }

    // Match the four differently-sized and colored sections in the game boost UI.
    const boostColors = [0xff901a, 0xff751a, 0xff6616, 0xff5600];
    const boostWidths = [12, 12, 18, 6];
    const gap = 1;
    const contentWidth = width - gap * 3;
    const boostLeft = math.clamp(boost / 100, 0, 1) * contentWidth;
    let cursor = x;
    let consumed = 0;
    for (let i = 0; i < boostWidths.length; i++) {
        const segmentWidth = (boostWidths[i] / width) * contentWidth;
        gfx.beginFill(0x000000, 0.4)
            .drawRoundedRect(
                cursor,
                boostY,
                segmentWidth,
                height,
                i === 0 || i === 3 ? 1.5 : 0,
            )
            .endFill();
        const fillWidth = math.clamp(boostLeft - consumed, 0, segmentWidth);
        if (fillWidth > 0) {
            gfx.beginFill(boostColors[i])
                .drawRoundedRect(
                    cursor,
                    boostY,
                    fillWidth,
                    height,
                    i === 0 || i === 3 ? 1.5 : 0,
                )
                .endFill();
        }
        consumed += segmentWidth;
        cursor += segmentWidth + gap;
    }
}

function createSprite() {
    const sprite = new PIXI.Sprite();
    sprite.texture = PIXI.Texture.EMPTY;
    sprite.anchor.set(0.5, 0.5);
    sprite.scale.set(1, 1);
    sprite.tint = 0xffffff;
    sprite.visible = false;
    return sprite;
}

const galaxyFragmentShader = `
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform sampler2D uGalaxy;
uniform float uTime;
uniform vec2 uWorldOffset;
uniform vec2 uSampleOffset;
uniform float uOutline;
uniform float uOutlineWidth;

void main() {
    float alpha = texture2D(uSampler, vTextureCoord).a;
    vec2 drift = vec2(uTime * 2.0, uTime * -1.15);
    vec2 rawUv = (gl_FragCoord.xy + uWorldOffset + uSampleOffset + drift) / 512.0;
    // Mirror each repeat so both sides of every boundary sample the same edge.
    // The inset also keeps linear filtering and mipmaps away from the tile border.
    vec2 galaxyUv = 1.0 - abs(fract(rawUv * 0.5) * 2.0 - 1.0);
    galaxyUv = mix(vec2(0.5 / 512.0), vec2(511.5 / 512.0), galaxyUv);
    vec3 color = texture2D(uGalaxy, galaxyUv).rgb;
    vec2 edgeStep = vec2(uOutlineWidth);
    float innerAlpha = texture2D(uSampler, vTextureCoord + vec2(edgeStep.x, 0.0)).a;
    innerAlpha = min(innerAlpha, texture2D(uSampler, vTextureCoord - vec2(edgeStep.x, 0.0)).a);
    innerAlpha = min(innerAlpha, texture2D(uSampler, vTextureCoord + vec2(0.0, edgeStep.y)).a);
    innerAlpha = min(innerAlpha, texture2D(uSampler, vTextureCoord - vec2(0.0, edgeStep.y)).a);
    vec2 diagonalStep = edgeStep * 0.7071;
    innerAlpha = min(innerAlpha, texture2D(uSampler, vTextureCoord + diagonalStep).a);
    innerAlpha = min(innerAlpha, texture2D(uSampler, vTextureCoord - diagonalStep).a);
    innerAlpha = min(innerAlpha, texture2D(uSampler, vTextureCoord + vec2(diagonalStep.x, -diagonalStep.y)).a);
    innerAlpha = min(innerAlpha, texture2D(uSampler, vTextureCoord + vec2(-diagonalStep.x, diagonalStep.y)).a);
    float outlinedInterior = smoothstep(0.2, 0.9, innerAlpha);
    color *= mix(1.0, outlinedInterior, uOutline);
    gl_FragColor = vec4(color * alpha, alpha);
}`;

function createGalaxyFilter(sampleOffset = v2.create(0, 0), outlineWidth = 0) {
    const texture = PIXI.Texture.from("/img/galaxy-outfit-texture.png");
    texture.baseTexture.wrapMode = PIXI.WRAP_MODES.REPEAT;
    return new PIXI.Filter(undefined, galaxyFragmentShader, {
        uGalaxy: texture,
        uTime: 0,
        uWorldOffset: new Float32Array(2),
        uSampleOffset: new Float32Array([sampleOffset.x, sampleOffset.y]),
        uOutline: outlineWidth > 0 ? 1 : 0,
        uOutlineWidth: outlineWidth,
    });
}

const desktopZoomRads = Object.values(GameConfig.scopeZoomRadius.desktop);
const mobileZoomRads = Object.values(GameConfig.scopeZoomRadius.mobile);
const amongUsVisionFadeDistance = 8;

class Gun {
    gunBarrel = createSprite();
    gunMag = createSprite();
    gunBall = createSprite();

    container = new PIXI.Container();
    magTop = false;
    maxScaleShoot: number;

    constructor() {
        this.container.addChild(this.gunBarrel);
        this.container.addChild(this.gunMag);
        this.container.rotation = Math.PI * 0.5;
        this.container.visible = false;
        this.maxScaleShoot = 0.0;
    }

    setVisible(vis: boolean) {
        this.container.visible = vis;
    }

    setType(type: string, skinType: string, t: number, loaded = false) {
        const gunDef = GameObjectDefs[type] as GunDef;
        const imgDef = gunDef.worldImg;
        const skinDef = GameObjectDefs[skinType] as GunSkinDef | undefined;
        const skinImg =
            skinDef?.type === "gun_skin" && skinDef.gunType === type
                ? skinDef.worldImg
                : undefined;
        this.gunBarrel.texture = PIXI.Texture.from(
            loaded && (skinImg?.onLoadComplete || imgDef.onLoadComplete)
                ? skinImg?.onLoadComplete || imgDef.onLoadComplete!
                : skinImg?.sprite || imgDef.sprite,
        );

        this.gunBarrel.anchor.set(0.5, 1);
        this.gunBarrel.position.set(0, 0);
        this.gunBarrel.scale.set((imgDef.scale.x * 0.5) / t, (imgDef.scale.y * 0.5) / t);

        this.gunBarrel.tint = skinImg?.tint ?? (skinImg ? 0xffffff : imgDef.tint);
        this.gunBarrel.visible = true;
        if (imgDef.magImg) {
            const magDef = imgDef.magImg;
            this.gunMag.texture = PIXI.Texture.from(magDef.sprite);
            this.gunMag.anchor.set(0.5, 0.5);
            this.gunMag.position.set(magDef.pos.x / t, magDef.pos.y / t);
            this.gunMag.scale.set(0.25 / t, 0.25 / t);
            this.gunMag.tint = 0xffffff;
            this.gunMag.visible = true;
            if (magDef.top) {
                this.container.addChild(this.gunMag);
            } else {
                this.container.addChildAt(this.gunMag, 0);
            }
        } else {
            this.gunMag.visible = false;
        }

        this.magTop = imgDef.magImg?.top!;

        if (imgDef.loadingBullet) {
            var ballDef = imgDef.loadingBullet;
            this.gunBall.texture = PIXI.Texture.from(ballDef.sprite);
            this.gunBall.anchor.set(0.5, 0.5);
            this.gunBall.position.set(ballDef.pos.x / t, ballDef.pos.y / t);
            this.gunBall.scale.set(0.25 / t, 0.25 / t);
            this.gunBall.tint = 0xffffff;
            this.gunBall.visible = true;

            this.maxScaleShoot = imgDef.loadingBullet.maxScale;

            if (ballDef.top) {
                this.container.addChild(this.gunBall);
            } else {
                this.container.addChildAt(this.gunBall, 0);
            }
        } else {
            this.gunBall.visible = false;
        }

        const handOffset = gunDef.isDual ? v2.create(-5.95, 0) : v2.create(-4.25, -1.75);
        if (imgDef.gunOffset) {
            handOffset.x += imgDef.gunOffset.x;
            handOffset.y += imgDef.gunOffset.y;
        }
        this.container.position.set(handOffset.x, handOffset.y);
    }
}

export interface AnimCtx {
    playerBarn: PlayerBarn;
    map: Map;
    audioManager: AudioManager;
    particleBarn: ParticleBarn;
}

export abstract class AbstractObject {
    abstract __id: number;
    abstract __type: ObjectType;
    abstract active: boolean;

    abstract m_init(): void;
    abstract m_free(): void;
    abstract m_updateData(
        data: ObjectData<ObjectType>,
        fullUpdate: boolean,
        isNew: boolean,
        ctx: Ctx,
    ): void;
}

export class Player implements AbstractObject {
    __id!: number;
    __type!: ObjectType.Player;
    active!: boolean;
    isSpectating: boolean = false;
    activeId: number = -1;

    bodySprite = createSprite();
    chestSprite = createSprite();
    flakSprite = createSprite();
    steelskinSprite = createSprite();
    phoenixSprite = createSprite();
    pyroSprite = createSprite();
    helmetSprite = createSprite();
    visorSprite = createSprite();
    captureTheFlagSprite = createSprite();
    backpackSprite = createSprite();
    handLSprite = createSprite();
    handRSprite = createSprite();
    footLSprite = createSprite();
    footRSprite = createSprite();
    hipSprite = createSprite();
    gunLSprites = new Gun();
    gunRSprites = new Gun();
    objectLSprite = createSprite();
    objectRSprite = createSprite();
    meleeSprite = createSprite();
    private trenchedCopperContainer: PIXI.Container | null = null;
    private trenchedCopperParticles: ReturnType<ParticleBarn["addParticle"]>[] = [];
    private trenchedCopperTimer = 0;
    private trenchedCopperGoldNext = false;
    private trenchedCopperPair = 0;
    meleeSwingSprite = createSprite();
    bodySubmergeSprite = createSprite();
    handLSubmergeSprite = createSprite();
    handRSubmergeSprite = createSprite();
    footLSubmergeSprite = createSprite();
    footRSubmergeSprite = createSprite();
    bodyEffectSprite = createSprite();
    patchSprite = createSprite();
    slimeSprite = createSprite();
    aimSprite = createSprite();
    frontSprite = createSprite();
    galaxyFilter: PIXI.Filter | null = null;
    handGalaxyFilter: PIXI.Filter | null = null;
    backpackGalaxyFilter: PIXI.Filter | null = null;
    meleeGalaxyFilter: PIXI.Filter | null = null;
    handLContainer = new PIXI.Container();
    handRContainer = new PIXI.Container();

    deathEffectSprite = new PIXI.AnimatedSprite([PIXI.Texture.EMPTY]);
    deathEffectContainer = new PIXI.Container();
    soundLoadingInstance = null;

    footLContainer = new PIXI.Container();
    footRContainer = new PIXI.Container();

    bodyContainer = new PIXI.Container();

    container = new PIXI.Container();
    nameText = createPlayerNameText();
    developerVitalsGfx = new PIXI.Graphics();
    auraContainer = new PIXI.Container();
    auraCircle = createSprite();
    streakRingTicker = 0;
    pulseEffectGfx = new PIXI.Graphics();
    webGfx = new PIXI.Graphics();
    webLineEnd: Vec2 | null = null;
    webLineFade = 0;
    webShootTicker = 0;
    clawAnimSeq = -1;
    clawTrailStart: Vec2 | null = null;
    clawTrailFade = 0;
    /** Things the current claw swing already showed a hit on. */
    clawHitKeys = new Set<object>();
    pulseEffectTicker = 0;
    pulseEffectActive = false;

    // Anim
    bones: Pose[] = [];
    animImageSprites: Array<{
        sprite: PIXI.Sprite;
        startTime: number;
        endTime: number;
    }> = [];
    anim = {
        type: Anim.None,
        data: {} as {
            type: string;
            mirror: boolean;
        },
        seq: -1,
        ticker: 0,
        bones: [] as Array<{
            weight: number;
            pose: Pose;
        }>,
    };

    perks: Array<{
        type: string;
        droppable: boolean;
        isNew: boolean;
    }> = [];

    // Maintain a list of just the perk types as a hasPerk() optimization
    perkTypes: string[] = [];
    perksDirty = false;
    surface: {
        type: string;
        data: {
            river?: River;
            waterColor?: number;
            isBright?: boolean;
            rippleColor?: number;
        };
    } | null = null;

    wasInWater = false;
    weapTypeOld = "";
    visualsDirty = false;
    stepDistance = 0;
    zoomFast = false;
    playedDryFire = false;
    lastSwapIdx = -1;
    hasteSeq = -1;
    cycleSoundInstance: SoundHandle | null = null;
    actionSoundInstance: SoundHandle | null = null;
    useItemEmitter: Emitter | null = null;
    hasteEmitter: Emitter | null = null;
    passiveHealEmitter: Emitter | null = null;
    burningEmitter: Emitter | null = null;
    poisonEmitter: Emitter | null = null;
    outfitMoveEmitter: Emitter | null = null;
    downed = false;
    wasDowned = false;
    bleedTicker = 0;
    biteTicker = 0;
    biteTickerSound = 0;
    submersion = 0;
    gunRecoilL = 0;
    gunRecoilR = 0;
    fireDelay = 0;

    loadedSprite = false;

    throwableState = "equip";
    lastThrowablePickupSfxTicker = 0;

    isNearDoorError = false;
    doorErrorTicker = 0;
    noCeilingRevealTicker = 0;
    frozenTicker = 0;
    updateFrozenImage = true;

    viewAabb = {
        min: v2.create(0, 0),
        max: v2.create(0, 0),
    };

    auraViewFade = 0;
    auraPulseTicker = 0;
    auraPulseDir = 1;

    renderLayer = 0;
    renderZOrd = 18;
    renderZIdx = 0;
    localInvisiblePreview = false;
    propDisguiseActive = false;

    m_action!: {
        type: Action;
        seq: number;
        seqOld: number;
        item: string;
        skin: string;
        targetId: number;
        time: number;
        duration: number;
        throttleCount: number;
        throttleTicker: number;
    };

    m_netData!: {
        m_pos: Vec2;
        m_dir: Vec2;
        m_vehicleId: number;
        m_outfit: string;
        m_meleeSkin: string;
        m_backpack: string;
        m_helmet: string;
        m_chest: string;
        m_activeWeapon: string;
        m_activeWeaponSkin: string;
        m_layer: number;
        m_dead: boolean;
        m_downed: boolean;
        m_perkSelectionPending: boolean;
        m_animType: Anim;
        m_animSeq: number;
        m_actionType: Action;
        m_actionSeq: number;
        m_wearingPan: boolean;
        m_healEffect: boolean;
        m_burnEffect: boolean;
        m_nitroLaceEffect: boolean;
        m_pulseEffect: boolean;
        m_poisonEffect: boolean;
        m_isTarget: boolean;
        m_infectedEffect: boolean;
        m_playerTransparent: boolean;
        m_biteEffect: boolean;
        m_activeStreak: string;
        m_webAnchor: Vec2 | null;
        m_frozen: boolean;
        m_frozenOri: number;
        m_hasteType: Exclude<HasteType, HasteType.Count>;
        m_hasteSeq: number;
        m_actionItem: string;
        m_scale: number;
        m_role: string;
        m_perks: Array<{
            type: string;
            droppable: boolean;
        }>;
        m_loadingBlaster: number;
        m_gunLoaded: boolean;
        m_wearingLasrSwrd: boolean;
    };

    m_localData!: {
        m_health: number;
        m_zoom: number;
        m_boost: number;
        m_scope: string;
        m_curWeapIdx: number;
        m_inventory: Record<string, number>;
        m_weapons: Array<{
            type: string;
            ammo: number;
        }>;
        m_spectatorCount: number;
        m_streakReady: boolean;
        m_streakActive: boolean;
        m_streakTimeLeft: number;
        m_streakDamageDealt: number;
        m_streakNextThreshold: number;
        m_contactPercentage: number;
        m_nitroLaceActive: boolean;
        m_nitroLacePercentage: number;
        m_hideAndSeekBlindTime: number;
        m_hideAndSeekHunterReleaseTime: number;
        m_hideAndSeekHunterReleaseSeeker: boolean;
        m_infectedRespawnTime: number;
        m_captureTheFlagRespawnTime: number;
        m_miniGameWinCountdownTime: number;
        m_miniGameWinCountdownProps: boolean;
        m_amongUsKillCooldownTime: number;
        m_webCooldownTime: number;
        m_amongUsEmergencyCallCooldownTime: number;
        m_amongUsEmergencyCallsRemaining: number;
        m_amongUsEmergencyMeetingSeq: number;
        m_vehicleId: number;
        m_vehicleSpeed: number;
    };

    throwableStatePrev!: string;

    m_rad: number = GameConfig.player.radius;
    m_bodyRad!: number;
    m_pos = v2.create(0, 0);
    m_posOld = v2.create(0, 0);
    m_dir = v2.create(1, 0);
    m_dirOld = v2.create(1, 0);
    m_visualPos = v2.create(0, 0);
    m_visualPosOld = v2.create(0, 0);
    m_visualDir = v2.create(0, 0);
    m_visualDirOld = v2.create(0, 0);
    posInterpTicker = 0;
    m_snapshots = new SnapshotBuffer();
    dirInterpolationTicker = 0;
    layer = 0;
    isLoadoutAvatar = false;
    playActionStartSfx = true;

    isNew!: boolean;
    wasInsideObstacle!: boolean;
    insideObstacleType!: string;
    lastInsideObstacleTime!: number;
    dead!: boolean;
    gunSwitchCooldown!: number;

    constructor() {
        this.bodySprite.addChild(this.bodySubmergeSprite);
        this.handLSprite.addChild(this.handLSubmergeSprite);
        this.handRSprite.addChild(this.handRSubmergeSprite);
        this.footLSprite.addChild(this.footLSubmergeSprite);
        this.footRSprite.addChild(this.footRSubmergeSprite);

        this.handLContainer.addChild(this.gunLSprites.container);
        this.handLContainer.addChild(this.handLSprite);
        this.handLContainer.addChild(this.objectLSprite);

        this.handRContainer.addChild(this.gunRSprites.container);
        this.handRContainer.addChild(this.meleeSprite);
        this.meleeSprite.addChild(this.meleeSwingSprite);
        this.handRContainer.addChild(this.handRSprite);
        this.handRContainer.addChild(this.objectRSprite);

        this.footLContainer.addChild(this.footLSprite);
        this.footRContainer.addChild(this.footRSprite);

        this.bodyContainer.addChild(this.footLContainer);
        this.bodyContainer.addChild(this.footRContainer);
        this.bodyContainer.addChild(this.backpackSprite);
        this.bodyContainer.addChild(this.bodySprite);
        this.frontSprite = new PIXI.Sprite();
        this.frontSprite.anchor.set(0.5);
        this.frontSprite.visible = false;
        this.bodyContainer.addChild(this.frontSprite);
        this.bodyContainer.addChild(this.chestSprite);
        this.bodyContainer.addChild(this.flakSprite);
        this.bodyContainer.addChild(this.steelskinSprite);
        this.bodyContainer.addChild(this.hipSprite);
        this.bodyContainer.addChild(this.patchSprite);
        this.bodyContainer.addChild(this.bodyEffectSprite);
        this.bodyContainer.addChild(this.handLContainer);
        this.bodyContainer.addChild(this.handRContainer);
        this.bodyContainer.addChild(this.visorSprite);
        this.bodyContainer.addChild(this.helmetSprite);
        this.bodyContainer.addChild(this.phoenixSprite);
        this.bodyContainer.addChild(this.pyroSprite);
        // Contact slime must cover worn equipment and player accessory effects.
        this.bodyContainer.addChild(this.slimeSprite);
        this.bodyContainer.addChild(this.aimSprite);

        this.container.addChild(this.bodyContainer);

        this.container.addChild(this.captureTheFlagSprite);
        this.container.addChild(this.nameText);
        this.container.addChild(this.developerVitalsGfx);

        this.auraContainer.addChild(this.webGfx);
        this.auraContainer.addChild(this.pulseEffectGfx);
        this.auraContainer.addChild(this.auraCircle);

        this.initSubmergeSprites();

        const boneCount = Object.keys(Bones).length;
        for (let i = 0; i < boneCount; i++) {
            this.bones.push(new Pose());
            this.anim.bones.push({
                weight: 0,
                pose: new Pose(),
            });
        }

        this.throwableStatePrev = this.throwableState;
        this.m_bodyRad = this.m_rad;

        this.m_visualPos = v2.create(0, 0);
        this.m_visualPosOld = v2.create(0, 0);
        this.m_visualDir = v2.create(0, 0);
        this.m_visualDirOld = v2.create(0, 0);
        this.posInterpTicker = 0;
        this.dirInterpolationTicker = 0;
        this.m_snapshots.clear();
    }

    m_init() {
        this.clearTrenchedCopperGleam();
        this.isNew = false;
        this.wasInsideObstacle = false;
        this.insideObstacleType = "";
        this.lastInsideObstacleTime = 0;
        this.lastSwapIdx = -1;
        this.hasteSeq = -1;
        this.stepDistance = 0;
        this.actionSoundInstance = null;

        this.m_action = {
            type: Action.None,
            seq: -1,
            seqOld: -1,
            item: "",
            skin: "",
            targetId: 0,
            time: 0,
            duration: 0,
            throttleCount: 0,
            throttleTicker: 0,
        };

        this.m_netData = {
            m_pos: v2.create(0, 0),
            m_dir: v2.create(1, 0),
            m_vehicleId: 0,
            m_outfit: "",
            m_meleeSkin: "",
            m_backpack: "",
            m_helmet: "",
            m_chest: "",
            m_activeWeapon: "fists",
            m_activeWeaponSkin: "",
            m_layer: 0,
            m_dead: false,
            m_downed: false,
            m_perkSelectionPending: false,
            m_animType: Anim.None,
            m_animSeq: 0,
            m_actionType: Action.None,
            m_actionSeq: 0,
            m_wearingPan: false,
            m_healEffect: false,
            m_burnEffect: false,
            m_nitroLaceEffect: false,
            m_pulseEffect: false,
            m_poisonEffect: false,
            m_isTarget: false,
            m_infectedEffect: false,
            m_playerTransparent: false,
            m_biteEffect: false,
            m_activeStreak: "",
            m_webAnchor: null,
            m_frozen: false,
            m_frozenOri: 0,
            m_hasteType: HasteType.None,
            m_hasteSeq: 0,
            m_actionItem: "",
            m_scale: 1,
            m_role: "",
            m_perks: [],
            m_loadingBlaster: 0.0,
            m_gunLoaded: false,
            m_wearingLasrSwrd: false,
        };

        this.m_localData = {
            m_health: GameConfig.player.health,
            m_zoom: 0,
            m_boost: 0,
            m_scope: "",
            m_curWeapIdx: 0,
            m_inventory: {},
            m_weapons: [],
            m_spectatorCount: 0,
            m_streakReady: false,
            m_streakActive: false,
            m_streakTimeLeft: 0,
            m_streakDamageDealt: 0,
            m_streakNextThreshold: 300,
            m_contactPercentage: 0,
            m_nitroLaceActive: false,
            m_nitroLacePercentage: 0,
            m_hideAndSeekBlindTime: 0,
            m_hideAndSeekHunterReleaseTime: 0,
            m_hideAndSeekHunterReleaseSeeker: false,
            m_infectedRespawnTime: 0,
            m_captureTheFlagRespawnTime: 0,
            m_miniGameWinCountdownTime: 0,
            m_miniGameWinCountdownProps: false,
            m_amongUsKillCooldownTime: 0,
            m_webCooldownTime: 0,
            m_amongUsEmergencyCallCooldownTime: 0,
            m_amongUsEmergencyCallsRemaining: 1,
            m_amongUsEmergencyMeetingSeq: 0,
            m_vehicleId: 0,
            m_vehicleSpeed: 0,
        };

        this.playAnim(Anim.None, -1);
    }

    m_free() {
        this.clearTrenchedCopperGleam();
        this.container.visible = false;
        this.clearAnimImages();
        this.auraContainer.visible = false;
        this.pulseEffectGfx.clear();
        this.pulseEffectGfx.visible = false;
        this.webGfx.clear();
        this.webLineEnd = null;
        this.webLineFade = 0;
        this.clawAnimSeq = -1;
        this.clawTrailStart = null;
        this.clawTrailFade = 0;
        this.pulseEffectTicker = 0;
        this.pulseEffectActive = false;
        if (this.useItemEmitter) {
            this.useItemEmitter.stop();
            this.useItemEmitter = null;
        }
        if (this.hasteEmitter) {
            this.hasteEmitter.stop();
            this.hasteEmitter = null;
        }
        if (this.passiveHealEmitter) {
            this.passiveHealEmitter.stop();
            this.passiveHealEmitter = null;
        }
        if (this.burningEmitter) {
            this.burningEmitter.stop();
            this.burningEmitter = null;
        }
        if (this.poisonEmitter) {
            this.poisonEmitter.stop();
            this.poisonEmitter = null;
        }
        if (this.outfitMoveEmitter) {
            this.outfitMoveEmitter.stop();
            this.outfitMoveEmitter = null;
        }
    }

    m_updateData(
        data: ObjectData<ObjectType.Player>,
        fullUpdate: boolean,
        isNew: boolean,
        _ctx: Ctx,
    ) {
        if (
            fullUpdate &&
            this.m_netData.m_perkSelectionPending &&
            !data.perkSelectionPending
        ) {
            // Snap to the actual spawn instead of interpolating from the menu camera.
            isNew = true;
        }
        if (!v2.eq(data.pos, this.m_visualPosOld)) {
            this.m_visualPosOld = v2.copy(isNew ? data.pos : this.m_pos);
            this.posInterpTicker = 0;
        }
        if (!v2.eq(data.dir, this.m_visualDirOld)) {
            this.m_visualDirOld = v2.copy(isNew ? data.dir : this.m_dir);
            this.dirInterpolationTicker = 0;
        }

        this.m_netData.m_pos = v2.copy(data.pos);
        this.m_netData.m_dir = v2.copy(data.dir);
        this.m_snapshots.push(data.pos, data.dir, isNew);
        this.m_netData.m_vehicleId = data.vehicleId;

        if (fullUpdate) {
            const actionChanged = data.actionSeq !== this.m_action.seq;
            const wasPlayingReloadAnim =
                this.currentAnim() === Anim.ChangePose &&
                (this.anim.data.type === "bazooka_reload" ||
                    isGunAnim(this.anim.data.type));
            this.m_netData.m_outfit = data.outfit;
            this.m_netData.m_meleeSkin = data.meleeSkin;
            this.m_netData.m_backpack = data.backpack;
            this.m_netData.m_helmet = data.helmet;
            this.m_netData.m_chest = data.chest;
            this.m_netData.m_activeWeapon = data.activeWeapon;
            this.m_netData.m_activeWeaponSkin = data.activeWeaponSkin;
            this.m_netData.m_layer = data.layer;
            this.m_netData.m_dead = data.dead;
            this.m_netData.m_downed = data.downed;
            this.m_netData.m_perkSelectionPending = data.perkSelectionPending;
            this.m_netData.m_animType = data.animType;
            this.m_netData.m_animSeq = data.animSeq;
            this.m_netData.m_actionType = data.actionType;
            this.m_netData.m_actionSeq = data.actionSeq;
            this.m_netData.m_wearingPan = data.wearingPan;
            this.m_netData.m_wearingLasrSwrd = data.wearingLasrSwrd;
            this.m_netData.m_healEffect = data.healEffect;
            this.m_netData.m_burnEffect = data.burnEffect;
            this.m_netData.m_nitroLaceEffect = data.nitroLaceEffect;
            this.m_netData.m_pulseEffect = data.pulseEffect;
            this.m_netData.m_poisonEffect = data.poisonEffect;
            this.m_netData.m_isTarget = data.isTarget;
            this.m_netData.m_infectedEffect = data.infectedEffect;
            this.m_netData.m_playerTransparent = data.playerTransparent;
            this.m_netData.m_biteEffect = data.biteEffect;
            this.m_netData.m_activeStreak = data.activeStreak;
            this.m_netData.m_webAnchor = data.webAnchor;
            this.m_netData.m_frozen = data.frozen;
            this.m_netData.m_frozenOri = data.frozenOri;
            this.m_netData.m_hasteType = data.hasteType;
            this.m_netData.m_hasteSeq = data.hasteSeq;
            this.m_netData.m_actionItem = data.actionItem;
            this.m_netData.m_scale = data.scale;
            this.m_netData.m_role = data.role;
            this.m_netData.m_loadingBlaster = data.loadingBlaster;
            this.m_netData.m_gunLoaded = data.gunLoaded;

            if (!!isNew || !perksEqual(this.m_netData.m_perks, data.perks)) {
                this.perksDirty = true;
            }

            this.m_netData.m_perks = data.perks;
            if (actionChanged && wasPlayingReloadAnim) {
                this.playAnim(Anim.None, data.animSeq);
            }
            if (data.animSeq != this.anim.seq) {
                if (this.currentAnim() !== Anim.ChangePose) {
                    this.playAnim(data.animType, data.animSeq);
                }
            }
            this.m_action.type = data.actionType;
            this.m_action.seq = data.actionSeq;
            this.m_action.item = data.actionItem;
            if (actionChanged) {
                const isBazookaReload =
                    data.actionItem === "bazooka" &&
                    (data.actionType === Action.Reload ||
                        data.actionType === Action.ReloadAlt);
                if (isBazookaReload) {
                    this.playAnimation(Anim.ChangePose, data.actionSeq, "bazooka_reload");
                } else if (
                    data.actionType === Action.Reload ||
                    data.actionType === Action.ReloadAlt
                ) {
                    const reloadAnim = gunReloadAnimName(
                        data.actionItem,
                        data.actionType === Action.ReloadAlt,
                    );
                    if (reloadAnim) {
                        this.playAnimation(Anim.ChangePose, this.anim.seq, reloadAnim);
                    }
                }
            }
            this.visualsDirty = true;
        }

        if (isNew) {
            this.isNew = true;
            this.renderLayer = this.m_netData.m_layer;
            this.renderZOrd = 18;
            this.renderZIdx = this.__id;
        }
    }

    m_setLocalData(data: LocalDataWithDirty) {
        const scopeOld = this.m_localData.m_scope;

        if (data.healthDirty) {
            this.m_localData.m_health = data.health;
        }

        if (data.boostDirty) {
            this.m_localData.m_boost = data.boost;
        }

        if (data.zoomDirty) {
            this.m_localData.m_zoom = data.zoom;
            this.zoomFast = false;
        }

        if (data.actionDirty) {
            this.m_action.time = data.action.time;
            this.m_action.duration = data.action.duration;
            this.m_action.targetId = data.action.targetId;
        }

        if (data.inventoryDirty) {
            this.m_localData.m_scope = data.scope;
            this.m_localData.m_inventory = {};
            for (const item in GameConfig.bagSizes) {
                if (GameConfig.bagSizes.hasOwnProperty(item)) {
                    this.m_localData.m_inventory[item] = data.inventory[item];
                }
            }
        }
        if (data.weapsDirty) {
            this.m_localData.m_curWeapIdx = data.curWeapIdx;
            this.m_localData.m_weapons = [];
            for (let i = 0; i < GameConfig.WeaponSlot.Count; i++) {
                const w = {
                    type: data.weapons[i].type,
                    ammo: data.weapons[i].ammo,
                };
                this.m_localData.m_weapons.push(w);
            }
        }
        if (data.spectatorCountDirty) {
            this.m_localData.m_spectatorCount = data.spectatorCount;
        }

        if (data.streakDirty) {
            this.m_localData.m_streakReady = data.streakReady || false;
            this.m_localData.m_streakActive = data.activeStreakActive || false;
            this.m_localData.m_streakTimeLeft = data.activeStreakTimeLeft ?? 0;
            this.m_localData.m_streakDamageDealt = data.streakDamageDealt ?? 0;
            this.m_localData.m_streakNextThreshold = data.streakNextThreshold ?? 300;
        }

        if (data.contactDirty) {
            this.m_localData.m_contactPercentage = data.contactPercentage ?? 0;
        }

        if (data.nitroLaceDirty) {
            this.m_localData.m_nitroLaceActive = (data.nitroLacePercentage ?? 0) > 0;
            this.m_localData.m_nitroLacePercentage = data.nitroLacePercentage ?? 0;
        }

        if (data.hideAndSeekBlindDirty) {
            this.m_localData.m_hideAndSeekBlindTime =
                data.hideAndSeekBlindTime && data.hideAndSeekBlindTime > 0
                    ? data.hideAndSeekBlindTime + 1
                    : 0;
        }
        this.m_localData.m_hideAndSeekHunterReleaseTime =
            data.hideAndSeekHunterReleaseTime ?? 0;
        this.m_localData.m_hideAndSeekHunterReleaseSeeker =
            data.hideAndSeekHunterReleaseSeeker ?? false;
        this.m_localData.m_infectedRespawnTime = data.infectedRespawnTime ?? 0;
        this.m_localData.m_captureTheFlagRespawnTime =
            data.captureTheFlagRespawnTime ?? 0;
        this.m_localData.m_miniGameWinCountdownTime = data.miniGameWinCountdownTime ?? 0;
        this.m_localData.m_miniGameWinCountdownProps =
            data.miniGameWinCountdownProps ?? false;
        this.m_localData.m_amongUsKillCooldownTime = data.amongUsKillCooldownTime ?? 0;
        this.m_localData.m_webCooldownTime = data.webCooldownTime ?? 0;
        this.m_localData.m_amongUsEmergencyCallCooldownTime =
            data.amongUsEmergencyCallCooldownTime ?? 0;
        this.m_localData.m_amongUsEmergencyCallsRemaining =
            data.amongUsEmergencyCallsRemaining ?? 1;
        this.m_localData.m_amongUsEmergencyMeetingSeq =
            data.amongUsEmergencyMeetingSeq ?? 0;
        this.m_localData.m_vehicleId = data.vehicleId ?? 0;
        this.m_localData.m_vehicleSpeed = data.vehicleSpeed ?? 0;

        // Zoom more quickly when changing scopes
        if (this.m_localData.m_scope != scopeOld) {
            this.zoomFast = true;
        }
    }

    m_getZoom() {
        let zoom = this.m_localData.m_zoom;

        if (device.mobile) {
            const stepIdx = desktopZoomRads.indexOf(zoom);
            if (stepIdx !== -1) {
                zoom = mobileZoomRads[stepIdx];
            }
        }

        return zoom;
    }

    m_getHelmetLevel() {
        if (this.m_netData.m_helmet) {
            return (GameObjectDefs[this.m_netData.m_helmet] as HelmetDef).level;
        }
        return 0;
    }

    m_getChestLevel() {
        if (this.m_netData.m_chest) {
            return (GameObjectDefs[this.m_netData.m_chest] as ChestDef).level;
        }
        return 0;
    }

    m_getBagLevel() {
        return (GameObjectDefs[this.m_netData.m_backpack] as BackpackDef).level;
    }

    m_equippedWeaponType() {
        return GameObjectDefs[this.m_netData.m_activeWeapon].type;
    }

    m_hasWeaponInSlot(slot: WeaponSlot) {
        return this.m_localData.m_weapons[slot].type !== "";
    }

    getMeleeCollider() {
        const meleeDef = GameObjectDefs[this.m_netData.m_activeWeapon] as MeleeDef;
        const ang = Math.atan2(this.m_dir.y, this.m_dir.x);
        const off = v2.add(
            meleeDef.attack.offset,
            v2.mul(v2.create(1, 0), this.m_netData.m_scale - 1),
        );
        const pos = v2.add(this.m_pos, v2.rotate(off, ang));
        const rad = meleeDef.attack.rad;
        return collider.createCircle(pos, rad);
    }

    m_hasActivePan() {
        return (
            this.m_netData.m_wearingPan ||
            (this.m_netData.m_activeWeapon == "pan" && this.currentAnim() != Anim.Melee)
        );
    }

    m_getPanSegment() {
        const panSurface = this.m_netData.m_wearingPan ? "unequipped" : "equipped";
        let surface = (GameObjectDefs.pan as MeleeDef).reflectSurface![panSurface];

        const scale = this.m_netData.m_scale;

        if (scale !== 1) {
            if (panSurface === "unequipped") {
                surface = {
                    p0: v2.mul(surface.p0, scale),
                    p1: v2.mul(surface.p1, scale),
                };
            } else {
                const s = (scale - 1) * 0.75;
                const off = v2.create(s, -s);
                surface = {
                    p0: v2.add(surface.p0, off),
                    p1: v2.add(surface.p1, off),
                };
            }
        }

        return surface;
    }

    // Check if player has an active laser sword
    m_hasActiveLasrSwrd() {
        return (
            this.m_netData.m_activeWeapon?.startsWith("lasr_swrd") &&
            this.currentAnim() !== Anim.Melee
        );
    }

    // Change laser sword pose animation
    changeLasrSwrdPose() {
        this.playAnimation(Anim.ChangePose, this.anim.seq);
    }

    // Get laser sword reflect area (similar to pan)
    m_getLasrSwrdReflectArea() {
        const meleeDef = GameObjectDefs[this.m_netData.m_activeWeapon] as MeleeDef;
        const ang = Math.atan2(this.m_dir.y, this.m_dir.x);

        // Offset scales with player size
        if (!meleeDef.reflectArea) {
            return collider.createCircle(this.m_pos, 0);
        }
        const off = v2.add(
            meleeDef.reflectArea.offset,
            v2.mul(v2.create(1, 0), this.m_netData.m_scale - 1),
        );

        const pos = v2.add(this.m_pos, v2.rotate(off, ang));
        const rad = meleeDef.reflectArea.rad;

        return collider.createCircle(pos, rad);
    }

    canInteract(map: Map) {
        return !this.m_netData.m_dead && (!map.perkMode || this.m_netData.m_role);
    }

    m_updatePerks(
        isActivePlayer: boolean,
        isSpectating: boolean,
        ui2Manager: UiManager2,
    ) {
        for (let i = 0; i < this.perks.length; i++) {
            this.perks[i].isNew = false;
        }
        if (this.perksDirty) {
            if (isActivePlayer && !isSpectating) {
                // Create Ui notifications for newly added perks
                for (let i = 0; i < this.m_netData.m_perks.length; i++) {
                    const perk = this.m_netData.m_perks[i];
                    if (
                        this.perks.findIndex((x) => {
                            return x.type == perk.type;
                        }) === -1
                    ) {
                        ui2Manager.addRareLootMessage(perk.type);
                    }
                }

                // Remove active Ui messages for perks we no longer have
                for (let i = 0; i < this.perks.length; i++) {
                    const perk = this.perks[i];
                    if (
                        this.m_netData.m_perks.findIndex((x) => {
                            return x.type == perk.type;
                        }) === -1
                    ) {
                        ui2Manager.removeRareLootMessage(perk.type);
                    }
                }
            }

            // Update the internal perk list and calculate an 'isNew' property;
            // this is used by the Ui to animate the perk icon.
            const perks: typeof this.perks = [];
            for (let i = 0; i < this.m_netData.m_perks.length; i++) {
                const perk = this.m_netData.m_perks[i];
                const isNew =
                    this.perks.findIndex((x) => {
                        return x.type == perk.type;
                    }) === -1;
                perks.push({
                    type: perk.type,
                    droppable: perk.droppable,
                    isNew: isNew && !this.isNew,
                });
            }

            this.perks = perks;

            this.perkTypes = [];
            for (let i = 0; i < this.m_netData.m_perks.length; i++) {
                this.perkTypes.push(this.m_netData.m_perks[i].type);
            }
            this.perksDirty = false;
        }
    }

    m_hasPerk(type: string) {
        return this.perkTypes.includes(type);
    }

    stopCycleSound(audioManager: AudioManager) {
        if (this.cycleSoundInstance) {
            audioManager.stopSound(this.cycleSoundInstance);
            this.cycleSoundInstance = null;
        }
    }

    m_update(
        dt: number,
        playerBarn: PlayerBarn,
        map: Map,
        audioManager: AudioManager,
        particleBarn: ParticleBarn,
        inputBinds: InputBinds,
        touchShootHold: boolean,
        camera: Camera,
        renderer: Renderer,
        ui2Manager: UiManager2,
        activeId: number,
        preventInput: boolean,
        displayingStats: boolean,
        isSpectating: boolean,
    ) {
        const curWeapDef = GameObjectDefs[this.m_netData.m_activeWeapon];
        const isActivePlayer = this.__id == activeId;
        const isBlaster =
            curWeapDef?.type === "gun" && (curWeapDef as GunDef).fireMode === "blaster";
        const isReloading =
            this.m_netData.m_actionType === Action.Reload ||
            this.m_netData.m_actionType === Action.ReloadAlt;
        const fireHeld = inputBinds.isBindDown(Input.Fire) || touchShootHold;
        if (isActivePlayer && isBlaster && !isReloading && fireHeld) {
            this.m_netData.m_loadingBlaster += dt;
            const loadTime = (curWeapDef as GunDef).loadTime ?? 1.5;

            if (this.m_netData.m_loadingBlaster >= loadTime) {
                this.m_netData.m_loadingBlaster = loadTime; // Cap at max

                if (!this.m_netData.m_gunLoaded) {
                    this.m_netData.m_gunLoaded = true;
                    this.stopCycleSound(audioManager);
                }
            }
        } else if (isActivePlayer && isBlaster) {
            if (this.m_netData.m_loadingBlaster > 0 || this.m_netData.m_gunLoaded) {
                this.m_netData.m_loadingBlaster = 0;
                this.m_netData.m_gunLoaded = false;
                this.stopCycleSound(audioManager);
            }
        }

        const activePlayer =
            playerBarn.frameActivePlayer ?? playerBarn.getPlayerById(activeId)!;
        this.m_posOld = v2.copy(this.m_pos);
        this.m_dirOld = v2.copy(this.m_dir);
        this.m_pos = v2.copy(this.m_netData.m_pos);
        this.m_dir = v2.copy(this.m_netData.m_dir);
        this.layer = this.m_netData.m_layer;

        if (this.galaxyFilter) {
            this.galaxyFilter.uniforms.uTime += dt;
            const offset = this.galaxyFilter.uniforms.uWorldOffset as Float32Array;
            offset[0] = this.m_pos.x * 10;
            offset[1] = this.m_pos.y * 10;
        }
        if (this.meleeGalaxyFilter) {
            this.meleeGalaxyFilter.uniforms.uTime += dt;
            const offset = this.meleeGalaxyFilter.uniforms.uWorldOffset as Float32Array;
            offset[0] = this.m_pos.x * 10;
            offset[1] = this.m_pos.y * 10;
        }
        if (this.backpackGalaxyFilter) {
            this.backpackGalaxyFilter.uniforms.uTime += dt;
            const offset = this.backpackGalaxyFilter.uniforms
                .uWorldOffset as Float32Array;
            offset[0] = this.m_pos.x * 10;
            offset[1] = this.m_pos.y * 10;
        }
        if (this.handGalaxyFilter) {
            this.handGalaxyFilter.uniforms.uTime += dt;
            const offset = this.handGalaxyFilter.uniforms.uWorldOffset as Float32Array;
            offset[0] = this.m_pos.x * 10;
            offset[1] = this.m_pos.y * 10;
        }
        this.downed = this.m_netData.m_downed;
        this.m_rad = this.m_netData.m_scale * GameConfig.player.radius;
        if (removeAlguienClient) {
            if (camera.m_interpEnabled) {
                this.posInterpTicker += dt;
                const posT = math.clamp(
                    this.posInterpTicker / camera.m_interpInterval,
                    0,
                    1,
                );
                this.m_visualPos = v2.lerp(posT, this.m_visualPosOld, this.m_pos);
                this.dirInterpolationTicker += dt;
                const dirT = math.clamp(
                    this.dirInterpolationTicker / camera.m_interpInterval,
                    0,
                    1,
                );
                this.m_visualDir = v2.lerp(dirT, this.m_visualDirOld, this.m_dir);
            } else {
                this.m_visualPos = v2.copy(this.m_pos);
                this.m_visualDir = v2.copy(this.m_dir);
            }
        } else {
            if (gameMod.isLocalRotation && gameMod.isInterpolation) {
                if (
                    Math.abs(this.m_pos.x - this.m_posOld.x) <= 50 &&
                    Math.abs(this.m_pos.y - this.m_posOld.y) <= 50
                ) {
                    this.m_pos.x += (this.m_posOld.x - this.m_pos.x) * 0.5;
                    this.m_pos.y += (this.m_posOld.y - this.m_pos.y) * 0.5;
                }
            }
            this.m_visualPos = v2.copy(this.m_pos);
            this.m_visualDir = v2.copy(this.m_dir);
        }
        this.m_dir = v2.copy(this.m_netData.m_dir);
        this.layer = this.m_netData.m_layer;
        this.downed = this.m_netData.m_downed;
        this.m_rad = this.m_netData.m_scale * GameConfig.player.radius;
        this.isSpectating = isSpectating;
        this.activeId = activeId;
        // interpolation
        if (camera.m_interpEnabled) {
            this.posInterpTicker += dt;
            const bufferedPos = v2.create(0, 0);
            const bufferedDir = v2.create(1, 0);
            const buffered = this.m_snapshots.sample(bufferedPos, bufferedDir);
            if (buffered) {
                this.m_visualPos = bufferedPos;
            } else {
                const posT = math.clamp(
                    this.posInterpTicker / camera.m_interpInterval,
                    0,
                    1,
                );
                this.m_visualPos = v2.lerp(posT, this.m_visualPosOld, this.m_pos);
            }
            if (
                !camera.m_localRotationEnabled ||
                !isActivePlayer ||
                isSpectating ||
                displayingStats
            ) {
                this.dirInterpolationTicker += dt;
                if (buffered) {
                    this.m_visualDir = bufferedDir;
                } else {
                    const dirT = math.clamp(
                        this.dirInterpolationTicker / camera.m_interpInterval,
                        0,
                        1,
                    );
                    this.m_visualDir = v2.lerp(dirT, this.m_visualDirOld, this.m_dir);
                }
            }
        } else {
            this.m_visualPos = v2.copy(this.m_pos);
            this.m_visualDir = v2.copy(this.m_dir);
        }

        // Ease radius transitions
        if (!math.eqAbs(this.m_rad, this.m_bodyRad)) {
            const bodyRadDist = this.m_rad - this.m_bodyRad;
            let bodyRadStep =
                Math.abs(bodyRadDist) > 0.0001 ? bodyRadDist * dt * 6 : bodyRadDist;
            if (this.isNew) {
                bodyRadStep = bodyRadDist;
            }
            this.m_bodyRad += bodyRadStep;
            this.visualsDirty = true;
        }

        // Calculate an aabb that fits the camera view
        if (isActivePlayer) {
            const viewEdge = camera.m_screenToPoint(v2.create(camera.m_screenWidth, 0));
            const viewExtent = v2.sub(viewEdge, camera.m_pos);
            this.viewAabb.min = v2.sub(camera.m_pos, viewExtent);
            this.viewAabb.max = v2.add(camera.m_pos, viewExtent);
        }

        // Should happen early in the frame so the rest of the update will have
        // accurate hasPerk() calls
        this.m_updatePerks(isActivePlayer, isSpectating, ui2Manager);

        const weapTypeDirty = this.weapTypeOld != this.m_netData.m_activeWeapon;
        this.weapTypeOld = this.m_netData.m_activeWeapon;

        this.lastThrowablePickupSfxTicker -= dt;
        this.noCeilingRevealTicker -= dt;

        // Update nameTex
        const activeGroupId = playerBarn.getPlayerInfo(activeId).groupId;
        const playerInfo = playerBarn.getPlayerInfo(this.__id);
        const inSameGroup = playerInfo.groupId == activeGroupId;
        const isKnownImpostor = playerInfo.amongUsRole === "impostor";
        this.nameText.text = playerBarn.getPlayerName(this.__id, activeId, false);
        this.nameText.style.fill = playerBarn.showSpectatorVitals
            ? playerBarn.getTeamColor(playerInfo.teamId)
            : isKnownImpostor
              ? AmongUsRoleDefs.impostor.color
              : 0x00ffff;
        this.nameText.tint = 0xffffff;
        const showDeveloperVitals = playerBarn.showDeveloperVitals;
        this.nameText.visible =
            showDeveloperVitals || (!isActivePlayer && inSameGroup) || isKnownImpostor;
        const vitals = playerBarn.developerPlayerVitals[this.__id];
        this.developerVitalsGfx.visible = showDeveloperVitals && Boolean(vitals);
        if (this.developerVitalsGfx.visible) {
            drawDeveloperVitals(this.developerVitalsGfx, vitals.health, vitals.boost);
        }

        // Locate nearby obstacles that may play interaction effects
        let insideObstacle: Obstacle | null = null;
        let doorErrorObstacle = null;
        const obstacles = map.m_obstaclePool.m_getPool();
        const nearRange = 16;
        for (let i = 0; i < obstacles.length; i++) {
            const obstacle = obstacles[i];
            if (
                obstacle.active &&
                !obstacle.dead &&
                (obstacle.isBush || obstacle.isDoor) &&
                obstacle.layer == this.m_netData.m_layer &&
                Math.abs(obstacle.pos.x - this.m_pos.x) < nearRange &&
                Math.abs(obstacle.pos.y - this.m_pos.y) < nearRange
            ) {
                if (obstacle.isBush) {
                    const rad = this.m_rad * 0.25;
                    if (collider.intersectCircle(obstacle.collider, this.m_pos, rad)) {
                        insideObstacle = obstacle;
                    }
                } else if (obstacle.isDoor) {
                    const rad = this.m_rad + 0.25;
                    const toDoor = v2.sub(obstacle.pos, this.m_pos);
                    const doorDir = v2.rotate(v2.create(1, 0), obstacle.rot);
                    const res = collider.intersectCircle(
                        obstacle.collider,
                        this.m_pos,
                        rad,
                    );
                    if (
                        res &&
                        (obstacle.door.locked ||
                            (obstacle.door.openOneWay && v2.dot(toDoor, doorDir) < 0))
                    ) {
                        doorErrorObstacle = obstacle;
                    }
                }
            }
        }

        // Enter/exit bush effects
        const isInside = insideObstacle != null;
        if (isInside) {
            this.insideObstacleType = insideObstacle?.type!;
        }
        this.lastInsideObstacleTime -= dt;
        if (
            this.wasInsideObstacle != isInside &&
            this.lastInsideObstacleTime < 0 &&
            !this.isNew
        ) {
            const obstacleDef = MapObjectDefs[this.insideObstacleType] as ObstacleDef;
            this.lastInsideObstacleTime = 0.2;
            audioManager.playSound(obstacleDef?.sound.enter!, {
                channel: "sfx",
                soundPos: this.m_pos,
                fallOff: 1,
                layer: this.layer,
                filter: "muffled",
            });

            const moveDir = v2.normalizeSafe(
                v2.sub(this.m_posOld, this.m_pos),
                v2.create(1, 0),
            );
            const partDir = isInside ? 1 : -1;
            const numParticles = Math.floor(util.random(3, 5));
            for (let i = 0; i < numParticles; i++) {
                const vel = v2.mul(
                    v2.rotate(
                        v2.mul(moveDir, partDir),
                        ((Math.random() - 0.5) * Math.PI) / 1.5,
                    ),
                    util.random(6, 8),
                );
                particleBarn.addParticle(
                    obstacleDef.hitParticle,
                    this.layer,
                    this.m_pos,
                    vel,
                );
            }
        }
        this.wasInsideObstacle = isInside;

        // Play a sound effect when touching a one-way door from the wrong side
        const wasNearDoorError = this.isNearDoorError;
        this.isNearDoorError = doorErrorObstacle != null;
        this.doorErrorTicker -= dt;
        if (this.isNearDoorError && !wasNearDoorError && this.doorErrorTicker <= 0) {
            this.doorErrorTicker = 0.5;

            const doorDef = MapObjectDefs[doorErrorObstacle?.type!] as ObstacleDef;
            const doorSfx = doorDef.door?.sound.error!;
            audioManager.playSound(doorSfx, {
                channel: "sfx",
                soundPos: this.m_pos,
                fallOff: 1,
                layer: this.layer,
                filter: "muffled",
            });
        }
        this.surface = map.getGroundSurface(this.m_pos, this.layer);
        // SOUND

        const inWater = this.surface.type == "water";
        this.updateSubmersion(dt, map);
        this.updateFrozenState(dt);

        // Play a footstep if we've moved enough
        if (!this.m_netData.m_dead) {
            const movement = v2.sub(this.m_pos, this.m_posOld);
            const movementDistance = v2.length(movement);
            this.stepDistance += movementDistance;
            if ((this.stepDistance > 5 && inWater) || (inWater && !this.wasInWater)) {
                this.stepDistance = 0;
                particleBarn.addRippleParticle(
                    this.m_pos,
                    this.layer,
                    this.surface?.data.rippleColor!,
                );
                audioManager.playGroup("footstep_water", {
                    soundPos: this.m_pos,
                    fallOff: 3,
                    layer: this.layer,
                    filter: "muffled",
                });
            } else if (this.stepDistance > 4 && !inWater) {
                this.stepDistance = 0;
                const isSnowMode = map.mapName === "snow" || map.mapName === "br_snow";
                if (
                    isSnowMode &&
                    this.surface.type === "grass" &&
                    !this.m_netData.m_downed &&
                    this.m_netData.m_vehicleId === 0 &&
                    !this.isNew &&
                    movementDistance > 0
                ) {
                    const movementDir = v2.normalizeSafe(movement, this.m_dir);
                    const footprintRotation = -Math.atan2(movementDir.y, movementDir.x);
                    const footprintOffsets = [
                        { back: 2.2, side: -0.32 },
                        { back: 0.45, side: 0.32 },
                    ];
                    for (const offset of footprintOffsets) {
                        const footprintPos = v2.add(
                            v2.sub(this.m_pos, v2.mul(movementDir, offset.back)),
                            v2.mul(v2.perp(movementDir), offset.side),
                        );
                        particleBarn.addParticle(
                            "snowFootprint",
                            this.layer,
                            footprintPos,
                            v2.create(0, 0),
                            this.m_netData.m_scale,
                            footprintRotation,
                        );
                    }
                }
                audioManager.playGroup(`footstep_${this.surface.type}`, {
                    soundPos: this.m_pos,
                    fallOff: 3,
                    layer: this.layer,
                    filter: "muffled",
                });
            }
            this.wasInWater = inWater;
        }

        // Take bleeding damage
        this.bleedTicker -= dt;
        if (
            !this.m_netData.m_dead &&
            ((this.m_netData.m_downed && this.m_action.type == Action.None) ||
                this.m_hasPerk("trick_drain")) &&
            this.bleedTicker < 0
        ) {
            this.bleedTicker = this.m_hasPerk("trick_drain")
                ? GameConfig.player.bleedTickRate * 3
                : GameConfig.player.bleedTickRate;
            const vel = v2.rotate(
                v2.mul(this.m_dir, -1),
                ((Math.random() - 0.5) * Math.PI) / 3,
            );
            vel.y *= -1;
            particleBarn.addParticle(
                "bloodSplat",
                this.renderLayer,
                v2.create(0, 0),
                v2.mul(vel, camera.m_ppu),
                1,
                Math.random() * Math.PI * 2,
                this.container,
                this.renderZOrd + 1,
            );
            if (!displayingStats) {
                audioManager.playSound("player_bullet_hit_02", {
                    channel: "hits",
                    soundPos: this.m_pos,
                    fallOff: 3,
                    layer: this.layer,
                    filter: "muffled",
                });
            }
        }

        this.biteTicker -= dt;
        const playerBitten = !this.m_netData.m_dead && this.m_netData.m_biteEffect;
        if (playerBitten && this.biteTicker < 0) {
            const vel = v2.rotate(
                v2.mul(this.m_dir, -1),
                ((Math.random() - 0.5) * Math.PI) / 3,
            );
            vel.y *= -1;
            particleBarn.addParticle(
                "bite",
                this.renderLayer,
                v2.create(0, 0),
                v2.mul(vel, camera.m_ppu),
                1,
                Math.random() * Math.PI * 2,
                this.container,
                this.renderZOrd + 1,
            );
        }

        this.biteTickerSound -= dt;
        if (playerBitten && this.biteTickerSound < 0) {
            this.biteTickerSound = GameConfig.player.bleedTickRate * 0.5;
            audioManager.playSound("skitter_bite_01", {
                channel: "hits",
                soundPos: this.m_pos,
                fallOff: 3,
                layer: this.layer,
                filter: "muffled",
            });
        }

        this.bodyContainer.alpha =
            this.m_netData.m_infectedEffect && this.m_netData.m_playerTransparent
                ? 0.85
                : 1;

        // Only play swaps for local players.
        this.gunSwitchCooldown -= dt;
        this.fireDelay -= dt;
        if (
            isActivePlayer &&
            (weapTypeDirty || this.lastSwapIdx != this.m_localData.m_curWeapIdx)
        ) {
            const lastWeapIdx = this.lastSwapIdx;
            this.lastSwapIdx = this.m_localData.m_curWeapIdx;
            if (audioManager.isSoundPlaying(this.cycleSoundInstance!)) {
                audioManager.stopSound(this.cycleSoundInstance!);
                this.soundLoadingInstance = null;
            }
            const itemDef = GameObjectDefs[this.m_netData.m_activeWeapon] as
                | GunDef
                | MeleeDef
                | ThrowableDef;
            if (itemDef.type == "melee" || itemDef.type == "throwable") {
                // @HACK: Equipping a throwable currently plays
                // the same SFX as picking up a throwable, leading
                // to an echo effect
                if (
                    itemDef.type != "throwable" ||
                    this.lastThrowablePickupSfxTicker <= 0
                ) {
                    // Fixes issue with melee equip sounds being offset in the loadoutMenu
                    const soundPos = this.isLoadoutAvatar ? camera.m_pos : this.m_pos;
                    audioManager.playSound(itemDef.sound.deploy, {
                        channel: "sfx",
                        soundPos,
                        fallOff: 3,
                    });
                }
            } else if (itemDef.type == "gun") {
                let switchSound = "gun_switch_01";
                let deployFull = false;
                // Check if we're using 2 guns in the same group
                if (
                    (lastWeapIdx == 0 || lastWeapIdx == 1) &&
                    (this.lastSwapIdx == 0 || this.lastSwapIdx == 1) &&
                    this.fireDelay > 0
                ) {
                    const lastWeapDef = GameObjectDefs[
                        this.m_localData.m_weapons[lastWeapIdx].type
                    ] as GunDef;
                    if (
                        itemDef &&
                        lastWeapDef &&
                        itemDef.deployGroup !== undefined &&
                        lastWeapDef.deployGroup !== undefined &&
                        itemDef.deployGroup == lastWeapDef.deployGroup
                    ) {
                        deployFull = true;
                    }
                }
                if (this.gunSwitchCooldown > 0 || deployFull) {
                    switchSound = itemDef.sound.deploy;
                } else {
                    this.gunSwitchCooldown = GameConfig.player.freeSwitchCooldown;
                }
                audioManager.stopSound(this.cycleSoundInstance!);
                this.cycleSoundInstance = audioManager.playSound(switchSound, {
                    channel: "activePlayer",
                });
                this.fireDelay = 0;
            }
        }
        if (!audioManager.isSoundPlaying(this.cycleSoundInstance!)) {
            this.cycleSoundInstance = null;
        }

        // Action effect
        if (this.m_action.seq != this.m_action.seqOld && !this.isNew) {
            // Throttle effects for other players if they repeatedly cancel and
            // start new actions
            let playEffect = true;
            if (!isActivePlayer && this.m_action.type != Action.None) {
                this.m_action.throttleTicker = 0.5;
                if (this.m_action.throttleCount < 5) {
                    this.m_action.throttleCount++;
                } else {
                    playEffect = false;
                }
            }
            if (playEffect) {
                this.playActionStartEffect(isActivePlayer, particleBarn, audioManager);
            }
        }
        this.m_action.seqOld = this.m_action.seq;
        this.updateActionEffect(isActivePlayer, playerInfo, particleBarn, audioManager);
        this.m_action.throttleTicker -= dt;
        if (this.m_action.throttleTicker < 0 && this.m_action.throttleCount > 0) {
            this.m_action.throttleCount--;
            this.m_action.throttleTicker = 0.25;
        }

        // Haste effect
        if (this.m_netData.m_hasteType && this.m_netData.m_hasteSeq != this.hasteSeq) {
            const hasteEffects = {
                [HasteType.None]: {
                    particle: "",
                    sound: "",
                },
                [HasteType.Windwalk]: {
                    particle: "windwalk",
                    sound: "ability_stim_01",
                },
                [HasteType.Takedown]: {
                    particle: "takedown",
                    sound: "ability_stim_01",
                },
                [HasteType.Inspire]: {
                    particle: "inspire",
                    sound: "ability_stim_01",
                },
                [HasteType.HeartPull]: {
                    particle: "heart_pull",
                    sound: "ability_stim_01",
                },
                [HasteType.Dash]: {
                    particle: "dash_wind",
                    sound: "dash_whoosh",
                },
            };
            const fx = hasteEffects[this.m_netData.m_hasteType];

            if (!this.isNew) {
                audioManager.playSound(fx.sound, {
                    channel: "sfx",
                    soundPos: this.m_pos,
                    fallOff: 1,
                    layer: this.layer,
                    filter: "muffled",
                });
            }

            this.hasteEmitter?.stop();
            this.hasteEmitter = particleBarn.addEmitter(fx.particle, {
                pos: this.m_pos,
                layer: this.layer,
                duration: this.m_netData.m_hasteType === HasteType.Dash ? 0.3 : undefined,
                scale: this.m_netData.m_hasteType === HasteType.Dash ? 1.75 : 1,
            });
            this.hasteSeq = this.m_netData.m_hasteSeq;
        } else if (!this.m_netData.m_hasteType && this.hasteEmitter) {
            this.hasteEmitter.stop();
            this.hasteEmitter = null;
        }
        if (this.hasteEmitter) {
            this.hasteEmitter.pos = v2.add(this.m_pos, v2.create(0, 0.1));
            this.hasteEmitter.layer = this.renderLayer;
            this.hasteEmitter.zOrd = this.renderZOrd + 1;
        }

        // Passive heal effect
        if (this.m_netData.m_healEffect && !this.passiveHealEmitter) {
            this.passiveHealEmitter = particleBarn.addEmitter("heal_basic", {
                pos: this.m_pos,
                layer: this.layer,
            });
        } else if (!this.m_netData.m_healEffect && this.passiveHealEmitter) {
            this.passiveHealEmitter.stop();
            this.passiveHealEmitter = null;
        }
        if (this.passiveHealEmitter) {
            this.passiveHealEmitter.pos = v2.add(this.m_pos, v2.create(0, 0.1));
            this.passiveHealEmitter.layer = this.renderLayer;
            this.passiveHealEmitter.zOrd = this.renderZOrd + 1;
        }

        // Burning effect
        if (this.m_netData.m_burnEffect && !this.burningEmitter) {
            this.burningEmitter = particleBarn.addEmitter("burning", {
                pos: this.m_pos,
                layer: this.layer,
            });
        } else if (!this.m_netData.m_burnEffect && this.burningEmitter) {
            this.burningEmitter.stop();
            this.burningEmitter = null;
        }
        if (this.burningEmitter) {
            this.burningEmitter.pos = v2.add(this.m_pos, v2.create(0, 0.1));
            this.burningEmitter.layer = this.renderLayer;
            this.burningEmitter.zOrd = this.renderZOrd + 1;
        }

        // Poison effect
        if (this.m_netData.m_poisonEffect && !this.poisonEmitter) {
            this.poisonEmitter = particleBarn.addEmitter("poison_gas", {
                pos: this.m_pos,
                layer: this.layer,
            });
        } else if (!this.m_netData.m_poisonEffect && this.poisonEmitter) {
            this.poisonEmitter.stop();
            this.poisonEmitter = null;
        }
        if (this.poisonEmitter) {
            this.poisonEmitter.pos = this.m_pos;
            this.poisonEmitter.layer = this.renderLayer;
            this.poisonEmitter.zOrd = this.renderZOrd + 1;
        }

        const outfitDef = GameObjectDefs[this.m_netData.m_outfit] as OutfitDef;
        const moveEmitterType = outfitDef.moveEmitter;
        const moveDelta = v2.sub(this.m_posOld, this.m_pos);
        const moveDist = v2.length(moveDelta);
        const isMoving = moveDist > 0.015;
        if (
            moveEmitterType &&
            !this.m_netData.m_dead &&
            !graphicsSettings.performanceMode
        ) {
            if (
                !this.outfitMoveEmitter ||
                this.outfitMoveEmitter.type !== moveEmitterType
            ) {
                this.outfitMoveEmitter?.stop();
                this.outfitMoveEmitter = particleBarn.addEmitter(moveEmitterType, {
                    pos: this.m_pos,
                    layer: this.layer,
                });
            }
        } else if (this.outfitMoveEmitter) {
            this.outfitMoveEmitter.stop();
            this.outfitMoveEmitter = null;
        }
        if (this.outfitMoveEmitter) {
            const idleDir = v2.mul(this.m_dir, -1);
            const moveDir = isMoving ? v2.normalizeSafe(moveDelta, idleDir) : idleDir;
            const moveSpeed = moveDist / math.max(dt, 0.0001);
            const moveFactor = math.clamp(moveSpeed / 3, 0, 1);
            this.outfitMoveEmitter.pos = v2.add(this.m_pos, v2.create(0, 0.1));
            this.outfitMoveEmitter.dir = moveDir;
            this.outfitMoveEmitter.layer = this.renderLayer;
            this.outfitMoveEmitter.zOrd = this.renderZOrd + 1;
            this.outfitMoveEmitter.rateMult = math.lerp(moveFactor, 0.75, 1.15);
        }

        if (isActivePlayer && !isSpectating) {
            const curWeapIdx = this.m_localData.m_curWeapIdx;
            const curWeap = this.m_localData.m_weapons[curWeapIdx];
            const itemDef = GameObjectDefs[curWeap.type] as GunDef;

            // Play dry fire sound when empty
            if (
                !this.playedDryFire &&
                this.m_equippedWeaponType() == "gun" &&
                (inputBinds.isBindPressed(Input.Fire) ||
                    (inputBinds.isBindDown(Input.Fire) && itemDef.fireMode == "auto")) &&
                this.m_action.type == Action.None &&
                !preventInput &&
                !itemDef.ammoInfinite
            ) {
                const ammoLeft = this.m_localData.m_inventory[itemDef.ammo] || 0;
                const currentClip = curWeap.ammo;
                if (ammoLeft == 0 && currentClip == 0) {
                    audioManager.playSound(itemDef.sound.empty);
                    this.playedDryFire = true;
                }
            }
            if (!inputBinds.isBindDown(Input.Fire)) {
                this.playedDryFire = false;
            }
        }

        // Decay gun recoil
        this.gunRecoilL = math.max(0, this.gunRecoilL - this.gunRecoilL * dt * 5 - dt);
        this.gunRecoilR = math.max(0, this.gunRecoilR - this.gunRecoilR * dt * 5 - dt);

        const xe: AnimCtx = {
            playerBarn,
            map,
            audioManager,
            particleBarn,
        };
        this.updateAnim(dt, xe);
        if (
            this.currentAnim() === Anim.ChangePose &&
            isGunAnim(this.anim.data.type) &&
            this.anim.data.type.split(":")[1] !== this.m_netData.m_activeWeapon
        ) {
            this.playAnim(Anim.None, this.anim.seq);
        }
        if (this.currentAnim() == Anim.None) {
            this.throwableState = "equip";
        }
        if (
            (this.currentAnim() == Anim.Cook || this.currentAnim() == Anim.Throw) &&
            curWeapDef.type != "throwable"
        ) {
            this.playAnim(Anim.None, this.anim.seq);
        }

        // Compute blended bone positions
        const idlePose = this.selectIdlePose();
        const idlePoseData = IdlePoses[idlePose];
        for (let boneIdx = 0; boneIdx < this.bones.length; boneIdx++) {
            const idleBonePose =
                idlePoseData[boneIdx as keyof typeof idlePoseData] || Pose.identity;
            const animBone = this.anim.bones[boneIdx];
            if (animBone.weight > 0) {
                this.bones[boneIdx].copy(
                    Pose.lerp(animBone.weight, idleBonePose, animBone.pose),
                );
            } else {
                this.bones[boneIdx].copy(idleBonePose);
            }
        }

        // Update sprite components
        if (this.throwableStatePrev != this.throwableState) {
            this.visualsDirty = true;
        }
        this.throwableStatePrev = this.throwableState;

        if (this.visualsDirty) {
            this.updateVisuals(playerBarn, map);
        }
        this.visualsDirty = false;
        this.updateMeleeDeployFrames();

        this.updateAura(dt, isActivePlayer, activePlayer, camera.m_ppu);

        this.updateRotation(
            inputBinds.input,
            camera,
            isActivePlayer,
            isSpectating,
            displayingStats,
        );

        // @NOTE: There's an off-by-one frame issue for effects spawned earlier
        // in this frame that reference renderLayer / zOrd / zIdx. This issue is
        // prevalent for other effects that reference the player outside of
        // update, like shot shell particle creation.
        this.updateRenderLayer(isActivePlayer, activePlayer, map);
        this.updateTrenchedCopperGleam(dt, particleBarn);

        renderer.addPIXIObj(
            this.auraContainer,
            this.renderLayer,
            this.renderZOrd - 1,
            this.renderZIdx,
        );

        // Special visibility rules for the aura since it doesn't clip well with
        // the bunker mask system
        const auraLayerMatch =
            activePlayer.layer & 2 ||
            (activePlayer.layer & 1) == 1 ||
            (this.layer & 1) == 0;

        this.auraContainer.visible = Boolean(
            !this.m_netData.m_dead &&
                !this.m_netData.m_perkSelectionPending &&
                auraLayerMatch,
        );

        renderer.addPIXIObj(
            this.container,
            this.renderLayer,
            this.renderZOrd,
            this.renderZIdx,
        );

        this.isNew = false;
        if (
            curWeapDef &&
            this.m_netData.m_loadingBlaster > 0.0 &&
            (curWeapDef as GunDef).fireMode === "blaster" &&
            !this.m_netData.m_gunLoaded &&
            !audioManager.isSoundPlaying(this.cycleSoundInstance!)
        ) {
            if (curWeapDef.type === "gun") {
                this.cycleSoundInstance = audioManager.playSound(
                    curWeapDef.sound.reload,
                    {
                        channel: isActivePlayer ? "activePlayer" : "otherPlayers",
                        soundPos: this.m_pos,
                        layer: this.layer,
                        volumeScale: 0.75,
                    },
                );
            }
        }
        if (
            curWeapDef &&
            (curWeapDef as GunDef).fireMode === "blaster" &&
            (this.m_netData.m_loadingBlaster <= 0 || this.m_netData.m_gunLoaded)
        ) {
            this.stopCycleSound(audioManager);
        }
        if (curWeapDef && (curWeapDef as GunDef).fireMode === "blaster") {
            const gunDef = curWeapDef as GunDef;

            if (this.gunRSprites?.gunBall && gunDef.worldImg?.loadingBullet) {
                const maxScale =
                    this.gunRSprites.maxScaleShoot ??
                    gunDef.worldImg.loadingBullet?.maxScale ??
                    0.5;
                const bodyScale = this.m_bodyRad / GameConfig.player.radius;
                const loadTime = gunDef.loadTime ?? 1.5;
                const charge = this.m_netData.m_gunLoaded
                    ? loadTime
                    : this.m_netData.m_loadingBlaster;

                const minScale = 0.1;
                const scale = ((charge / loadTime) * maxScale) / bodyScale;

                this.gunRSprites.gunBall.scale.set(
                    Math.max(minScale, scale),
                    Math.max(minScale, scale),
                );
                this.gunRSprites.gunBall.visible = charge > 0;

                const fastFlicker = Math.random() < 0.5 ? 1.0 : 0.2;
                this.gunRSprites.gunBall.alpha = fastFlicker;
            }

            if (this.gunRSprites?.gunMag && gunDef.worldImg?.magImg) {
                const heightAdj = gunDef.worldImg.magImg?.max_height_adj ?? 15;
                const posY = gunDef.worldImg.magImg?.pos.y ?? 0;
                let charge = this.m_netData.m_loadingBlaster;
                const loadTime = gunDef.loadTime ?? 1.5;
                if (charge > loadTime) charge = loadTime;
                const magHeight = (charge / loadTime) * heightAdj;
                this.gunRSprites.gunMag.height = magHeight;
                this.gunRSprites.gunMag.y = magHeight / 2 + posY;
            }
        }
    }

    render(camera: Camera, debug: DebugRenderOpts, visionAlpha = 1) {
        const screenPos = camera.m_pointToScreen(this.m_visualPos);
        const screenScale = camera.m_pixels(1);
        this.container.position.set(screenPos.x, screenPos.y);
        this.container.scale.set(screenScale, screenScale);
        const inVehicle = this.m_netData.m_vehicleId !== 0;
        this.container.visible =
            !this.m_netData.m_dead && !this.m_netData.m_perkSelectionPending;
        this.bodyContainer.visible = !this.propDisguiseActive && !inVehicle;
        if (inVehicle) {
            this.auraContainer.visible = false;
        }
        this.container.alpha = (this.localInvisiblePreview ? 0.45 : 1) * visionAlpha;
        this.auraContainer.position.set(screenPos.x, screenPos.y);
        this.auraContainer.scale.set(screenScale, screenScale);
        this.auraContainer.alpha = visionAlpha;
        this.deathEffectContainer.alpha = visionAlpha;

        if (IS_DEV && debug.players) {
            debugLines.addCircle(this.m_pos, this.m_rad, 0xff0000, 0);

            const weapDef = GameObjectDefs[this.m_netData.m_activeWeapon];
            const renderGun = (offHand: boolean) => {
                if (weapDef.type !== "gun") return;

                const gunOff = weapDef.isDual
                    ? weapDef.dualOffset! * (offHand ? 1.0 : -1.0)
                    : weapDef.barrelOffset;
                const gunPos = v2.add(this.m_pos, v2.mul(v2.perp(this.m_dir), gunOff));

                debugLines.addRay(gunPos, this.m_dir, weapDef.barrelLength, 0xff0000, 0);
            };
            if (weapDef.type === "gun") {
                renderGun(false);
                if (weapDef.isDual) {
                    renderGun(true);
                }
            } else if (weapDef.type === "melee") {
                const coll = this.getMeleeCollider();
                debugLines.addCollider(coll, 0xff0000, 0.1);
            }
            if (this.m_netData.m_wearingPan || this.m_netData.m_activeWeapon == "pan") {
                const pan = this.m_getPanSegment();
                const { p1, p0 } = math.transformSegment(
                    pan.p0,
                    pan.p1,
                    this.m_pos,
                    this.m_dir,
                );
                debugLines.addLine(p0, p1, 0xff00ff);
            }
        }
    }

    updateRenderLayer(isActivePlayer: boolean, activePlayer: Player, map: Map) {
        // Give the player a larger stairs collision radius.
        // This is a hack to reduce popping when emerging from below,
        // and to fix sorting issues with decals and loot when near
        // the bottom and top of stairs
        const visualCol = collider.createCircle(
            this.m_pos,
            GameConfig.player.maxVisualRadius,
        );
        let onMask = false;
        let onStairs = !!(this.layer & 2);
        let occluded = false;
        const structures = map.m_structurePool.m_getPool();
        for (let i = 0; i < structures.length; i++) {
            const structure = structures[i];
            if (structure.active) {
                for (let j = 0; j < structure.stairs.length; j++) {
                    const stairs = structure.stairs[j]!;
                    const col = collider.intersect(stairs.collision, visualCol);
                    if (col) {
                        onStairs = true;

                        const stairTop = v2.add(
                            stairs.center,
                            v2.mul(stairs.downDir, -2.5),
                        );
                        let dir = v2.sub(stairTop, this.m_pos);
                        const dist = v2.length(dir);
                        dir = dist > 0.0001 ? v2.div(dir, dist) : v2.create(1, 0);
                        occluded =
                            collisionHelpers.intersectSegmentDist(
                                map.m_obstaclePool.m_getPool(),
                                this.m_pos,
                                dir,
                                dist,
                                0.5,
                                this.layer,
                                false,
                            ) < dist;
                    }

                    // Disable ceiling reveals if we're near certain types
                    // of stairs. This lets the player enter cellars from an
                    // exterior entrance without peeking inside the building
                    // when passing through the exterior walls via the stairs.
                    if (
                        isActivePlayer &&
                        stairs.noCeilingReveal &&
                        col &&
                        this.layer != 0
                    ) {
                        this.noCeilingRevealTicker = 0.25;
                    }
                }
                for (let j = 0; j < structure.mask.length; j++) {
                    if (collider.intersect(structure.mask[j], visualCol)) {
                        onMask = true;
                        break;
                    }
                }
            }
        }
        let renderLayer = this.layer;
        let renderZOrd = 18;
        if (
            onStairs &&
            ((renderLayer & 1 && (activePlayer.layer & 1 || !occluded)) ||
                (activePlayer.layer & 2 && !onMask))
        ) {
            renderLayer |= 2;
        }
        if (
            !!onStairs &&
            (renderLayer & 1) == (activePlayer.layer & 1) &&
            (!onMask || activePlayer.layer == 0)
        ) {
            renderLayer |= 2;
            renderZOrd += 100;
        }
        if (onStairs && this.layer === 2 && activePlayer.layer & 1) {
            renderLayer = 3;
            renderZOrd += 100;
        }
        const renderZIdx =
            this.__id +
            (this.m_netData.m_downed ? 0 : 262144) +
            (isActivePlayer ? 65536 : 0) +
            (this.m_rad > 1 ? 131072 : 0);

        this.renderLayer = renderLayer;
        this.renderZOrd = renderZOrd;
        this.renderZIdx = renderZIdx;
    }

    updateVisuals(playerBarn: PlayerBarn, map: Map) {
        const outfitDef = GameObjectDefs[this.m_netData.m_outfit] as OutfitDef;
        const outfitImg = outfitDef.skinImg;
        const bodyScale = this.m_bodyRad / GameConfig.player.radius;

        const galaxySprites = [this.bodySprite, this.footLSprite, this.footRSprite];
        if (outfitDef.galaxyEffect && !graphicsSettings.performanceMode) {
            this.galaxyFilter ??= createGalaxyFilter();
            // Match the roughly 11px strokes in the original 78px hand and
            // 149px backpack SVGs (half of a centered stroke lies inside).
            this.handGalaxyFilter ??= createGalaxyFilter(v2.create(0, 0), 0.11);
            this.backpackGalaxyFilter ??= createGalaxyFilter(v2.create(0, 0), 0.045);
            for (const sprite of galaxySprites) sprite.filters = [this.galaxyFilter];
            this.handLSprite.filters = [this.handGalaxyFilter];
            this.handRSprite.filters = [this.handGalaxyFilter];
            this.backpackSprite.filters = [this.backpackGalaxyFilter];
        } else {
            for (const sprite of galaxySprites) sprite.filters = null;
            this.handLSprite.filters = null;
            this.handRSprite.filters = null;
            this.backpackSprite.filters = null;
            this.galaxyFilter = null;
            this.handGalaxyFilter = null;
            this.backpackGalaxyFilter = null;
        }

        this.bodySprite.texture = PIXI.Texture.from(outfitImg.baseSprite);
        this.bodySprite.tint = outfitDef.ghillie
            ? map.getMapDef().biome.colors.playerGhillie
            : outfitImg.baseTint;
        this.bodySprite.scale.set(0.25, 0.25);
        this.bodySprite.visible = true;

        if (this.m_netData.m_frozen && this.updateFrozenImage) {
            const frozenSprites = map.getMapDef().biome.frozenSprites || [];
            if (frozenSprites.length > 0) {
                const sprite =
                    frozenSprites[Math.floor(Math.random() * frozenSprites.length)];
                const n =
                    math.oriToRad(this.m_netData.m_frozenOri) +
                    Math.PI * 0.5 +
                    (Math.random() - 0.5) * Math.PI * 0.25;
                this.bodyEffectSprite.texture = PIXI.Texture.from(sprite);
                this.bodyEffectSprite.rotation = n;
                this.bodyEffectSprite.tint = 0xffffff;
                this.bodyEffectSprite.scale.set(0.25, 0.25);
            }
            this.updateFrozenImage = false;
        }

        if (map.factionMode && !outfitDef.ghillie) {
            const playerInfo = playerBarn.getPlayerInfo(this.__id);
            const teamId = playerInfo.teamId;
            const teamSprites = ["player-patch-01.img", "player-patch-02.img"];
            const teamIdx = (teamId - 1) % teamSprites.length;
            const sprite = teamSprites[teamIdx];
            const tint = GameConfig.teamColors[teamIdx];
            const rot = math.oriToRad(3) + Math.PI * 0.5;
            this.patchSprite.texture = PIXI.Texture.from(sprite);
            this.patchSprite.rotation = rot;
            this.patchSprite.tint = tint;
            this.patchSprite.scale.set(0.25, 0.25);
            this.patchSprite.visible = true;
        } else {
            this.patchSprite.visible = false;
        }

        if (map.contactMode && this.m_netData.m_infectedEffect) {
            this.slimeSprite.texture = PIXI.Texture.from("map-slime.img");
            this.slimeSprite.visible = true;
            this.slimeSprite.scale.set(0.75, 0.75);
            this.slimeSprite.tint = 0x9bff99;
        } else {
            this.slimeSprite.visible = false;
        }

        if (map.contactMode && this.m_netData.m_isTarget) {
            this.aimSprite.texture = PIXI.Texture.from("map-target.img");
            this.aimSprite.visible = true;
            this.aimSprite.scale.set(0.5, 0.5);
            this.aimSprite.tint = 0xffffff;
        } else {
            this.aimSprite.visible = false;
        }

        // Hands
        const setHandSprite = function (sprite: PIXI.Sprite, img: string, tint: number) {
            sprite.texture = PIXI.Texture.from(img);
            sprite.scale.set(0.175, 0.175);
            sprite.tint = tint;
            sprite.visible = true;
        };
        const handTint = outfitDef.ghillie
            ? map.getMapDef().biome.colors.playerGhillie
            : outfitImg.handTint;

        // Use meleeSkin for hand sprites (fist skins)
        const meleeSkinType = this.m_netData.m_meleeSkin;
        const activeMeleeDef = GameObjectDefs[this.m_netData.m_activeWeapon] as
            | MeleeDef
            | undefined;
        const meleeSkinDef =
            activeMeleeDef?.type === "melee" &&
            (activeMeleeDef.webShooter ||
                activeMeleeDef.clawDash ||
                activeMeleeDef.handSprites)
                ? activeMeleeDef
                : meleeSkinType
                  ? (GameObjectDefs[meleeSkinType] as MeleeDef)
                  : undefined;
        const meleeHandSprites = meleeSkinDef?.handSprites;

        if (meleeHandSprites && !outfitDef.ghillie) {
            setHandSprite(this.handLSprite, meleeHandSprites.spriteL, 0xffffff);
            setHandSprite(this.handRSprite, meleeHandSprites.spriteR, 0xffffff);
            if (meleeSkinDef.galaxyEffect && !graphicsSettings.performanceMode) {
                this.handGalaxyFilter ??= createGalaxyFilter(v2.create(83, 149), 0.11);
                this.handLSprite.filters = [this.handGalaxyFilter];
                this.handRSprite.filters = [this.handGalaxyFilter];
            } else {
                // A separately equipped fist skin should retain its own artwork.
                this.handLSprite.filters = null;
                this.handRSprite.filters = null;
                if (!outfitDef.galaxyEffect) this.handGalaxyFilter = null;
            }
        } else {
            setHandSprite(this.handLSprite, outfitImg.handSprite, handTint);
            setHandSprite(this.handRSprite, outfitImg.handSprite, handTint);
        }

        // Feet
        const setFootSprite = function (
            sprite: PIXI.Sprite,
            tint: number,
            downed: boolean,
        ) {
            sprite.texture = PIXI.Texture.from("player-feet-01.img");
            sprite.scale.set(0.45, 0.45);
            sprite.rotation = Math.PI * 0.5;
            sprite.tint = tint;
            sprite.visible = downed;
        };

        const footTint = outfitDef.ghillie
            ? map.getMapDef().biome.colors.playerGhillie
            : outfitImg.footTint;
        setFootSprite(this.footLSprite, footTint, this.downed);
        setFootSprite(this.footRSprite, footTint, this.downed);

        // Flak Jacket
        if (this.m_hasPerk("flak_jacket") && !outfitDef.ghillie) {
            this.flakSprite.texture = PIXI.Texture.from("player-armor-base-01.img");
            this.flakSprite.scale.set(0.215, 0.215);
            this.flakSprite.tint = 3671558;
            this.flakSprite.alpha = 0.7;
            this.flakSprite.visible = true;
        } else {
            this.flakSprite.visible = false;
        }

        // Chest
        if (this.m_netData.m_chest == "" || outfitDef.ghillie) {
            this.chestSprite.visible = false;
        } else {
            const chestDef = GameObjectDefs[this.m_netData.m_chest] as ChestDef;
            const chestSkin = chestDef.skinImg;
            this.chestSprite.texture = PIXI.Texture.from(chestSkin.baseSprite);
            this.chestSprite.scale.set(0.25, 0.25);
            this.chestSprite.tint = chestSkin.baseTint;
            this.chestSprite.visible = true;
        }

        // Steelskin
        if (this.m_hasPerk("steelskin") && !outfitDef.ghillie) {
            this.steelskinSprite.texture = PIXI.Texture.from("loot-melee-pan-black.img");
            this.steelskinSprite.scale.set(0.4, 0.4);
            this.steelskinSprite.anchor.set(0.575, 0.5);
            this.steelskinSprite.tint = 0xffffff;
            this.steelskinSprite.visible = true;
        } else {
            this.steelskinSprite.visible = false;
        }

        if (this.m_hasPerk("phoenix")) {
            this.phoenixSprite.texture = PIXI.Texture.from("player-perk-phoenix.img");
            this.phoenixSprite.scale.set(0.3, 0.3);
            this.phoenixSprite.anchor.set(0.575, 0.5);
            this.phoenixSprite.position.set(-4.0, 0.0);
            this.phoenixSprite.tint = 0xffffff;
            this.phoenixSprite.visible = true;
        } else {
            this.phoenixSprite.visible = false;
        }

        if (this.m_hasPerk("pyro")) {
            this.pyroSprite.texture = PIXI.Texture.from("player-perk-pyro.img");
            this.pyroSprite.scale.set(0.4, 0.4);
            this.pyroSprite.anchor.set(0.575, 0.5);
            this.pyroSprite.position.set(-5.0, 0.0);
            this.pyroSprite.tint = 0xffffff;
            this.pyroSprite.visible = true;
        } else {
            this.pyroSprite.visible = false;
        }

        // Helmet
        if (this.m_netData.m_helmet == "" || outfitDef.ghillie) {
            this.helmetSprite.visible = false;
        } else {
            const helmetDef = GameObjectDefs[this.m_netData.m_helmet] as HelmetDef;
            const helmetSkin = helmetDef.skinImg;
            const helmetOffset = (this.downed ? 1 : -1) * 3.33;
            this.helmetSprite.texture = PIXI.Texture.from(helmetSkin.baseSprite);
            this.helmetSprite.position.set(helmetOffset, 0);
            if (helmetSkin.spriteScale) {
                this.helmetSprite.scale.set(
                    helmetSkin.spriteScale,
                    helmetSkin.spriteScale,
                );
            } else {
                this.helmetSprite.scale.set(0.15, 0.15);
            }
            let helmetTint = helmetSkin.baseTint;
            if (map.factionMode) {
                helmetTint =
                    playerBarn.getPlayerInfo(this.__id).teamId == 1
                        ? helmetSkin.baseTintRed
                        : helmetSkin.baseTintBlue;
            }
            this.helmetSprite.tint = helmetTint;
            this.helmetSprite.alpha = helmetDef.baseType ? 1 : 0.45;
            this.helmetSprite.visible = true;
        }

        // Backpack
        if (this.m_getBagLevel() > 0 && !outfitDef.ghillie && !this.downed) {
            const bagOffsets = [10.25, 11.5, 12.75];
            const bagLevel = this.m_getBagLevel();
            const bagOffset = bagOffsets[math.min(bagLevel - 1, bagOffsets.length - 1)];
            const scale = (0.4 + bagLevel * 0.03) * 0.5;

            this.backpackSprite.texture = PIXI.Texture.from("player-circle-base-01.img");
            this.backpackSprite.position.set(-bagOffset, 0);
            this.backpackSprite.scale.set(scale, scale);
            this.backpackSprite.tint = outfitImg.backpackTint;
            this.backpackSprite.visible = true;
            (function (sprite, img, tint) {
                sprite.texture = PIXI.Texture.from(img);
                sprite.tint = tint;
            })(this.backpackSprite, outfitImg.backpackSprite, outfitImg.backpackTint);
        } else {
            this.backpackSprite.visible = false;
        }

        // Hip
        if (this.m_netData.m_wearingPan) {
            const imgDef = (GameObjectDefs.pan as MeleeDef).hipImg!;
            this.hipSprite.texture = PIXI.Texture.from(imgDef.sprite);
            this.hipSprite.position.set(imgDef.pos.x, imgDef.pos.y);
            this.hipSprite.scale.set(imgDef.scale.x, imgDef.scale.y);
            this.hipSprite.rotation = imgDef.rot;
            this.hipSprite.tint = imgDef.tint;
            this.hipSprite.visible = true;
        } else {
            this.hipSprite.visible = false;
        }

        const weapDef = GameObjectDefs[this.m_netData.m_activeWeapon] as
            | GunDef
            | MeleeDef
            | ThrowableDef;
        if (
            weapDef.type === "melee" &&
            weapDef.galaxyEffect &&
            !graphicsSettings.performanceMode
        ) {
            // Use the same texture as the outfit, but a distant section so the
            // held weapon reads as a matching item instead of part of the torso.
            this.meleeGalaxyFilter ??= createGalaxyFilter(v2.create(173, 271));
            this.meleeSprite.filters = [this.meleeGalaxyFilter];
        } else {
            this.meleeSprite.filters = null;
            this.meleeGalaxyFilter = null;
        }
        if (weapDef.type == "gun") {
            this.gunRSprites.setType(
                this.m_netData.m_activeWeapon,
                this.m_netData.m_activeWeaponSkin,
                bodyScale,
                this.m_netData.m_gunLoaded,
            );
            this.gunRSprites.setVisible(true);
            if (weapDef.isDual) {
                this.gunLSprites.setType(
                    this.m_netData.m_activeWeapon,
                    this.m_netData.m_activeWeaponSkin,
                    bodyScale,
                    this.m_netData.m_gunLoaded,
                );
                this.gunLSprites.setVisible(true);
            } else {
                this.gunLSprites.setVisible(false);
            }
            const L = this.bodyContainer.getChildIndex(this.handRContainer);
            const q = this.bodyContainer.getChildIndex(this.handRContainer);
            let F = L + 1;
            if (this.gunRSprites.magTop || weapDef.worldImg.handsBelow) {
                F = L - 1;
            }
            F = math.max(F, 0);
            if (q != F) {
                this.bodyContainer.addChildAt(this.handLContainer, F);
            }
            const j = this.handRContainer.getChildIndex(this.gunRSprites.container);
            const N = weapDef.worldImg.handsBelow
                ? this.handRContainer.children.length
                : 0;
            if (j != N) {
                this.handRContainer.addChildAt(this.gunRSprites.container, N);
            }
        } else {
            this.gunLSprites.setVisible(false);
            this.gunRSprites.setVisible(false);
        }
        if (this.downed != this.wasDowned) {
            this.wasDowned = this.downed;
            if (this.downed) {
                const H = this.bodyContainer.getChildIndex(this.footLContainer);
                this.bodyContainer.addChildAt(this.handLContainer, H);
                this.bodyContainer.addChildAt(this.handRContainer, H);
            } else {
                this.bodyContainer.addChild(this.handLContainer);
                this.bodyContainer.addChild(this.handRContainer);
            }
        }
        if (weapDef.type == "melee" && this.m_netData.m_activeWeapon != "fists") {
            const img = weapDef.worldImg;
            if (img && img.sprite) {
                this.meleeSprite.texture = PIXI.Texture.from(img.sprite);

                this.meleeSprite.scale.set(
                    img.scale.x / bodyScale,
                    img.scale.y / bodyScale,
                );
                this.meleeSprite.tint = img.tint;
                this.meleeSprite.visible = true;
                const swingImg = weapDef.swingImg;
                this.meleeSwingSprite.visible = !!swingImg;
                if (swingImg) {
                    this.meleeSwingSprite.texture = PIXI.Texture.from(swingImg.sprite);
                    this.meleeSwingSprite.tint = img.tint;
                }
                const handRSpriteIdx = this.handRContainer.getChildIndex(
                    this.handRSprite,
                );
                const maxHRSIdx = math.max(
                    img.renderOnHand ? handRSpriteIdx + 1 : handRSpriteIdx - 1,
                    0,
                );
                if (this.handRContainer.getChildIndex(this.meleeSprite) != maxHRSIdx) {
                    this.handRContainer.addChildAt(this.meleeSprite, maxHRSIdx);
                }
                const handRContainerIdx = this.bodyContainer.getChildIndex(
                    this.handRContainer,
                );
                const leftHandOntop =
                    img.leftHandOntop ||
                    ((this.anim.type === Anim.DeployMelee ||
                        this.anim.type === Anim.IdleMelee) &&
                        Animations[this.anim.data.type]?.leftHandOntop);
                const maxHandRCIdx = math.max(
                    leftHandOntop ? handRContainerIdx + 1 : handRContainerIdx - 1,
                    0,
                );
                if (
                    this.bodyContainer.getChildIndex(this.handLContainer) != maxHandRCIdx
                ) {
                    this.bodyContainer.addChildAt(this.handLContainer, maxHandRCIdx);
                }
            } else {
                this.meleeSprite.visible = false;
            }
        } else {
            this.meleeSprite.visible = false;
        }
        if (weapDef.type == "throwable") {
            const K = function (
                e: PIXI.Sprite,
                t: {
                    sprite: string;
                    pos?: Vec2;
                    scale?: number;
                },
            ) {
                if (t.sprite && t.sprite != "none") {
                    // Setup sprite
                    let sprite = t.sprite;
                    // @HACK: halloween sprites
                    if (map.mapDef.gameMode.spookyKillSounds) {
                        sprite = halloweenSpriteMap[sprite] || sprite;
                    }
                    e.texture = PIXI.Texture.from(sprite);
                    e.position.set(t.pos?.x, t.pos?.y);
                    e.scale.set(t.scale, t.scale);
                    e.rotation = Math.PI * 0.5;
                    e.visible = true;
                } else {
                    e.visible = false;
                }
            };
            const Z = weapDef.handImg?.[this.throwableState]!;
            K(this.objectLSprite, Z.left);
            K(this.objectRSprite, Z.right);
        } else {
            this.objectLSprite.visible = false;
            this.objectRSprite.visible = false;
        }

        // Hide weapons when reviving or downed
        if (this.downed || this.currentAnim() == Anim.Revive) {
            this.gunLSprites.setVisible(false);
            this.gunRSprites.setVisible(false);
            this.meleeSprite.visible = false;
            this.objectLSprite.visible = false;
            this.objectRSprite.visible = false;
        }

        // Hide additional gear when downed
        if (this.downed) {
            this.backpackSprite.visible = false;
        }

        // aura visual thing

        if (
            (this.m_action.type != Action.UseItem &&
                this.m_action.type != Action.Revive) ||
            this.m_netData.m_dead ||
            (this.m_netData.m_downed && !this.m_hasPerk("self_revive")) ||
            !this.m_hasPerk("aoe_heal")
        ) {
            this.auraPulseTicker = 0;
            this.auraPulseDir = 1;
            this.auraCircle.visible = false;
        } else {
            const actionItemDef = GameObjectDefs[this.m_action.item] as
                | HealDef
                | BoostDef;
            const sprite = actionItemDef?.aura?.sprite ?? "part-aura-circle-01.img";
            const tint = actionItemDef?.aura?.tint ?? 0xff00ff;
            const auraScale = 0.125;
            let auraRad = actionItemDef
                ? GameConfig.player.medicHealRange
                : GameConfig.player.medicReviveRange;
            auraRad *= auraScale;
            this.auraCircle.texture = PIXI.Texture.from(sprite);
            this.auraCircle.scale.set(auraRad, auraRad);
            this.auraCircle.tint = tint;
            this.auraCircle.alpha = 1;
            this.auraCircle.visible = true;
        }

        // Class visors
        if (
            this.m_netData.m_role != "" &&
            (GameObjectDefs[this.m_netData.m_role] as RoleDef)?.visorImg &&
            this.m_netData.m_helmet != "" &&
            !outfitDef.ghillie
        ) {
            const roleDef = GameObjectDefs[this.m_netData.m_role] as RoleDef;
            const visorSkin = roleDef.visorImg!;
            if (visorSkin) {
                const helmetOffset = (this.downed ? 1 : -1) * 3.33;
                this.visorSprite.texture = PIXI.Texture.from(visorSkin.baseSprite);
                this.visorSprite.position.set(helmetOffset, 0);
            }
            if (visorSkin.spriteScale) {
                this.visorSprite.scale.set(visorSkin.spriteScale, visorSkin.spriteScale);
            } else {
                this.visorSprite.scale.set(0.15, 0.15);
            }
            this.visorSprite.visible = true;
        } else {
            this.visorSprite.visible = false;
        }
        const objectiveCarrierRoleDef =
            this.m_netData.m_role === "ctf_flag_red" ||
            this.m_netData.m_role === "ctf_flag_blue" ||
            this.m_netData.m_role === "plant_bomb_carrier"
                ? (GameObjectDefs[this.m_netData.m_role] as RoleDef)
                : undefined;
        if (objectiveCarrierRoleDef?.mapIndicator) {
            const isBombCarrier = this.m_netData.m_role === "plant_bomb_carrier";
            this.captureTheFlagSprite.texture = PIXI.Texture.from(
                objectiveCarrierRoleDef.mapIndicator.sprite,
            );
            this.captureTheFlagSprite.tint = isBombCarrier
                ? 0xffffff
                : (objectiveCarrierRoleDef.color ??
                  objectiveCarrierRoleDef.mapIndicator.tint);
            this.captureTheFlagSprite.scale.set(
                isBombCarrier ? 0.22 : 0.9,
                isBombCarrier ? 0.22 : 0.9,
            );
            this.captureTheFlagSprite.position.set(0, -34);
            this.captureTheFlagSprite.visible = !this.m_netData.m_dead;
        } else {
            this.captureTheFlagSprite.visible = false;
        }
        const handsBelowBody = !!outfitImg.handsBelowBody;
        if (!this.downed) {
            const handsAreBelow =
                this.bodyContainer.getChildIndex(this.handRContainer) <
                this.bodyContainer.getChildIndex(this.bodySprite);
            if (handsBelowBody && !handsAreBelow) {
                this.bodyContainer.addChildAt(
                    this.handLContainer,
                    this.bodyContainer.getChildIndex(this.bodySprite),
                );
                this.bodyContainer.addChildAt(
                    this.handRContainer,
                    this.bodyContainer.getChildIndex(this.bodySprite),
                );
            } else if (!handsBelowBody && handsAreBelow) {
                this.bodyContainer.addChild(this.handLContainer);
                this.bodyContainer.addChild(this.handRContainer);
            }
        }
        if (outfitImg.frontSprite) {
            this.frontSprite.texture = PIXI.Texture.from(outfitImg.frontSprite);
            this.frontSprite.scale.set(0.27);
            const frontPos = outfitImg.frontSpritePos ?? { x: 0, y: 0 };
            this.frontSprite.position.set(frontPos.x, frontPos.y);
            this.frontSprite.tint = 0xffffff;
            this.frontSprite.visible = true;
            const handLIndex = this.bodyContainer.getChildIndex(this.handLContainer);
            const handRIndex = this.bodyContainer.getChildIndex(this.handRContainer);
            let targetIndex;
            if (handsBelowBody) {
                const effectIndex = this.bodyContainer.getChildIndex(
                    this.bodyEffectSprite,
                );
                targetIndex =
                    this.bodyContainer.getChildIndex(this.frontSprite) < effectIndex
                        ? effectIndex
                        : effectIndex + 1;
            } else if (outfitImg.aboveHand) {
                targetIndex = Math.max(handLIndex, handRIndex) + 1;
            } else {
                targetIndex = Math.min(handLIndex, handRIndex) - 1;
            }
            if (this.downed) {
                this.bodyContainer.setChildIndex(this.frontSprite, 7);
            } else {
                const clampedIndex = Math.max(
                    0,
                    Math.min(targetIndex, this.bodyContainer.children.length - 1),
                );
                this.bodyContainer.setChildIndex(this.frontSprite, clampedIndex);
            }
        } else {
            this.frontSprite.visible = false;
        }

        // Force helmet + visor on top to prevent flickering during shooting/switching
        this.bodyContainer.setChildIndex(
            this.helmetSprite,
            this.bodyContainer.children.length - 1,
        );
        this.bodyContainer.setChildIndex(
            this.visorSprite,
            this.bodyContainer.children.length - 1,
        );

        this.bodyContainer.scale.set(bodyScale, bodyScale);
    }

    updateAura(dt: number, isActivePlayer: boolean, activePlayer: Player, ppu: number) {
        // Fade in/out when entering/exiting the screen edge of the active player.
        // This fixes popping caused by the player being culled before the aura
        // is off screen.
        let inView = true;
        if (!isActivePlayer) {
            inView = coldet.testCircleAabb(
                this.m_pos,
                this.m_rad,
                activePlayer.viewAabb.min,
                activePlayer.viewAabb.max,
            );
        }
        this.auraViewFade = math.lerp(dt * 6, this.auraViewFade, inView ? 1 : 0);

        const pulseActive = this.m_netData.m_pulseEffect;
        if (pulseActive && !this.pulseEffectActive) {
            this.pulseEffectTicker = 0;
        }
        this.pulseEffectActive = pulseActive;
        this.pulseEffectGfx.clear();
        this.pulseEffectGfx.visible = pulseActive;
        if (pulseActive) {
            this.pulseEffectTicker = math.min(1, this.pulseEffectTicker + dt);
            const progress = this.pulseEffectTicker;
            const radius = math.lerp(progress, 1, GameConfig.player.medicHealRange);
            const fade = 1 - progress;
            const color = 0x62d9ff;

            this.pulseEffectGfx.lineStyle(0.12, color, 0.28 * this.auraViewFade);
            this.pulseEffectGfx.drawCircle(0, 0, GameConfig.player.medicHealRange);
            this.pulseEffectGfx.lineStyle(0.3, color, fade * this.auraViewFade);
            this.pulseEffectGfx.drawCircle(0, 0, radius);
        }

        const activeStreakDef = DamageStreakDefs[this.m_netData.m_activeStreak];
        if (activeStreakDef && !this.m_netData.m_dead) {
            this.streakRingTicker += dt;
            const pulse = 0.5 + 0.5 * Math.sin(this.streakRingTicker * 7);
            this.pulseEffectGfx.visible = true;
            this.pulseEffectGfx.lineStyle(
                0.22 * ppu,
                activeStreakDef.lootImg.borderTint,
                (0.6 + pulse * 0.4) * this.auraViewFade,
            );
            this.pulseEffectGfx.drawCircle(0, 0, (1.75 + pulse * 0.12) * ppu);
        } else {
            this.streakRingTicker = 0;
        }

        const webAnchor = this.m_netData.m_webAnchor;
        if (webAnchor) {
            if (
                !this.webLineEnd ||
                this.webLineFade < 1 ||
                !v2.eq(webAnchor, this.webLineEnd)
            ) {
                this.webShootTicker = 0;
            }
            this.webLineEnd = v2.copy(webAnchor);
            this.webLineFade = 1;
        } else {
            this.webLineFade = math.max(0, this.webLineFade - dt / 0.15);
        }
        this.webShootTicker += dt;
        this.webGfx.clear();
        if (this.webLineEnd && this.webLineFade > 0 && !this.m_netData.m_dead) {
            const handPoint = this.auraContainer.toLocal(
                new PIXI.Point(0, 0),
                this.handRContainer,
            );
            const hand = v2.create(handPoint.x, handPoint.y);
            const anchor = v2.mul(
                v2.create(
                    this.webLineEnd.x - this.m_visualPos.x,
                    this.m_visualPos.y - this.webLineEnd.y,
                ),
                ppu,
            );
            const shot = math.min(1, this.webShootTicker / 0.08);
            const end = v2.lerp(shot, hand, anchor);
            const alpha = this.webLineFade * this.auraViewFade;
            const rope = (width: number, color: number, a: number) => {
                this.webGfx.lineStyle({
                    width: width * ppu,
                    color,
                    alpha: a,
                    cap: PIXI.LINE_CAP.ROUND,
                });
                this.webGfx.moveTo(hand.x, hand.y);
                this.webGfx.lineTo(end.x, end.y);
            };
            rope(0.46, 0x1b1b1b, 0.5 * alpha);
            rope(0.28, 0xffffff, alpha);
            if (shot >= 1) {
                this.webGfx.lineStyle(0);
                this.webGfx.beginFill(0xffffff, alpha);
                this.webGfx.drawCircle(end.x, end.y, 0.34 * ppu);
                this.webGfx.endFill();
            }
        }

        this.drawClawLunge(dt, ppu);

        // Pulse healing circle
        if (this.auraCircle.visible) {
            this.auraPulseTicker = math.clamp(
                this.auraPulseTicker + dt * this.auraPulseDir * 1.5,
                0,
                1,
            );
            const pulseAlpha = math.easeOutExpo(this.auraPulseTicker) * 0.75 + 0.25;
            if (this.auraPulseTicker >= 1 || this.auraPulseTicker <= 0) {
                this.auraPulseDir *= -1;
            }

            this.auraCircle.alpha = pulseAlpha * this.auraViewFade;
        }
    }

    updateRotation(
        inputManager: InputHandler,
        camera: Camera,
        isActivePlayer: boolean,
        isSpectating: boolean,
        displayingStats: boolean,
    ) {
        const e = function (e: PIXI.Container, t: Pose) {
            e.position.set(t.pos.x, t.pos.y);
            e.pivot.set(-t.pivot.x, -t.pivot.y);
            e.rotation = t.rot;
        };
        e(this.handLContainer, this.bones[Bones.HandL]);
        e(this.handRContainer, this.bones[Bones.HandR]);
        e(this.footLContainer, this.bones[Bones.FootL]);
        e(this.footRContainer, this.bones[Bones.FootR]);
        this.updateMeleeBone();
        this.updateGunMag();
        const t = GameObjectDefs[this.m_netData.m_activeWeapon] as GunDef;
        if (!this.downed && this.currentAnim() != Anim.Revive && t.type == "gun") {
            if (t.worldImg.leftHandOffset) {
                this.handLContainer.position.x += t.worldImg.leftHandOffset.x;
                this.handLContainer.position.y += t.worldImg.leftHandOffset.y;
            }
        }
        this.handLContainer.position.x -= this.gunRecoilL * 1.125;
        this.handRContainer.position.x -= this.gunRecoilR * 1.125;

        // Local Rotation
        const mouseY = inputManager.mousePos.y;
        const mouseX = inputManager.mousePos.x;
        if (
            !device.mobile &&
            camera.m_localRotationEnabled &&
            isActivePlayer &&
            !isSpectating &&
            !displayingStats
        ) {
            this.bodyContainer.rotation = inputManager.usingGamepad
                ? inputManager.gamepadAimEngaged
                    ? -Math.atan2(
                          inputManager.gamepadAimDir.y,
                          inputManager.gamepadAimDir.x,
                      )
                    : -Math.atan2(this.m_visualDir.y, this.m_visualDir.x)
                : Math.atan2(
                      mouseY - window.innerHeight / 2,
                      mouseX - window.innerWidth / 2,
                  );
        } else {
            this.bodyContainer.rotation = -Math.atan2(
                this.m_visualDir.y,
                this.m_visualDir.x,
            );
        }
    }

    playActionStartEffect(
        isActivePlayer: boolean,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
    ) {
        // Play action sound
        let actionSound = null;
        switch (this.m_action.type) {
            case Action.Reload:
            case Action.ReloadAlt:
                {
                    const actionItemDef = GameObjectDefs[this.m_action.item] as GunDef;
                    if (actionItemDef) {
                        actionSound = {
                            sound:
                                this.m_action.type == Action.ReloadAlt
                                    ? actionItemDef.sound.reloadAlt
                                    : actionItemDef.sound.reload,
                            channel: isActivePlayer ? "activePlayer" : "otherPlayers",
                        };
                    }
                }
                break;
            case Action.UseItem: {
                const actionItemDef = GameObjectDefs[this.m_action.item] as
                    | HealDef
                    | BoostDef;
                if (actionItemDef) {
                    actionSound = {
                        sound: actionItemDef.sound.use,
                        channel: isActivePlayer ? "activePlayer" : "otherPlayers",
                    };
                }
            }
        }

        audioManager.stopSound(this.actionSoundInstance!);

        if (actionSound && this.playActionStartSfx) {
            this.actionSoundInstance = audioManager.playSound(actionSound.sound!, {
                channel: actionSound.channel,
                soundPos: this.m_pos,
                fallOff: 2,
                layer: this.layer,
                filter: "muffled",
            });
        }

        // Create a casing shell if reloading certain types of weapons
        if (
            this.m_action.type == Action.Reload ||
            this.m_action.type == Action.ReloadAlt
        ) {
            const actionItemDef = GameObjectDefs[this.m_action.item] as GunDef;
            if (actionItemDef && actionItemDef.caseTiming == "reload") {
                for (let n = 0; n < actionItemDef.maxReload; n++) {
                    const shellDir = n % 2 == 0 ? -1 : 1;
                    const shellAngle = Math.PI + (Math.PI / 4) * shellDir;
                    const shellSpeedMult =
                        actionItemDef.maxReload <= 2
                            ? 1
                            : math.lerp(Math.random(), 0.8, 1.2);
                    createCasingParticle(
                        this.m_action.item,
                        shellAngle,
                        shellSpeedMult,
                        this.m_pos,
                        this.m_dir,
                        this.renderLayer,
                        this.renderZOrd + 1,
                        particleBarn,
                    );
                }
            }
        }
    }

    updateActionEffect(
        isActivePlayer: boolean,
        playerInfo: PlayerInfo,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
    ) {
        // Determine if we should have an emitter
        let emitterType = "";
        const emitterProps = {} as {
            scale: number;
            radius: number;
            rateMult: number;
            layer: number;
            pos: Vec2;
        };

        switch (this.m_action.type) {
            case Action.UseItem: {
                const actionItemDef = GameObjectDefs[this.m_action.item];
                const loadout = playerInfo.loadout;
                if (actionItemDef.type == "heal") {
                    emitterType = (GameObjectDefs[loadout.heal] as HealDef).emitter;
                } else if (actionItemDef.type == "boost") {
                    emitterType = (GameObjectDefs[loadout.boost] as BoostDef).emitter;
                }
                if (this.m_hasPerk("aoe_heal")) {
                    emitterProps.scale = 1.5;
                    emitterProps.radius =
                        GameConfig.player.medicHealRange / emitterProps.scale;
                    emitterProps.rateMult = 0.25;
                }
                break;
            }
            case Action.Revive: {
                if (this.m_netData.m_downed) {
                    emitterType = "revive_basic";
                }
                break;
            }
        }

        // Add emitter
        if (
            !!emitterType &&
            (!this.useItemEmitter || this.useItemEmitter.type != emitterType)
        ) {
            this.useItemEmitter?.stop();
            emitterProps.pos = this.m_pos;
            emitterProps.layer = this.layer;
            this.useItemEmitter = particleBarn.addEmitter(emitterType, emitterProps);
        }

        // Update existing emitter
        if (this.useItemEmitter) {
            this.useItemEmitter.pos = v2.add(this.m_pos, v2.create(0, 0.1));
            this.useItemEmitter.layer = this.renderLayer;
            this.useItemEmitter.zOrd = this.renderZOrd + 1;
        }

        // Stop emitter
        if (this.useItemEmitter && !emitterType) {
            this.useItemEmitter.stop();
            this.useItemEmitter = null;
        }

        // Update action sound effect position
        if (!audioManager.isSoundPlaying(this.actionSoundInstance!)) {
            this.actionSoundInstance = null;
        }

        if (this.actionSoundInstance && !isActivePlayer) {
            audioManager.updateSound(
                this.actionSoundInstance,
                "otherPlayers",
                this.m_pos,
                {
                    layer: this.layer,
                    fallOff: 2,
                    filter: "muffled",
                },
            );
        }
    }

    playItemPickupSound(item: string, audioManager: AudioManager) {
        const itemDef = GameObjectDefs[item] as LootDef;
        if (itemDef) {
            audioManager.playSound(itemDef.sound?.pickup, {
                channel: "ui",
            });
            if (itemDef.type == "throwable") {
                this.lastThrowablePickupSfxTicker = 0.3;
            }
        }
    }

    selectIdlePose() {
        const curWeapDef = GameObjectDefs[this.m_netData.m_activeWeapon] as
            | GunDef
            | MeleeDef
            | ThrowableDef;

        let idlePose = "fists";

        if (this.downed) {
            idlePose = "downed";
        } else if ("anim" in curWeapDef && curWeapDef.anim.idlePose) {
            idlePose = curWeapDef.anim.idlePose;
        } else if (curWeapDef.type == "gun") {
            if (curWeapDef.pistol) {
                idlePose = curWeapDef.isDual ? "dualPistol" : "pistol";
            } else if (curWeapDef.isBullpup) {
                idlePose = "bullpup";
            } else if (curWeapDef.isLauncher) {
                idlePose = "launcher";
            } else {
                idlePose = curWeapDef.isDual ? "dualRifle" : "rifle";
            }
        } else if (curWeapDef.type == "throwable") {
            idlePose = "throwable";
        } else {
            idlePose = "fists";
        }
        return IdlePoses[idlePose] ? idlePose : "fists";
    }

    selectAnim(type: Anim) {
        const makeAnim = function (type: string, mirror: boolean) {
            return {
                type: type,
                mirror: !!mirror && Math.random() < 0.5,
            };
        };
        switch (type) {
            case Anim.None:
                return makeAnim("none", false);
            case Anim.Cook:
                return makeAnim("cook", false);
            case Anim.Throw:
                return makeAnim("throw", false);
            case Anim.Revive:
                return makeAnim("revive", false);
            case Anim.CrawlForward:
                return makeAnim("crawl_forward", true);
            case Anim.CrawlBackward:
                return makeAnim("crawl_backward", true);
            case Anim.Melee: {
                const meleeDef = GameObjectDefs[
                    this.m_netData.m_activeWeapon
                ] as MeleeDef;
                if (!meleeDef.anim?.attackAnims) {
                    return makeAnim("fists", true);
                }
                const anims = meleeDef.anim.attackAnims;
                const idx = Math.floor(Math.random() * anims.length);
                const selectedAnim = anims[idx];
                return makeAnim(
                    selectedAnim,
                    selectedAnim == "fists" && anims.length == 1,
                );
            }
            case Anim.IdleMelee: {
                const meleeDef = GameObjectDefs[
                    this.m_netData.m_activeWeapon
                ] as MeleeDef;
                const idleAnim = util.randomItem(meleeDef.anim?.idleAnims ?? []);
                if (!idleAnim) {
                    return makeAnim("fists", true);
                }
                return makeAnim(idleAnim, false);
            }
            case Anim.DeployMelee: {
                const meleeDef = GameObjectDefs[
                    this.m_netData.m_activeWeapon
                ] as MeleeDef;
                const deployAnim = util.randomItem(meleeDef.anim?.deployAnims ?? []);
                if (!deployAnim) {
                    return makeAnim("fists", true);
                }
                return makeAnim(deployAnim, false);
            }
            default:
                return makeAnim("none", false);
        }
    }

    currentAnim() {
        return this.anim.type;
    }

    drawClawLunge(dt: number, ppu: number) {
        const meleeDef = GameObjectDefs[this.m_netData.m_activeWeapon] as
            | MeleeDef
            | undefined;
        const claw = meleeDef?.type === "melee" ? meleeDef.clawDash : undefined;
        const lunging =
            !!claw &&
            this.anim.type === Anim.Melee &&
            this.anim.data.type === "clawLunge";
        const ticker = this.anim.ticker;
        const dashTime = claw?.duration ?? 0;
        const hitTime = meleeDef?.type === "melee" ? meleeDef.attack.damageTimes[0] : 0;

        if (lunging) {
            if (this.clawAnimSeq !== this.anim.seq) {
                this.clawAnimSeq = this.anim.seq;
                this.clawTrailStart = v2.copy(this.m_visualPos);
            }
            if (ticker <= dashTime + 0.03) {
                this.clawTrailFade = 1;
            }
        } else {
            this.clawAnimSeq = -1;
        }
        if (!lunging || ticker > dashTime + 0.03) {
            this.clawTrailFade = math.max(0, this.clawTrailFade - dt / 0.18);
        }
        if (this.m_netData.m_dead) {
            this.clawTrailFade = 0;
        }

        const alpha = this.auraViewFade;
        const toLocal = (p: Vec2) =>
            v2.mul(v2.create(p.x - this.m_visualPos.x, this.m_visualPos.y - p.y), ppu);
        if (this.clawTrailStart && this.clawTrailFade > 0) {
            const start = toLocal(this.clawTrailStart);
            const len = v2.length(start);
            if (len > 0.6 * ppu) {
                const back = v2.div(start, len);
                const end = v2.mul(back, 0.9 * ppu);
                const side = v2.create(-back.y, back.x);
                const f = this.clawTrailFade * alpha;
                const line = (width: number, color: number, a: number, off: number) => {
                    const o = v2.mul(side, off * ppu);
                    this.webGfx.lineStyle({
                        width: width * ppu,
                        color,
                        alpha: a,
                        cap: PIXI.LINE_CAP.ROUND,
                    });
                    this.webGfx.moveTo(start.x + o.x, start.y + o.y);
                    this.webGfx.lineTo(end.x + o.x, end.y + o.y);
                };
                line(1.9, 0xffffff, 0.12 * f, 0);
                line(0.16, 0xdfe7ec, 0.85 * f, -0.6);
                line(0.2, 0xffffff, 0.95 * f, 0);
                line(0.16, 0xdfe7ec, 0.85 * f, 0.6);
                this.webGfx.lineStyle(0);
                for (let i = 1; i <= 3; i++) {
                    const t = i / 4;
                    const p = v2.lerp(t, start, end);
                    this.webGfx.beginFill(0xc9d3d9, 0.22 * f * (1 - t * 0.5));
                    this.webGfx.drawCircle(p.x, p.y, 1.0 * ppu);
                    this.webGfx.endFill();
                }
            } else if (!lunging) {
                this.clawTrailStart = null;
            }
        }
        const fadeTime = 0.12;
        if (
            lunging &&
            meleeDef?.type === "melee" &&
            !this.m_netData.m_dead &&
            ticker >= dashTime &&
            ticker < hitTime + fadeTime
        ) {
            const draw = math.clamp(
                (ticker - dashTime) / math.max(hitTime - dashTime, 0.001),
                0,
                1,
            );
            const fade = ticker <= hitTime ? 1 : 1 - (ticker - hitTime) / fadeTime;
            const flash = ticker >= hitTime ? 1 + (1 - fade) * 0.25 : 1;
            const dir = v2.normalizeSafe(
                v2.create(this.m_visualDir.x, -this.m_visualDir.y),
                v2.create(1, 0),
            );
            const reach = (meleeDef.attack.offset.x + 0.4) * ppu;
            const c = v2.mul(dir, reach);
            const side = v2.create(-dir.y, dir.x);
            const size = 1.05 * flash * ppu;
            const a = fade * alpha;
            const slash = (sx: number) => {
                const p0 = v2.add(
                    c,
                    v2.add(v2.mul(side, sx * size), v2.mul(dir, size * 0.7)),
                );
                const p1 = v2.add(
                    c,
                    v2.add(v2.mul(side, -sx * size), v2.mul(dir, -size * 0.7)),
                );
                const tip = v2.lerp(draw, p0, p1);
                const stroke = (width: number, color: number, la: number) => {
                    this.webGfx.lineStyle({
                        width: width * ppu,
                        color,
                        alpha: la,
                        cap: PIXI.LINE_CAP.ROUND,
                    });
                    this.webGfx.moveTo(p0.x, p0.y);
                    this.webGfx.lineTo(tip.x, tip.y);
                };
                stroke(0.38, 0x1b1f22, 0.45 * a);
                stroke(ticker >= hitTime ? 0.24 : 0.18, 0xffffff, a);
            };
            slash(-1);
            slash(1);
        }
    }

    // Independent cosmetic particles; the knife retains its native attack animations.
    private clearTrenchedCopperGleam() {
        this.trenchedCopperTimer = 0;
        this.trenchedCopperGoldNext = false;
        this.trenchedCopperPair = 0;
        const parent = this.trenchedCopperContainer;
        if (parent) {
            parent.visible = false;
            for (const particle of this.trenchedCopperParticles) {
                // Never free a pool entry that has been recycled by another effect.
                if (particle.sprite.parent === parent) {
                    particle.free();
                    parent.removeChild(particle.sprite);
                }
            }
        }
        this.trenchedCopperParticles.length = 0;
    }

    private updateTrenchedCopperGleam(dt: number, particleBarn: ParticleBarn) {
        if (
            this.m_netData.m_activeWeapon !== "trenched_copper" ||
            !this.meleeSprite.visible ||
            this.isLoadoutAvatar ||
            this.downed ||
            this.currentAnim() === Anim.Revive ||
            this.m_netData.m_dead ||
            this.m_netData.m_perkSelectionPending ||
            this.m_netData.m_vehicleId !== 0 ||
            this.m_netData.m_activeStreak === "streak_vanish" ||
            this.localInvisiblePreview ||
            this.propDisguiseActive ||
            graphicsSettings.performanceMode
        ) {
            if (
                this.trenchedCopperContainer?.visible ||
                this.trenchedCopperParticles.length
            ) {
                this.clearTrenchedCopperGleam();
            }
            return;
        }

        // Inherit player visibility, render layer and native camera zoom once.
        // Stars drift independently of hand rotation.
        let parent = this.trenchedCopperContainer;
        if (!parent) {
            parent = new PIXI.Container();
            this.trenchedCopperContainer = parent;
            this.container.addChildAt(
                parent,
                this.container.getChildIndex(this.bodyContainer) + 1,
            );
        }
        parent.visible = true;
        parent.alpha = this.bodyContainer.alpha;
        for (let i = this.trenchedCopperParticles.length - 1; i >= 0; i--) {
            const particle = this.trenchedCopperParticles[i];
            if (!particle.active || particle.sprite.parent !== parent) {
                if (particle.sprite.parent === parent)
                    parent.removeChild(particle.sprite);
                this.trenchedCopperParticles.splice(i, 1);
            }
        }

        // One copper glint, then its gold companion 160 ms later.
        // No burst catch-up after lag; the pair repeats every 600 ms.
        this.trenchedCopperTimer -= dt;
        if (this.trenchedCopperTimer > 0) return;
        const gold = this.trenchedCopperGoldNext;
        const pair = this.trenchedCopperPair;
        this.trenchedCopperGoldNext = !gold;
        this.trenchedCopperTimer = gold ? 0.44 : 0.16;
        if (gold) this.trenchedCopperPair = (pair + 1) % 6;
        if (this.trenchedCopperParticles.length >= 4) return;

        const sprite = this.meleeSprite;
        const size = sprite.texture.orig;
        if (size.width <= 0 || size.height <= 0) return;
        // Positions in the original 128px blade texture.
        const bladeY = [16, 30, 43, 20, 36, 13][pair];
        const side = pair % 3 === 1 ? -1 : 1;
        const x = 65 + (side * (gold ? 10.3 : 6.1)) / 0.35;
        const y = bladeY - (gold ? 7.5 / 0.35 : 0);
        const local = new PIXI.Point(
            (x / 128 - sprite.anchor.x) * size.width,
            (y / 128 - sprite.anchor.y) * size.height,
        );
        const pos = parent.toLocal(local, sprite);
        const outward = parent.toLocal(
            new PIXI.Point(local.x + side * size.width * 0.08, local.y),
            sprite,
        );
        const dir = v2.normalizeSafe(v2.sub(outward, pos), v2.create(side, 0));
        const vel = v2.mul(v2.rotate(dir, util.random(-0.2, 0.2)), util.random(5, 9));
        const rotation = (util.random(gold ? -20 : -32, gold ? 20 : -17) * Math.PI) / 180;
        const particle = particleBarn.addParticle(
            gold ? "trenchedCopperGoldGleam" : "trenchedCopperMainGleam",
            this.renderLayer,
            pos,
            vel,
            1,
            rotation,
            parent,
        );
        if (particle.active && particle.sprite.parent === parent) {
            this.trenchedCopperParticles.push(particle);
        }
    }

    updateMeleeBone() {
        const def = GameObjectDefs[this.m_netData.m_activeWeapon] as MeleeDef | undefined;
        const img = def?.type === "melee" ? def.worldImg : undefined;
        if (!img) return;

        const bone = this.bones[Bones.MeleeR];
        const pos = v2.add(bone.pos, img.pos);
        this.meleeSprite.pivot.set(-pos.x, -pos.y);
        this.meleeSprite.position.set(-bone.pivot.x, -bone.pivot.y);
        this.meleeSprite.rotation = img.rot + bone.rot;

        const swing = def?.swingImg;
        if (swing) {
            this.meleeSwingSprite.position.set(swing.anchor.x, swing.anchor.y);
            this.meleeSwingSprite.pivot.set(-swing.pos.x, -swing.pos.y);
            this.meleeSwingSprite.rotation = swing.rot + this.bones[Bones.MeleeL].rot;
        }
    }

    updateGunMag() {
        const def = GameObjectDefs[this.m_netData.m_activeWeapon] as GunDef | undefined;
        if (def?.type !== "gun" || !def.worldImg.magImg) return;

        const hide =
            this.currentAnim() === Anim.ChangePose
                ? Animations[this.anim.data.type]?.hideGunMag
                : undefined;
        this.gunRSprites.gunMag.visible =
            !hide || this.anim.ticker < hide.start || this.anim.ticker > hide.end;
    }

    playGunCycleAnim(type: string) {
        if (this.currentAnim() !== Anim.None) return;
        if (this.m_netData.m_activeWeapon !== type) return;
        const cycleAnim = gunCycleAnimName(type);
        if (cycleAnim) {
            this.playAnimation(Anim.ChangePose, this.anim.seq, cycleAnim);
        }
    }

    updateMeleeDeployFrames() {
        const def = GameObjectDefs[this.m_netData.m_activeWeapon] as MeleeDef | undefined;
        const img = def?.type === "melee" ? def.worldImg : undefined;
        if (!img?.deployFrames?.length || !this.meleeSprite.visible) return;

        let sprite = img.sprite;
        if (this.anim.type === Anim.DeployMelee || this.anim.type === Anim.IdleMelee) {
            const keyframes = Animations[this.anim.data.type]?.keyframes;
            const duration = keyframes?.length ? keyframes[keyframes.length - 1].time : 0;
            const t = duration > 0 ? this.anim.ticker / duration : 1;
            const idx = math.clamp(
                Math.floor(t * img.deployFrames.length),
                0,
                img.deployFrames.length - 1,
            );
            sprite = img.deployFrames[idx];
        }

        const texture = PIXI.Texture.from(sprite);
        if (this.meleeSprite.texture !== texture) {
            this.meleeSprite.texture = texture;
        }
    }

    clearAnimImages() {
        for (const image of this.animImageSprites) {
            image.sprite.destroy();
        }
        this.animImageSprites.length = 0;
    }

    setupAnimImages() {
        this.clearAnimImages();
        const animation = Animations[this.anim.data.type];
        for (const image of animation?.images ?? []) {
            const sprite = PIXI.Sprite.from(image.sprite);
            sprite.anchor.set(0.5);
            sprite.position.set(
                image.pos.x,
                this.anim.data.mirror ? -image.pos.y : image.pos.y,
            );
            sprite.rotation = this.anim.data.mirror ? -image.rot : image.rot;
            sprite.scale.set(image.scale.x, image.scale.y);
            sprite.tint = image.tint ?? 0xffffff;
            sprite.alpha = image.alpha ?? 1;
            sprite.visible = false;

            let attach = image.attach;
            if (this.anim.data.mirror) {
                if (attach === "handL") attach = "handR";
                else if (attach === "handR") attach = "handL";
            }
            const parent =
                attach === "handL"
                    ? this.handLContainer
                    : attach === "handR"
                      ? this.handRContainer
                      : this.bodyContainer;
            if (image.onTop === false) parent.addChildAt(sprite, 0);
            else parent.addChild(sprite);

            this.animImageSprites.push({
                sprite,
                startTime: image.startTime ?? 0,
                endTime: image.endTime ?? Number.POSITIVE_INFINITY,
            });
        }
    }

    playAnim(type: Anim, seq: number, definitionId: string | null = null) {
        this.anim.type = type;
        this.anim.data = definitionId
            ? { type: definitionId, mirror: false }
            : this.selectAnim(type);
        this.anim.seq = seq;
        this.anim.ticker = 0;
        this.clawHitKeys.clear();
        this.setupAnimImages();
        for (let i = 0; i < this.bones.length; i++) {
            const a = this.anim.bones[i];
            a.weight = 0;
            a.pose.copy(this.bones[i]);
        }
    }

    updateAnim(dt: number, AnimCtx: AnimCtx) {
        if (this.anim.data.type == "none") {
            this.playAnim(Anim.None, this.anim.seq);
        }
        if (this.currentAnim() != Anim.None) {
            const ticker = this.anim.ticker;
            this.anim.ticker += dt * 1;
            const anim = Animations[this.anim.data.type];

            for (const image of this.animImageSprites) {
                image.sprite.visible =
                    this.anim.ticker >= image.startTime &&
                    this.anim.ticker <= image.endTime;
            }

            const frames = anim.keyframes;
            let frameAIdx = -1;
            let frameBIdx = 0;
            for (
                ;
                this.anim.ticker >= frames[frameBIdx].time &&
                frameBIdx < frames.length - 1;
            ) {
                frameAIdx++;
                frameBIdx++;
            }
            frameAIdx = math.max(frameAIdx, 0);
            const frameATime = frames[frameAIdx].time;
            const frameBTime = frames[frameBIdx].time;
            const t = math.min(
                (this.anim.ticker - frameATime) / (frameBTime - frameATime),
                1,
            );
            const frameABones = frames[frameAIdx].bones;
            const frameBBones = frames[frameBIdx].bones;
            const easing = frames[frameBIdx].easing;
            const lerpT = easing ? easing(t) : t;
            const mirror = this.anim.data.mirror;
            for (let i = 0; i < this.anim.bones.length; i++) {
                const bones = this.anim.bones[i];
                let bone: Bones = i;
                if (mirror) {
                    bone = i % 2 == 0 ? i + 1 : i - 1;
                }
                if (frameABones[bone] !== undefined && frameBBones[bone] !== undefined) {
                    bones.weight = frameAIdx == frameBIdx ? t : 1;
                    bones.pose.copy(
                        Pose.lerp(lerpT, frameABones[bone]!, frameBBones[bone]!),
                    );
                    if (mirror) {
                        bones.pose.pos.y *= -1;
                        bones.pose.pivot.y *= -1;
                        bones.pose.rot *= -1;
                    }
                }
            }
            const imageEndTime = Math.max(
                0,
                ...(anim.images ?? []).map((image) => image.endTime ?? 0),
            );
            const effectEndTime = Math.max(
                0,
                ...anim.effects.map((effect) => effect.time),
            );
            const animationEndTime = Math.max(
                frames[frames.length - 1].time,
                imageEndTime,
                effectEndTime,
            );
            const w =
                frameBIdx == frames.length - 1 && this.anim.ticker >= animationEndTime;
            let f = this.anim.ticker;
            if (w) {
                f += 1;
            }
            for (let i = 0; i < anim.effects.length; i++) {
                const effect = anim.effects[i];
                if (effect.time >= ticker && effect.time < f) {
                    (this[effect.fn] as (ctx: AnimCtx, args: unknown) => void)(
                        AnimCtx,
                        effect.args,
                    );
                }
            }
            // Claws hurt from the start of the lunge until the X slash finishes
            if (this.anim.data.type === "clawLunge" && !w) {
                const clawDef = GameObjectDefs[this.m_netData.m_activeWeapon] as MeleeDef;
                if (
                    clawDef?.type === "melee" &&
                    clawDef.clawDash &&
                    this.anim.ticker <= clawDef.attack.damageTimes[0] + dt
                ) {
                    this.animMeleeCollision(AnimCtx, { hitKeys: this.clawHitKeys });
                }
            }
            if (w) {
                this.playAnim(Anim.None, this.anim.seq);
            }
        }
    }

    playAnimation(type: Anim, seq: number, definitionId: string | null = null) {
        this.playAnim(type, seq, definitionId);
    }

    animPlaySound(animCtx: Partial<AnimCtx>, args: { sound: string }) {
        const itemDef = GameObjectDefs[this.m_netData.m_activeWeapon] as MeleeDef;
        const sound = itemDef.sound[args.sound];
        if (sound) {
            animCtx.audioManager?.playSound(sound, {
                channel: "sfx",
                soundPos: this.m_pos,
                fallOff: 3,
                layer: this.layer,
                filter: "muffled",
            });
        }
    }

    animDropMag(animCtx: Partial<AnimCtx>, args: { sprite: string; fromGrip?: boolean }) {
        const hand = args.fromGrip ? this.handRContainer : this.handLContainer;
        const bodyScale = this.m_bodyRad / GameConfig.player.radius;
        const toWorld = bodyScale / 16;
        const angle = Math.atan2(this.m_dir.y, this.m_dir.x);
        const offset = v2.rotate(
            v2.create(hand.position.x * toWorld, -hand.position.y * toWorld),
            angle,
        );
        const vel = v2.rotate(
            v2.create(util.random(-2, -0.5), -util.random(2.5, 4)),
            angle,
        );
        animCtx.particleBarn?.addParticle(
            `droppedMag:${args.sprite}`,
            this.renderLayer,
            v2.add(this.m_pos, offset),
            vel,
            bodyScale,
            -angle - Math.PI / 2 + util.random(-0.3, 0.3),
            null,
            this.renderZOrd - 1,
        );
    }

    animEjectCasings(animCtx: Partial<AnimCtx>, args: { count: number }) {
        if (!animCtx.particleBarn) return;
        for (let i = 0; i < args.count; i++) {
            createCasingParticle(
                this.m_netData.m_activeWeapon,
                Math.PI * 0.5 + util.random(-0.6, 0.6),
                util.random(0.4, 0.8),
                this.m_pos,
                this.m_dir,
                this.renderLayer,
                this.renderZOrd + 1,
                animCtx.particleBarn,
            );
        }
    }

    animSetThrowableState(_animCtx: Partial<AnimCtx>, args: { state: string }) {
        this.throwableState = args.state;
    }

    animThrowableParticles(animCtx: Partial<AnimCtx>, _args: unknown) {
        if (
            (GameObjectDefs[this.m_netData.m_activeWeapon] as ThrowableDef)
                .useThrowParticles
        ) {
            // Pin
            const pinOff = v2.rotate(
                v2.create(0.75, 0.75),
                Math.atan2(this.m_dir.y, this.m_dir.x),
            );
            animCtx.particleBarn?.addParticle(
                "fragPin",
                this.renderLayer,
                v2.add(this.m_pos, pinOff),
                v2.mul(v2.rotate(this.m_dir, Math.PI * 0.5), 4.5),
                1,
                Math.random() * Math.PI * 2,
                null,
                this.renderZOrd + 1,
            );
            const leverOff = v2.rotate(
                v2.create(0.75, -0.75),
                Math.atan2(this.m_dir.y, this.m_dir.x),
            );
            animCtx.particleBarn?.addParticle(
                "fragLever",
                this.renderLayer,
                v2.add(this.m_pos, leverOff),
                v2.mul(v2.rotate(this.m_dir, -Math.PI * 0.25), 3.5),
                1,
                Math.random() * Math.PI * 2,
                null,
                this.renderZOrd + 1,
            );
        }
    }

    animMeleeCollision(
        animCtx: Partial<AnimCtx>,
        args: { playerHit?: string; hitKeys?: Set<object> },
    ) {
        const meleeDef = GameObjectDefs[this.m_netData.m_activeWeapon] as MeleeDef;
        if (meleeDef && meleeDef.type == "melee") {
            const meleeCol = this.getMeleeCollider();
            const meleeDist = meleeCol.rad + v2.length(v2.sub(this.m_pos, meleeCol.pos));
            const hits = [];

            // Obstacles
            const obstacles = animCtx.map?.m_obstaclePool.m_getPool()!;
            for (let i = 0; i < obstacles.length; i++) {
                const obstacle = obstacles[i];
                if (
                    !!obstacle.active &&
                    !obstacle.dead &&
                    !obstacle.isSkin &&
                    obstacle.height >= GameConfig.player.meleeHeight &&
                    util.sameLayer(obstacle.layer, this.layer & 1)
                ) {
                    let res = collider.intersectCircle(
                        obstacle.collider,
                        meleeCol.pos,
                        meleeCol.rad,
                    );

                    // Certain melee weapons should perform a more expensive wall check
                    // to not hit obstacles behind walls.
                    // @ts-expect-error wallcheck not defined on meleeDefs
                    if (meleeDef.cleave || meleeDef.wallCheck) {
                        const meleeDir = v2.normalizeSafe(
                            v2.sub(obstacle.pos, this.m_pos),
                            v2.create(1, 0),
                        );
                        const wallCheck = collisionHelpers.intersectSegment(
                            animCtx.map?.m_obstaclePool.m_getPool()!,
                            this.m_pos,
                            meleeDir,
                            meleeDist,
                            obstacle.height,
                            this.layer,
                            false,
                        );
                        if (wallCheck && wallCheck.id !== obstacle.__id) {
                            res = null;
                        }
                    }
                    if (res) {
                        const def = MapObjectDefs[obstacle.type] as ObstacleDef;
                        const closestPt = v2.add(
                            meleeCol.pos,
                            v2.mul(v2.neg(res.dir), meleeCol.rad - res.pen),
                        );
                        const vel = v2.rotate(
                            v2.mul(res.dir, 7.5),
                            ((Math.random() - 0.5) * Math.PI) / 3,
                        );
                        hits.push({
                            key: obstacle as object,
                            pen: res.pen,
                            prio: 1,
                            pos: closestPt,
                            vel,
                            layer: this.renderLayer,
                            zOrd: this.renderZOrd,
                            particle: def.hitParticle,
                            sound: def.sound.punch,
                            soundFn: "playGroup",
                        });
                    }
                }
            }
            const npcs = animCtx.map?.m_npcPool.m_getPool()!;
            for (let i = 0; i < npcs.length; i++) {
                const npc = npcs[i];
                const def = NpcDefs[npc.type];
                if (
                    npc.active &&
                    !npc.dead &&
                    def.destructible &&
                    def.height >= GameConfig.player.meleeHeight &&
                    util.sameLayer(npc.layer, this.layer & 1)
                ) {
                    const res = collider.intersectCircle(
                        npc.collider,
                        meleeCol.pos,
                        meleeCol.rad,
                    );
                    if (res) {
                        const closestPt = v2.add(
                            meleeCol.pos,
                            v2.mul(v2.neg(res.dir), meleeCol.rad - res.pen),
                        );
                        const vel = v2.rotate(
                            v2.mul(res.dir, 7.5),
                            ((Math.random() - 0.5) * Math.PI) / 3,
                        );
                        hits.push({
                            key: npc as object,
                            pen: res.pen,
                            prio: 1,
                            pos: closestPt,
                            vel,
                            layer: this.renderLayer,
                            zOrd: this.renderZOrd,
                            particle: def.hitParticle,
                            sound: def.sound.punch,
                            soundFn: "playGroup",
                        });
                    }
                }
            }
            const ourTeamId = animCtx.playerBarn?.getPlayerInfo(this.__id).teamId;
            const players = animCtx.playerBarn?.playerPool.m_getPool()!;
            for (let i = 0; i < players.length; i++) {
                const playerCol = players[i];
                if (
                    playerCol.active &&
                    playerCol.__id != this.__id &&
                    !playerCol.m_netData.m_dead &&
                    util.sameLayer(playerCol.layer, this.layer)
                ) {
                    const meleeDir = v2.normalizeSafe(
                        v2.sub(playerCol.m_pos, this.m_pos),
                        v2.create(1, 0),
                    );
                    const col = coldet.intersectCircleCircle(
                        meleeCol.pos,
                        meleeCol.rad,
                        playerCol.m_pos,
                        playerCol.m_rad,
                    );
                    if (
                        col &&
                        math.eqAbs(
                            meleeDist,
                            collisionHelpers.intersectSegmentDist(
                                animCtx.map?.m_obstaclePool.m_getPool()!,
                                this.m_pos,
                                meleeDir,
                                meleeDist,
                                GameConfig.player.meleeHeight,
                                this.layer,
                                false,
                            ),
                        )
                    ) {
                        const teamId = animCtx.playerBarn?.getPlayerInfo(
                            playerCol.__id,
                        ).teamId;
                        const vel = v2.rotate(
                            meleeDir,
                            ((Math.random() - 0.5) * Math.PI) / 3,
                        );
                        const hitSound =
                            meleeDef.sound[args.playerHit!] || meleeDef.sound.playerHit;
                        hits.push({
                            key: playerCol as object,
                            pen: col.pen,
                            prio: teamId == ourTeamId ? 2 : 0,
                            pos: v2.copy(playerCol.m_pos),
                            vel,
                            layer: playerCol.renderLayer,
                            zOrd: playerCol.renderZOrd,
                            particle: "bloodSplat",
                            sound: hitSound,
                            soundFn: "playSound",
                        });
                    }
                }
            }

            const hitKeys = args?.hitKeys;
            if (hitKeys) {
                for (let i = hits.length - 1; i >= 0; i--) {
                    if (hitKeys.has(hits[i].key)) hits.splice(i, 1);
                }
            }

            hits.sort((a, b) => {
                if (a.prio == b.prio) {
                    return b.pen - a.pen;
                }
                return a.prio - b.prio;
            });

            let hitCount = hits.length;
            if (!meleeDef.cleave) {
                hitCount = math.min(hitCount, 1);
            }

            for (let i = 0; i < hitCount; i++) {
                const hit = hits[i];
                hitKeys?.add(hit.key);
                animCtx.particleBarn?.addParticle(
                    hit.particle,
                    hit.layer,
                    hit.pos,
                    hit.vel,
                    1,
                    Math.random() * Math.PI * 2,
                    null,
                    hit.zOrd + 1,
                );
                // @ts-expect-error go away
                animCtx.audioManager?.[hit.soundFn](hit.sound, {
                    channel: "hits",
                    soundPos: hit.pos,
                    layer: this.layer,
                    filter: "muffled",
                });
            }
        }
    }

    initSubmergeSprites() {
        const initSprite = function (sprite: PIXI.Sprite, img: string) {
            sprite.texture = PIXI.Texture.from(img);
            sprite.anchor.set(0.5, 0.5);
            sprite.tint = 0xffffff;
            sprite.alpha = 0;
            sprite.visible = false;
        };
        initSprite(this.bodySubmergeSprite, "player-wading-01.img");
        initSprite(this.handLSubmergeSprite, "player-hands-01.img");
        initSprite(this.handRSubmergeSprite, "player-hands-01.img");
        initSprite(this.footLSubmergeSprite, "player-feet-01.img");
        initSprite(this.footRSubmergeSprite, "player-feet-01.img");

        // submergeMaskScaleFactor reduces the number of verts generated
        // by PIXI.Graphics; we scale it back up to the world size remains
        // the same
        const mask = new PIXI.Graphics();
        mask.beginFill(0xff0000, 0.5);
        mask.drawCircle(0, 0, 38.0 * 2.0 * submergeMaskScaleFactor);
        mask.position.set(0, 0);
        this.bodySubmergeSprite.addChild(mask);
        this.bodySubmergeSprite.mask = mask;
        this.bodySubmergeSprite.scale.set(0.5, 0.5);
    }

    updateSubmersion(dt: number, map: Map) {
        const inWater = this.surface?.type == "water";

        // Compute submersion
        let submersionAmount = 0;
        if (inWater) {
            const river = this.surface?.data.river;
            const inRiver = river && !map.isInOcean(this.m_pos);
            const dist = inRiver
                ? river.distanceToShore(this.m_pos)
                : map.distanceToShore(this.m_pos);
            const maxDist = inRiver ? 12 : 16;
            submersionAmount = math.remap(dist, 0, maxDist, 0.6, 1);
        }
        this.submersion = math.lerp(dt * 4, this.submersion, submersionAmount);

        // Update sprites
        const submersionAlpha = this.submersion * 0.8;
        const submersionScale = (0.9 - this.submersion * 0.4) * 2;
        const maskScale = 1 / (submersionScale * submergeMaskScaleFactor);
        this.bodySubmergeSprite.scale.set(submersionScale, submersionScale);
        (this.bodySubmergeSprite.mask as PIXI.Sprite).scale.set(maskScale, maskScale);
        this.bodySubmergeSprite.alpha = submersionAlpha;
        this.bodySubmergeSprite.visible = submersionAlpha > 0.001;
        if (inWater) {
            this.bodySubmergeSprite.tint = this.surface?.data.waterColor!;
        }

        const limbs = [
            this.handLSubmergeSprite,
            this.handRSubmergeSprite,
            this.footLSubmergeSprite,
            this.footRSubmergeSprite,
        ];
        for (let i = 0; i < limbs.length; i++) {
            const limb = limbs[i];
            limb.alpha = this.downed ? submersionAlpha : 0;
            limb.visible = limb.alpha > 0.001;
            if (inWater) {
                limb.tint = this.surface?.data.waterColor!;
            }
        }
    }

    updateFrozenState(dt: number) {
        const fadeDuration = 0.25;
        if (this.m_netData.m_frozen) {
            this.frozenTicker = fadeDuration;
        } else {
            this.frozenTicker -= dt;
            this.updateFrozenImage = true;
        }
        this.bodyEffectSprite.alpha = this.m_netData.m_frozen
            ? 1
            : math.remap(this.frozenTicker, 0, fadeDuration, 0, 1);
        this.bodyEffectSprite.visible = this.frozenTicker > 0;
    }

    addRecoil(amount: number, leftHand: boolean, rightHand: boolean) {
        if (leftHand) {
            this.gunRecoilL += amount;
        }
        if (rightHand) {
            this.gunRecoilR += amount;
        }
    }

    isUnderground(map: Map) {
        if (this.layer != 1) {
            return false;
        }
        const structures = map.m_structurePool.m_getPool();

        for (let i = 0; i < structures.length; i++) {
            const s = structures[i];
            if (s.layers.length >= 2) {
                const layer = s.layers[1];
                if (collider.intersectCircle(layer.collision, this.m_pos, this.m_rad)) {
                    return layer.underground;
                }
            }
        }
        return true;
    }
}

export class PlayerBarn {
    playerPool = new Pool(Player);
    frameActivePlayer: Player | null = null;
    playerInfo: Record<number, PlayerInfo & { nameTruncated: string; anonName: string }> =
        {};

    playerIds: number[] = [];
    teamInfo: Record<
        number,
        {
            teamId: number;
            playerIds: number[];
        }
    > = {};

    groupInfo: Record<
        number,
        {
            groupId: number;
            playerIds: number[];
        }
    > = {};

    playerStatus: Record<number, PlayerStatus> = {};
    anonPlayerNames = false;
    showClanTags = false;
    localPlayerId = 0;
    showDeveloperVitals = false;
    showSpectatorVitals = false;
    developerPlayerVitals: Record<number, DeveloperPlayerVitals> = {};

    updateDeveloperPlayerVitals(vitals: DeveloperPlayerVitals[]) {
        for (const value of vitals) {
            this.developerPlayerVitals[value.playerId] = value;
        }
    }

    m_update(
        dt: number,
        activeId: number,
        renderer: Renderer,
        particleBarn: ParticleBarn,
        camera: Camera,
        map: Map,
        lootBarn: LootBarn,
        arenaPrivate: boolean,
        inputBinds: InputBinds,
        touchShootHold: boolean,
        audioManager: AudioManager,
        ui2Manager: UiManager2,
        preventInput: boolean,
        displayingStats: boolean,
        isSpectating?: boolean,
        localInvisible?: boolean,
    ) {
        const players = this.playerPool.m_getPool();
        const playersById = new globalThis.Map<number, Player>();
        for (let i = 0; i < players.length; i++) {
            const p = players[i];
            if (p.active) playersById.set(p.__id, p);
        }
        this.frameActivePlayer = playersById.get(activeId) ?? null;
        const propDisguisePlayerIds = new Set<number>();
        const obstacles = map.m_obstaclePool.m_getPool();
        for (let i = 0; i < obstacles.length; i++) {
            const obstacle = obstacles[i];
            if (
                obstacle.active &&
                !obstacle.dead &&
                obstacle.isSkin &&
                obstacle.isPropDisguise
            ) {
                propDisguisePlayerIds.add(obstacle.skinPlayerId);
            }
        }
        const decals = map.decalBarn.decalPool.m_getPool();
        for (let i = 0; i < decals.length; i++) {
            const decal = decals[i];
            if (decal.active && !decal.dead && decal.isSkin && decal.isPropDisguise) {
                propDisguisePlayerIds.add(decal.skinPlayerId);
            }
        }
        const loots = lootBarn.lootPool.m_getPool();
        for (let i = 0; i < loots.length; i++) {
            const loot = loots[i];
            if (loot.active && !loot.dead && loot.isSkin && loot.isPropDisguise) {
                propDisguisePlayerIds.add(loot.skinPlayerId);
            }
        }

        for (let i = 0; i < players.length; i++) {
            const p = players[i];
            if (p.active) {
                p.localInvisiblePreview =
                    (Boolean(localInvisible) ||
                        p.m_netData.m_activeStreak === "streak_vanish") &&
                    !isSpectating &&
                    p.__id === activeId;
                p.propDisguiseActive = propDisguisePlayerIds.has(p.__id);
                p.m_update(
                    dt,
                    this,
                    map,
                    audioManager,
                    particleBarn,
                    inputBinds,
                    touchShootHold,
                    camera,
                    renderer,
                    ui2Manager,
                    activeId,
                    preventInput,
                    displayingStats,
                    isSpectating!,
                );
            }
        }
        this.frameActivePlayer = null;

        //
        // Update player status data
        //
        // @HACK: Set the local player data; the server will only
        // send status updates when not in solo-mode. We may also
        // have not yet received an update for ourselves yet, but
        // we always expect the local data to be available.
        const activeInfo = this.getPlayerInfo(activeId);
        const activePlayer = this.getPlayerById(activeId)!;

        this.setPlayerStatus(activeId, {
            pos: v2.copy(activePlayer.m_netData.m_pos),
            health: activePlayer.m_localData.m_health,
            disconnected: false,
            dead: activePlayer.m_netData.m_dead,
            downed: activePlayer.m_netData.m_downed,
            dir: activePlayer.m_netData.m_dir,
            role: activePlayer.m_netData.m_role,
            outfit: activePlayer.m_netData.m_outfit,
            visible: true,
        });

        const fullStatusMode = map.factionMode || arenaPrivate;
        const statusUpdateRate = getPlayerStatusUpdateRate(
            fullStatusMode,
            !!map.getMapDef().gameMode.amongUsMode,
        );
        const keys = Object.keys(this.playerStatus);
        for (let i = 0; i < keys.length; i++) {
            const status = this.playerStatus[keys[i] as unknown as number];
            const playerId = status.playerId!;
            const playerInfo = this.getPlayerInfo(playerId);

            const player = playersById.get(playerId);
            if (player) {
                // Update data with latest position if on screen
                status.posDelta = v2.length(v2.sub(player.m_netData.m_pos, status.pos));
                status.posTarget = v2.copy(player.m_netData.m_pos);
                status.posInterp = math.clamp(
                    status.posInterp! + dt * 0.2,
                    dt / statusUpdateRate,
                    1,
                );
                status.dead = player.m_netData.m_dead;
                status.downed = player.m_netData.m_downed;
            } else {
                status.posInterp = dt / statusUpdateRate;
            }

            // Interpolate position
            const move = v2.sub(status.posTarget!, status.pos);
            const moveLen = v2.length(move);
            const moveDir = moveLen > 0.0001 ? v2.div(move, moveLen) : v2.create(1, 0);
            const moveAmt = math.min(moveLen, status.posDelta! * status.posInterp);
            status.pos = v2.add(status.pos, v2.mul(moveDir, moveAmt));

            status.timeSinceVisible! += dt;
            status.timeSinceUpdate! += dt;

            const fade =
                !status.dead ||
                (playerInfo.teamId != activeInfo.teamId && status.role != "leader")
                    ? 0
                    : 0.6;

            status.minimapAlpha = status.visible
                ? math.smoothstep(status.timeSinceVisible!, 0, 0.1) *
                  math.lerp(math.smoothstep(status.timeSinceUpdate!, 2, 2.5), 1, fade)
                : 0;

            // @HACK: Fix issue in non-faction mode when spectating and swapping
            // between teams. We don't want the old player indicators to fade out
            // after moving to the new team
            if (!fullStatusMode && playerInfo.teamId != activeInfo.teamId) {
                status.minimapAlpha = 0;
            }
            status.minimapVisible = status.minimapAlpha > 0.01;
        }
    }

    m_render(
        camera: Camera,
        debug: DebugRenderOpts,
        activePlayer?: Player,
        limitedVisionRadius?: number,
    ) {
        const players = this.playerPool.m_getPool();
        for (let i = 0; i < players.length; i++) {
            const p = players[i];
            if (p.active) {
                let visionAlpha = 1;
                if (limitedVisionRadius && activePlayer && p !== activePlayer) {
                    const dx = p.m_visualPos.x - activePlayer.m_visualPos.x;
                    const dy = p.m_visualPos.y - activePlayer.m_visualPos.y;
                    const dist = Math.sqrt(dx * dx + dy * dy) - p.m_rad;
                    visionAlpha = math.clamp(
                        (limitedVisionRadius + amongUsVisionFadeDistance - dist) /
                            amongUsVisionFadeDistance,
                        0,
                        1,
                    );
                }
                p.render(camera, debug, visionAlpha);
            }
        }
    }

    getPlayerById(id: number) {
        const pool = this.playerPool.m_getPool();
        for (let i = 0; i < pool.length; i++) {
            const p = pool[i];
            if (p.active && p.__id === id) {
                return p;
            }
        }
        return null;
    }

    getFirstActivePlayer() {
        const pool = this.playerPool.m_getPool();
        for (let i = 0; i < pool.length; i++) {
            if (pool[i].active) return pool[i];
        }
        return null;
    }

    setPlayerInfo(info: PlayerInfo) {
        const existingInfo = this.playerInfo[info.playerId];
        this.playerInfo[info.playerId] = {
            playerId: info.playerId,
            teamId: info.teamId,
            groupId: info.groupId,
            name: info.name,
            clanName: info.clanName || "",
            clanTagColor: info.clanTagColor || "",
            amongUsRole: info.amongUsRole || "",
            nameTruncated: helpers.truncateString(
                info.name || "",
                "bold 16px arial",
                180,
            ),
            anonName: `Player${info.playerId - 2750}`,
            loadout: util.cloneDeep(info.loadout),
        };
        if (!existingInfo) {
            this.playerIds.push(info.playerId);
            this.playerIds.sort((a, b) => {
                return a - b;
            });
        }
    }

    deletePlayerInfo(id: number) {
        const idx = this.playerIds.indexOf(id);
        if (idx !== -1) {
            this.playerIds.splice(idx, 1);
        }
        delete this.playerInfo[id];
        delete this.playerStatus[id];
        delete this.developerPlayerVitals[id];
    }

    getPlayerInfo(id: number) {
        return (
            this.playerInfo[id] || {
                playerId: 0,
                groupId: 0,
                teamId: 0,
                name: "",
                clanName: "",
                clanTagColor: "",
                amongUsRole: "",
                nameTruncated: "",
                anonName: "",
                loadout: {},
            }
        );
    }

    recomputeTeamData() {
        this.teamInfo = {};
        this.groupInfo = {};

        const keys = Object.keys(this.playerInfo);
        for (let i = 0; i < keys.length; i++) {
            const playerInfo = this.playerInfo[keys[i] as unknown as number];
            const playerId = playerInfo.playerId;

            const teamId = playerInfo.teamId;
            this.teamInfo[teamId] = this.teamInfo[teamId] || {
                teamId,
                playerIds: [],
            };
            this.teamInfo[teamId].playerIds.push(playerId);

            const groupId = playerInfo.groupId;
            this.groupInfo[groupId] = this.groupInfo[groupId] || {
                groupId,
                playerIds: [],
            };
            this.groupInfo[groupId].playerIds.push(playerId);
        }

        const teams = Object.keys(this.teamInfo);
        for (let i = 0; i < teams.length; i++) {
            this.teamInfo[teams[i] as unknown as number].playerIds.sort((a, b) => {
                return a - b;
            });
        }

        const groups = Object.keys(this.groupInfo);
        for (let i = 0; i < groups.length; i++) {
            this.groupInfo[groups[i] as unknown as number].playerIds.sort((a, b) => {
                return a - b;
            });
        }
    }

    getTeamInfo(teamId: number) {
        return this.teamInfo[teamId];
    }

    getGroupInfo(groupId: number) {
        return this.groupInfo[groupId];
    }

    updatePlayerStatus(
        teamId: number,
        playerStatus: PlayerStatus[],
        factionMode: boolean,
    ) {
        // In factionMode, playerStatus refers to all playerIds in the game.
        // In all other modes, playerStatus refers to only playerIds in our team.
        const team = this.getTeamInfo(teamId);
        const playerIds = factionMode ? this.playerIds : team?.playerIds;
        if (!playerIds) return;

        if (playerIds.length != playerStatus.length) {
            errorLogManager.logError(
                `PlayerIds and playerStatus out of sync. OurLen: ${playerIds.length} MsgLen: ${playerStatus.length} FactionMode: ${factionMode}`,
            );
            return;
        }

        for (let i = 0; i < playerIds.length; i++) {
            const playerId = playerIds[i];
            const status = playerStatus[i];
            if (status.hasData) {
                this.setPlayerStatus(playerId, status);
            }
        }
    }

    setPlayerStatus(playerId: number, newStatus: Partial<PlayerStatus>) {
        const status = this.playerStatus[playerId] || {
            playerId,
            pos: v2.copy(newStatus.pos!),
            posTarget: v2.copy(newStatus.pos!),
            posDelta: v2.create(0, 0),
            health: 100,
            posInterp: 0,
            visible: false,
            dead: false,
            downed: false,
            dir: newStatus.dir ? v2.copy(newStatus.dir) : v2.create(1, 0),
            disconnected: false,
            role: "",
            outfit: newStatus.outfit || "",
            timeSinceUpdate: 0,
            timeSinceVisible: 0,
            minimapAlpha: 0,
            minimapVisible: false,
        };

        if (!status.minimapVisible) {
            status.pos = v2.copy(newStatus.pos!);
            if (!status.visible && newStatus.visible) {
                status.timeSinceVisible = 0;
            }
        }

        status.visible = newStatus.visible!;
        if (status.visible) {
            status.timeSinceUpdate = 0;
        }

        status.posTarget = v2.copy(newStatus.pos!);
        status.posDelta = v2.length(v2.sub(newStatus.pos!, status.pos));
        status.dead = newStatus.dead!;
        status.downed = newStatus.downed!;
        if (newStatus.dir) {
            status.dir = v2.copy(newStatus.dir);
        }
        status.role = newStatus.role!;
        if (newStatus.outfit !== undefined) {
            status.outfit = newStatus.outfit;
        }
        if (newStatus.health !== undefined) {
            status.health = newStatus.health;
        }
        if (newStatus.disconnected !== undefined) {
            status.disconnected = newStatus.disconnected;
        }
        this.playerStatus[playerId] = status;
    }

    getPlayerStatus(playerId: number) {
        return this.playerStatus[playerId];
    }

    updateGroupStatus(groupId: number, groupStatus: GroupStatus[]) {
        const info = this.getGroupInfo(groupId);
        if (!info) {
            return;
        }
        if (info.playerIds.length != groupStatus.length) {
            errorLogManager.logError("PlayerIds and groupStatus out of sync");
            return;
        }
        for (let i = 0; i < info.playerIds.length; i++) {
            const playerId = info.playerIds[i];
            const playerStatus = groupStatus[i];

            // Stash groupStatus values into playerStatus
            const status = this.getPlayerStatus(playerId);
            if (status) {
                status.health = playerStatus.health;
                status.disconnected = playerStatus.disconnected;
            }
        }
    }

    getGroupColor(playerId: number) {
        const playerInfo = this.getPlayerInfo(playerId);
        const group = this.getGroupInfo(playerInfo.groupId);
        const groupIdx = group ? group.playerIds.indexOf(playerId) : 0;
        if (groupIdx >= 0 && groupIdx < GameConfig.groupColors.length) {
            return GameConfig.groupColors[groupIdx];
        }
        return 0xffffff;
    }

    getTeamColor(teamId: number) {
        const teamIdx = teamId - 1;
        if (teamIdx >= 0 && teamIdx < GameConfig.teamColors.length) {
            return GameConfig.teamColors[teamIdx];
        }

        // Player team IDs are serialized as uint8. Multiplying by 137 permutes
        // all 255 hue slots, so every non-faction team gets a stable unique
        // color while faction teams retain their familiar red and blue.
        const hue = (((teamIdx * 137) % 255) + 255) % 255;
        return util.rgbToInt(util.hsvToRgb(hue / 255, 0.72, 1));
    }

    getPlayerName(
        playerId: number,
        activePlayerId: number,
        truncateForKillfeed: boolean,
    ) {
        const info = this.getPlayerInfo(playerId);
        if (!info) {
            return "";
        }
        let name = truncateForKillfeed ? info.nameTruncated : info.name;

        // Anonymize player name if they aren't in the active player's group
        if (
            this.anonPlayerNames &&
            this.getPlayerInfo(activePlayerId).groupId != info.groupId
        ) {
            name = info.anonName;
        }

        if (info.clanName) {
            name = `[${info.clanName}] ${name}`;
            if (truncateForKillfeed) {
                name = helpers.truncateString(name, "bold 16px arial", 180);
            }
        }
        return name;
    }

    getPlayerNameHtml(
        playerId: number,
        activePlayerId: number,
        truncateForKillfeed: boolean,
    ) {
        const info = this.getPlayerInfo(playerId);
        if (!info) {
            return "";
        }
        const sameGroup = this.getPlayerInfo(activePlayerId).groupId == info.groupId;
        const baseName =
            this.anonPlayerNames && !sameGroup
                ? info.anonName
                : truncateForKillfeed
                  ? info.nameTruncated
                  : info.name;

        if (!info.clanName) {
            return helpers.htmlEscape(baseName);
        }

        return `${helpers.getClanTagHtml(info.clanName, info.clanTagColor)} ${helpers.htmlEscape(baseName)}`;
    }

    addDeathEffect(
        targetId: number,
        killerId: number,
        audioManager: AudioManager,
        particleBarn: ParticleBarn,
        renderer: Renderer,
    ) {
        const target = this.getPlayerById(targetId);
        const killer = this.getPlayerById(killerId);
        const targetInfo = this.getPlayerInfo(targetId);

        if (target) {
            audioManager.playGroup("player_bullet_hit", {
                soundPos: target.m_pos,
                layer: target.layer,
                muffled: true,
            });
        }

        if (target && killer?.m_hasPerk("turkey_shoot")) {
            audioManager.playGroup("cluck", {
                soundPos: target.m_pos,
                layer: target.layer,
                muffled: true,
            });
            audioManager.playSound("feather_01", {
                channel: "sfx",
                soundPos: target.m_pos,
                layer: target.layer,
                muffled: true,
            });
            const numParticles = Math.floor(util.random(30, 35));
            for (let i = 0; i < numParticles; i++) {
                const vel = v2.mul(v2.randomUnit(), util.random(5, 15));
                particleBarn.addParticle(
                    "turkeyFeathersDeath",
                    target.layer,
                    target.m_pos,
                    vel,
                );
            }
        } else if (target && killer?.m_hasPerk("cupid")) {
            const numParticles = Math.floor(util.random(30, 35));
            for (let i = 0; i < numParticles; i++) {
                const vel = v2.mul(v2.randomUnit(), util.random(5, 15));
                particleBarn.addParticle("cupidDeath", target.layer, target.m_pos, vel);
            }
        } else if (target) {
            // Get death effect from player's loadout
            const deathEffectType = targetInfo?.loadout?.death_effect || "death_basic";
            const deathEffectDef = GameObjectDefs[deathEffectType] as
                | DeathEffectDef
                | undefined;
            if (
                deathEffectDef &&
                deathEffectDef.isParticle === false &&
                deathEffectDef.sprites &&
                deathEffectDef.sprites.length > 0
            ) {
                const textures: PIXI.Texture[] = [];
                for (let i = 0; i < deathEffectDef.sprites.length; i++) {
                    const texture = PIXI.Texture.from(deathEffectDef.sprites[i]);
                    textures.push(texture);
                }
                target.deathEffectSprite.textures = textures;
                target.deathEffectContainer.position.set(
                    target.container.position.x,
                    target.container.position.y,
                );
                target.deathEffectContainer.addChild(target.deathEffectSprite);

                target.deathEffectSprite.anchor.set(0.5, 0.5);
                target.deathEffectSprite.scale.set(
                    deathEffectDef.animationScale ?? 1.0,
                    deathEffectDef.animationScale ?? 1.0,
                );
                target.deathEffectSprite.animationSpeed =
                    deathEffectDef.animationSpeed ?? 0.15;
                target.deathEffectSprite.loop = false;

                target.deathEffectSprite.position.set(0, 0);
                target.deathEffectSprite.visible = true;
                target.deathEffectSprite.gotoAndPlay(0);

                renderer.addPIXIObj(
                    target.deathEffectContainer,
                    target.renderLayer,
                    target.renderZOrd,
                    target.renderZIdx,
                );

                target.deathEffectSprite.onComplete = () => {
                    target.deathEffectSprite.visible = false;
                };
            } else {
                // Check if this is a "no effect" death (particleCount === 0)
                if (deathEffectDef?.particleCount === 0) {
                    return;
                }

                const particleType = deathEffectDef?.particle ?? "deathSplash";
                const minParticles = deathEffectDef?.minParticles ?? 30;
                const maxParticles = deathEffectDef?.maxParticles ?? 35;

                const numParticles = Math.floor(util.random(minParticles, maxParticles));
                for (let i = 0; i < numParticles; i++) {
                    const vel = v2.mul(v2.randomUnit(), util.random(5, 15));
                    particleBarn.addParticle(
                        particleType,
                        target.layer,
                        target.m_pos,
                        vel,
                    );
                }
            }
        }
    }
}
