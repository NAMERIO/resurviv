import $ from "jquery";
import * as PIXI from "pixi.js-legacy";
import {
    DeadlyTrailsColors,
    DeadlyTrailsConfig,
    DeadlyTrailsPhase,
} from "../../../shared/deathmatch/deadlyTrails";
import { GunGameWeapons } from "../../../shared/deathmatch/gunGame";
import { getSelectedPerk, selectablePerks } from "../../../shared/deathmatch/perks";
import type { AmongUsTaskId } from "../../../shared/defs/amongUsTaskDefs";
import { GameObjectDefs } from "../../../shared/defs/gameObjectDefs";
import { PingDefs } from "../../../shared/defs/gameObjects/pingDefs";
import { type RoleDef, RoleDefs } from "../../../shared/defs/gameObjects/roleDefs";
import type { MapDef } from "../../../shared/defs/mapDefs";
import { MapObjectDefs } from "../../../shared/defs/mapObjectDefs";
import type { ObstacleDef } from "../../../shared/defs/mapObjectsTyping";
import { isBotDuelMiniGame } from "../../../shared/defs/miniGame";
import { NpcDefs } from "../../../shared/defs/npcDefs";
import { Action, GameConfig, GasMode, TeamMode } from "../../../shared/gameConfig";
import {
    CaptureTheFlagFlagStatus,
    type CaptureTheFlagMsg,
} from "../../../shared/net/captureTheFlagMsg";
import type { ColorTilesMsg } from "../../../shared/net/colorTilesMsg";
import type { DeadlyTrailsMsg } from "../../../shared/net/deadlyTrailsMsg";
import type { DeathmatchRoundMsg } from "../../../shared/net/deathmatchRoundMsg";
import type { LeaderboardMsg } from "../../../shared/net/leaderboardMsg";
import {
    type BedWarMsg,
    type DominationMsg,
    type KingOfTheHillMsg,
    KingOfTheHillPhase,
    type PlantTheBombMsg,
    PlantTheBombPhase,
    PlantTheBombState,
} from "../../../shared/net/net";
import type { PlayerStatsMsg } from "../../../shared/net/playerStatsMsg";
import type { MapIndicator, PlayerStatus } from "../../../shared/net/updateMsg";
import type { ZoneDeathmatchMsg } from "../../../shared/net/zoneDeathmatchMsg";
import { coldet } from "../../../shared/utils/coldet";
import { math } from "../../../shared/utils/math";
import { type Vec2, v2 } from "../../../shared/utils/v2";
import type { AudioManager } from "../audioManager";
import type { Camera } from "../camera";
import { device } from "../device";
import type { Game } from "../game";
import { type Gas, GasRenderer, GasSafeZoneRenderer } from "../gas";
import { helpers } from "../helpers";
import type { InputBinds, InputBindUi } from "./../inputBinds";
import type { SoundHandle } from "../lib/createJS";
import type { Map } from "../map";
import type { DeadlyTrailsRenderer } from "../objects/deadlyTrails";
import { MapIndicatorBarn } from "../objects/mapIndicator";
import { type MapSprite, MapSpriteBarn } from "../objects/mapSprite";
import { setCaptureTheFlagTimerState } from "../objects/obstacle";
import type { ParticleBarn } from "../objects/particles";
import type { PlaneBarn } from "../objects/plane";
import type { Player, PlayerBarn } from "../objects/player";
import type { Renderer } from "../renderer";
import { SDK } from "../sdk/sdk";
import type { Localization } from "./localization";
import { createMapScores } from "./mapScores";
import { PieTimer } from "./pieTimer";
import type { Touch } from "./touch";
import type { UiManager2 } from "./ui2";
import { VehicleHud } from "./vehicleHud";

function humanizeTime(time: number) {
    const hours = Math.floor(time / 3600);
    const minutes = Math.floor(time / 60) % 60;
    const seconds = Math.floor(time) % 60;
    let timeText = "";
    if (hours > 0) {
        timeText += `${hours}h `;
    }
    if (hours > 0 || minutes > 0) {
        timeText += `${minutes}m `;
    }
    return (timeText += `${seconds}s`);
}

function formatClockTime(time: number) {
    const clamped = math.max(0, Math.ceil(time));
    const minutes = Math.floor(clamped / 60);
    const seconds = clamped % 60;
    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function Interpolate(start: number, end: number, steps: number, count: number) {
    const f = start + ((end - start) / steps) * count;
    return Math.floor(f);
}

class Color {
    constructor(
        public r: number,
        public g: number,
        public b: number,
    ) {}

    getColors() {
        return {
            r: this.r,
            g: this.g,
            b: this.b,
        };
    }
}

interface ContainerWithMask extends PIXI.Container {
    mask: PIXI.Graphics;
}

type PrevStatus = Pick<PlayerStatus, "downed" | "dead" | "disconnected" | "role">;
type ScrubberEvent = { kind: "down" } | { kind: "input"; value: number } | { kind: "up" };

export type EventMarker = {
    progress: number;
    value: number;
    icon: string;
    backgroundColor: string;
};
type CaptureTheFlagZone = {
    teamId: 0 | 1 | 2;
    status: CaptureTheFlagFlagStatus;
    pos: Vec2;
    locked?: boolean;
    inactive?: boolean;
    label?: string;
    progress?: number;
    captureDuration?: number;
    contested?: boolean;
    resetting?: boolean;
    capturingTeamId?: 0 | 1 | 2;
};
type CaptureTheFlagScoreState = {
    redScore: number;
    blueScore: number;
    scoreLimit: number;
    matchTimeLeft: number;
    totalMatchTimeLeft?: number;
    redAlive?: boolean;
    blueAlive?: boolean;
    receivedAt: number;
    roundNumber?: number;
    attackerTeamId?: 1 | 2;
    plantPhase?: PlantTheBombPhase;
    bombState?: PlantTheBombState;
    bombPos?: Vec2;
    bombCarrierId?: number;
    activeSite?: 0 | 1 | 2;
};
interface RoundPointsState {
    totalGames: number;
    roundNumber: number;
    aliveCount: number;
    roundOver: boolean;
    matchOver: boolean;
    nextRoundIn: number;
    roundWinner: string;
    matchWinner: string;
    standings: { name: string; points: number; color?: number }[];
}

export class UiManager {
    readonly mapScores = createMapScores();
    m_pieTimer = new PieTimer();
    zoneDeathmatchState: ZoneDeathmatchMsg | null = null;
    colorTilesState: ColorTilesMsg | null = null;
    deadlyTrailsState: DeadlyTrailsMsg | null = null;
    vehicleHud = new VehicleHud();
    gameElem = $("#ui-game");
    statsMain = $("#ui-stats");
    statsElem = $("#ui-stats-bg");
    statsContentsContainer = $("#ui-stats-contents");
    statsContents = $("#ui-stats-contents-inner");
    statsHeader = $("#ui-stats-header");
    statsInfoBox = $("#ui-stats-info-box");
    statsOptions = $("#ui-stats-options");
    statsAds = $(".ui-stats-ad-container");
    statsLogo = $("#ui-stats-logo");
    escMenuElem = $("#ui-game-menu");
    escMenuDisplayed = false;
    roleMenuElemWrapper = $("#ui-role-menu-wrapper");
    roleMenuElem = $("#ui-role-menu");
    roleMenuFooterEnterElem = $("#ui-role-footer-enter");
    roleMenuFooterHtml = "";
    roleMenuActive = false;
    perkMenuMode = false;
    roleMenuDisplayed = false;
    roleMenuTicker = 0;
    roleDisplayed = "";
    roleSelected = "";
    roleMenuConfirm = $("#ui-role-footer-enter");

    roleMenuInst: SoundHandle | null = null;
    topLeft = $("#ui-top-left");
    waitingForPlayers = true;
    waitingText = $("#ui-waiting-text");
    spectating = false;
    prevSpectatorCount = 0;
    spectatorCount = 0;
    spectatorCounterDisplayed = false;
    spectatorCounterContainer = $("#ui-spec-counter");
    spectatorCounter = $("#ui-spec-counter-number");
    spectateMode = $(".ui-spectate-mode");
    spectatedPlayerText = $("#ui-spectate-text");
    spectatedPlayerName = "";
    spectatedPlayerId = 0;
    spectateModeStats = $("#ui-spectate-stats");
    spectateModeStatsData = $("#ui-spectate-stats-data");
    spectateOptionsWrapper = $("#ui-spectate-options-wrapper");
    rightCenter = $("#ui-right-center");
    leaderboardAlive = $("#ui-leaderboard-alive");
    playersAlive = $(".js-ui-players-alive");
    leaderboardAliveFaction = $("#ui-leaderboard-alive-faction");
    playersAliveRed = $(".js-ui-players-alive-red");
    playersAliveBlue = $(".js-ui-players-alive-blue");
    playersAliveRedCounter = 0;
    playersAliveBlueCounter = 0;
    playerKills = $(".js-ui-player-kills");
    announcement = $("#ui-announcement");
    announcementFadeTimeout = 0;
    killLeaderName = $("#ui-kill-leader-name");
    killLeaderCount = $("#ui-kill-leader-count");
    mapContainer = $("#ui-map-container");
    mapContainerBottom = 52;
    mapInfo = $("#ui-map-info");
    mapInfoBottom = 218;
    gasState = {} as {
        mode: number;
        time: number;
    };

    gasIcon = $("#ui-gas-icon");
    gasTimer = $("#ui-gas-timer");
    mapMinimizeButton = $("#ui-map-minimize");
    menuDisplayButton = $("#ui-menu-display");
    bottomCenterRight = $("#ui-bottom-center-right");

    actionSeq = -1;
    displayMapDirty = false;
    displayMapClear = false;

    // In-game menu
    gameTabs = $(".ui-game-tab");
    gameTabBtns = $(".btn-game-tab-select");
    gameKeybindBtns = $(".btn-keybind-desc");
    currentGameTab = "settings";

    onTouchScreen!: (e: any) => void;

    bigmap = $("#big-map");
    bigmapCollision = $("#big-map-collision");
    bigmapClose = $("#big-map-close");
    moveStyleButton = $("#btn-game-move-style");
    aimLineButton = $("#btn-game-aim-line");
    aimStyleButton = $("#btn-game-aim-style");

    fullScreenButton = $("#btn-game-fullscreen");
    resumeButton = $("#btn-game-resume");

    specStatsButton = $("#btn-spectate-view-stats");
    specBegin = false;
    specTargetId = 0;
    specNext = false;
    specPrev = false;
    specNextButton = $("#btn-spectate-next-player");
    specPrevButton = $("#btn-spectate-prev-player");
    specFreeCamera = false;
    specFreeCameraButton = $("#btn-spectate-free-camera");
    specFreeCameraUnderground = false;
    specFreeCameraLayerButton = $("#btn-spectate-free-camera-layer");
    specFreeCameraButtonVisible: boolean | null = null;
    specFreeCameraLabelKey = "";
    specFreeCameraLayerVisible: boolean | null = null;
    specFreeCameraLayerLabelKey = "";

    replayInputs = {
        markerClicked: undefined as number | undefined,
        scrubberEvents: [] as ScrubberEvent[],
        playback: false,
        seekForward: false,
        seekBackward: false,
        toFreecam: false,
        copyLink: false,
        download: false,
        cyclePlaybackSpeed: false,
    };
    replayElements = {
        track: $("#ui-replay-track"),
        scrubber: $("#replay-scrubber"),
        timeLabel: { elapsed: $("#replay-elapsed"), total: $("#replay-total") },
        playbackButton: $("#btn-replay-playback"),
        seekForwardButton: $("#btn-replay-seek-forward"),
        seekBackwardButton: $("#btn-replay-seek-backward"),
        toFreecamButton: $("#btn-replay-to-freecam"),
        copyLinkButton: $("#btn-replay-copy-link"),
        downloadButton: $("#btn-replay-download"),
        cyclePlaybackSpeedButton: $("#btn-replay-cycle-playback-speed"),
    };
    // The markup originates near the start-menu modals, but that entire wrapper is
    // hidden while playing. Move replay controls into the visible game overlay.
    replayMenu = $("#ui-replay-menu-wrapper").appendTo("#game-area-wrapper");
    replayMenuDisplayed = false;

    // Touch specific buttons
    interactionElems = $("#ui-interaction-press, #ui-interaction");
    interactionTouched = false;

    reloadElems = $("#ui-current-clip, #ui-remaining-ammo, #ui-reload-button-container");

    reloadTouched = false;

    // Faction flair display
    flairElems = $(".ui-health-flair");
    flairId = 0;

    // Health bar values
    healthRed = new Color(255, 0, 0);
    healthDarkpink = new Color(255, 45, 45);
    healthLightpink = new Color(255, 112, 112);
    healthWhite = new Color(255, 255, 255);
    healthGrey = new Color(179, 179, 179);

    // Store minimap hidden
    minimapDisplayed = true;

    // Store UI visiblity mode
    visibilityMode = 0;
    hudVisible = true;

    gasRenderer!: GasRenderer;
    gasSafeZoneRenderer = new GasSafeZoneRenderer();
    sentAdStatus = false;
    frame = 0;
    weapsDirty = false;
    weapSwitches = $("#ui-weapon-id-1, #ui-weapon-id-2");
    weapNoSwitches = $("#ui-weapon-id-3, #ui-weapon-id-4");
    weapDraggedId = 0;
    swapWeapSlots = false;
    weapDraggedDiv: JQuery<HTMLElement> | null = null;
    weapDragging = false;
    weapDropped = false;

    mapSpriteBarn = new MapSpriteBarn();
    mapIndicatorBarn!: MapIndicatorBarn;
    playerMapSprites: MapSprite[] = [];
    playerPingSprites = {} as Record<number, MapSprite[]>;
    amongUsTaskMapMarkers = new globalThis.Map<string, MapSprite>();
    captureTheFlagZoneOverlay = new PIXI.Graphics();
    captureTheFlagZoneIndicatorOverlay = new PIXI.Container();
    private captureTheFlagZones: CaptureTheFlagZone[] = [];
    private captureTheFlagScoreState: CaptureTheFlagScoreState | undefined;
    private captureTheFlagLastTimeText = "";
    private captureTheFlagMode = false;
    private kingOfTheHillMode = false;
    private dominationMode = false;
    private bedWarMode = false;
    private plantTheBombMode = false;
    private kingOfTheHillLocked = false;
    private captureTheFlagZoneLabels = [
        this.createCaptureTheFlagZoneLabel(),
        this.createCaptureTheFlagZoneLabel(),
        this.createCaptureTheFlagZoneLabel(),
    ];
    private captureTheFlagZoneFlagSprites = [
        this.createCaptureTheFlagZoneFlagSprite(),
        this.createCaptureTheFlagZoneFlagSprite(),
        this.createCaptureTheFlagZoneFlagSprite(),
    ];
    private captureTheFlagMapFlagSprites = [
        this.createCaptureTheFlagZoneFlagSprite(),
        this.createCaptureTheFlagZoneFlagSprite(),
        this.createCaptureTheFlagZoneFlagSprite(),
    ];
    captureTheFlagScoreboard = $("#ui-ctf-scoreboard");
    captureTheFlagTime = $("#ui-ctf-time");
    captureTheFlagMatchTime = $("#ui-ctf-match-time");
    captureTheFlagScoreGoal = $("#ui-ctf-score-goal");
    captureTheFlagRedScore = $("#ui-ctf-red-score");
    captureTheFlagBlueScore = $("#ui-ctf-blue-score");
    captureTheFlagRedTeamName = $(".ui-ctf-red .ui-ctf-team-name");
    captureTheFlagBlueTeamName = $(".ui-ctf-blue .ui-ctf-team-name");
    captureTheFlagRedProgress = $("#ui-ctf-red-progress");
    captureTheFlagBlueProgress = $("#ui-ctf-blue-progress");
    container = new PIXI.Container() as ContainerWithMask;

    resetWeapSlotStyling!: () => void;
    display: {
        gas: PIXI.DisplayObject;
        gasSafeZone: PIXI.Container;
        airstrikeZones: PIXI.Container;
        captureTheFlagMapZones: PIXI.Graphics;
        deadlyTrailsZone: PIXI.Graphics;
        mapSprites: PIXI.Container;
        teammates: PIXI.Container;
        player: PIXI.Container;
        border: PIXI.Graphics;
    };

    mapSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
    bigmapDisplayed = false;
    screenScaleFactor = 1;
    minimapPos!: Vec2;

    dead = false;

    // Audio
    muteButton = $("#ui-mute-ingame");
    muteButtonImage!: JQuery<HTMLImageElement>;
    muteOffImg = "audio-off.img";
    muteOnImg = "audio-on.img";

    displayingStats = false;
    teamMemberHealthBarWidth!: number;
    hideTeamStatus = false;

    teamMemberHeight = 48;
    groupPlayerCount = 0;
    spectateOptionsTop = -1;
    teamSelectors: Array<{
        teamNameHtml: string;
        groupId: JQuery<HTMLElement>;
        groupIdDisplayed: boolean;
        teamName: JQuery<HTMLElement>;
        teamIcon: JQuery<HTMLElement>;
        teamStatus: JQuery<HTMLElement>;
        teamHealthInner: JQuery<HTMLElement>;
        teamColor: JQuery<HTMLElement>;
        playerId: number;
        prevHealth: number;
        prevStatus: PrevStatus;
        indicators: Record<
            string,
            {
                elem: JQuery<HTMLElement>;
                displayed: boolean;
                displayAll?: boolean;
                cssKey?: string;
            }
        >;
    }> = [];

    displayOldMapSprites = false;

    constructor(
        public game: Game,
        public audioManager: AudioManager,
        public particleBarn: ParticleBarn,
        public planeBarn: PlaneBarn,
        public localization: Localization,
        public canvasMode: boolean,
        public touch: Touch,
        public inputBinds: InputBinds,
        public inputBindUi: InputBindUi,
    ) {
        this.game = game;
        this.particleBarn = particleBarn;
        this.localization = localization;
        this.touch = touch;
        this.inputBinds = inputBinds;
        this.inputBindUi = inputBindUi;
        for (let i = 0; i < this.captureTheFlagZoneLabels.length; i++) {
            this.captureTheFlagZoneIndicatorOverlay.addChild(
                this.captureTheFlagZoneLabels[i],
            );
            this.captureTheFlagZoneIndicatorOverlay.addChild(
                this.captureTheFlagZoneFlagSprites[i],
            );
        }

        this.roleMenuConfirm.on("click", (e) => {
            e.stopPropagation();
            this.roleSelected = this.roleDisplayed;
            this.setRoleMenuActive(false);
        });

        $("#ui-map-wrapper").css("display", "block");
        $("#ui-team").css("display", "block");

        $(".ui-map-expand").on("mousedown", (e) => {
            e.stopPropagation();
        });
        $(".ui-map-expand").on("click", (_e) => {
            if (device.touch) {
                if (!this.bigmapDisplayed) {
                    this.displayMapLarge();
                }
            } else if (device.uiLayout == device.UiLayout.Lg) {
                this.displayMapLarge(this.bigmapDisplayed);
            }
        });
        $("#ui-map-minimize").on("mousedown", (e) => {
            e.stopPropagation();
        });
        $("#ui-map-minimize").on("click", (e) => {
            e.stopPropagation();
            this.toggleMiniMap();
        });
        $("#ui-menu-display").on("click", (e) => {
            e.stopPropagation();
            this.toggleEscMenu();
        });

        this.moveStyleButton.on("touchstart", () => {
            touch.toggleMoveStyle();
        });
        this.aimStyleButton.on("touchstart", () => {
            touch.toggleAimStyle();
        });
        this.aimLineButton.on("touchstart", () => {
            touch.toggleAimLine();
        });
        $("#btn-game-controller-aim-guide").on("click", () => {
            touch.toggleControllerAimGuide();
        });
        this.onTouchScreen = (e: Event) => {
            if ((e.target as HTMLElement)?.id == "cvs") {
                this.toggleEscMenu(true);
            }
        };
        $(document).on("touchstart", this.onTouchScreen);
        this.bigmapClose = $("#big-map-close");
        this.bigmapClose.on("touchend", (e) => {
            e.stopPropagation();
            this.displayMapLarge(true);
        });
        this.bigmapClose.on("mousedown", (e) => {
            e.stopPropagation();
        });
        this.bigmapClose.on("click", (e) => {
            e.stopPropagation();
            this.displayMapLarge(true);
        });

        this.gameTabBtns.on("click", (e) => {
            this.setCurrentGameTab($(e.target).data("tab"));
        });
        this.setCurrentGameTab(this.currentGameTab);

        this.fullScreenButton.on("mousedown", (e) => {
            e.stopPropagation();
        });
        this.fullScreenButton.on("click", () => {
            helpers.toggleFullScreen();
            this.toggleEscMenu();
        });

        // Display full screen
        $("#btn-game-fullscreen").css("display", SDK.isAnySDK ? "none" : "block");

        this.resumeButton.on("mousedown", (e) => {
            e.stopPropagation();
        });
        this.resumeButton.on("click", () => {
            this.toggleEscMenu();
        });
        if (device.touch) {
            this.resumeButton.css("display", "none");
        }
        $("#btn-spectate-quit").on("click", () => {
            this.quitGame();
        });
        $("#btn-game-quit").on("mousedown", (e) => {
            e.stopPropagation();
        });
        $("#btn-game-quit").on("click", () => {
            this.game.m_updatePass = true;
            this.game.m_updatePassDelay = 1;
            this.quitGame();
        });
        this.specStatsButton.on("click", () => {
            this.toggleLocalStats();
        });

        this.specNextButton.on("click", () => {
            this.setFreeCamera(false);
            this.specNext = true;
        });
        this.specPrevButton.on("click", () => {
            this.setFreeCamera(false);
            this.specPrev = true;
        });
        this.specFreeCameraButton.on("click", () => {
            this.setFreeCamera(!this.specFreeCamera);
        });
        this.specFreeCameraLayerButton.on("click", () => {
            this.setFreeCameraUnderground(!this.specFreeCameraUnderground);
        });

        // Touch specific buttons
        this.interactionElems.css("pointer-events", "auto");
        this.interactionElems.on("touchstart", (e) => {
            e.stopPropagation();
            this.interactionTouched = true;
        });

        this.reloadElems.css("pointer-events", "auto");
        this.reloadElems.on("touchstart", (e) => {
            e.stopPropagation();
            this.reloadTouched = true;
        });

        this.gasRenderer = new GasRenderer(canvasMode, 0x000000);

        this.resetWeapSlotStyling = () => {
            if (this.weapDraggedDiv) {
                this.weapSwitches.css({
                    left: "",
                    top: "",
                });
                $("#ui-game").css({
                    "pointer-events": "",
                });
            }
            this.weapDraggedDiv = null;
            this.weapDragging = false;
            this.weapDropped = false;
            if (this.weapSwitches.hasClass("ui-weapon-dragged")) {
                this.weapSwitches.removeClass("ui-weapon-dragged");
            }
            if (!this.weapNoSwitches.hasClass("ui-outline-hover")) {
                this.weapNoSwitches.addClass("ui-outline-hover");
            }
        };
        if (!device.touch) {
            this.weapSwitches.on("mousedown", (e) => {
                const elem = e.currentTarget;
                if (e.button == 0) {
                    this.weapDraggedDiv = $(elem);
                    this.weapDraggedId = $(elem).data("slot");
                }
            });
            $("#ui-game").on("mousemove", (e) => {
                if (this.weapDraggedDiv && !this.weapDropped) {
                    if (this.weapDragging) {
                        this.weapDraggedDiv.css({
                            left: e.pageX - 80,
                            top: e.pageY - 30,
                        });
                        this.weapDraggedDiv.addClass("ui-weapon-dragged");
                    } else {
                        $("#ui-game").css({
                            "pointer-events": "initial",
                        });
                        this.weapNoSwitches.removeClass("ui-outline-hover");
                        this.weapDragging = true;
                    }
                }
            });
            $("#ui-game, #ui-weapon-id-1, #ui-weapon-id-2").on("mouseup", (e) => {
                if (e.button == 0 && this.weapDraggedDiv != null) {
                    this.weapSwitches.each(() => {
                        const id = $(e.currentTarget).data("slot");
                        if ($(e.currentTarget).is(":hover") && this.weapDraggedId != id) {
                            this.swapWeapSlots = true;
                            this.weapDropped = true;
                        }
                    });
                    if (!this.swapWeapSlots) {
                        this.resetWeapSlotStyling();
                    }
                }
            });
        }
        this.mapIndicatorBarn = new MapIndicatorBarn(this.mapSpriteBarn);

        this.container.mask = new PIXI.Graphics();

        this.display = {
            gas: this.gasRenderer.display!,
            gasSafeZone: this.gasSafeZoneRenderer.display,
            airstrikeZones: planeBarn.airstrikeZoneContainer,
            captureTheFlagMapZones: new PIXI.Graphics(),
            deadlyTrailsZone: new PIXI.Graphics(),
            mapSprites: this.mapSpriteBarn.container,
            teammates: new PIXI.Container(),
            player: new PIXI.Container(),
            border: new PIXI.Graphics(),
        };

        this.mapSprite.anchor = new PIXI.Point(0.5, 0.5) as PIXI.ObservablePoint;
        this.container.addChild(this.mapSprite);
        this.container.addChild(this.display.captureTheFlagMapZones);
        this.container.addChild(this.display.deadlyTrailsZone);
        this.container.addChild(this.display.gas);
        this.container.addChild(this.display.gasSafeZone);
        this.container.addChild(this.display.airstrikeZones);
        this.container.addChild(this.display.mapSprites);
        this.container.addChild(this.display.teammates);
        this.container.addChild(this.display.player);
        this.container.addChild(this.display.border);
        for (let i = 0; i < this.captureTheFlagMapFlagSprites.length; i++) {
            this.display.captureTheFlagMapZones.addChild(
                this.captureTheFlagMapFlagSprites[i],
            );
        }

        const minimapMargin = this.getMinimapMargin();
        const minimapSize = this.getMinimapSize();
        this.minimapPos = v2.create(
            minimapMargin + minimapSize / 2,
            game.m_camera.m_screenHeight - minimapSize / 2 - minimapMargin,
        );

        // Audio
        this.muteButtonImage = this.muteButton.find("img");
        const muteAudio = this.audioManager.mute;
        this.muteButtonImage.attr("src", muteAudio ? this.muteOffImg : this.muteOnImg);
        this.muteButton.on("mousedown", (e) => {
            e.stopPropagation();
        });

        this.muteButton.on("click", (_e) => {
            let muteAudio = this.audioManager.muteToggle();
            this.muteButtonImage.attr(
                "src",
                muteAudio ? this.muteOffImg : this.muteOnImg,
            );
            // @ts-expect-error why assing it to null?
            muteAudio = null;
        });
        this.teamMemberHealthBarWidth = parseInt(
            $(".ui-team-member-health").find(".ui-bar-inner").css("width"),
        );

        for (let i = 0; i < 4; i++) {
            const parent = this.topLeft;
            const slotIdx = i;
            this.teamSelectors.push({
                teamNameHtml: "",
                groupId: $(parent).find(`[data-id=${slotIdx}]`),
                groupIdDisplayed: false,
                teamName: $(parent)
                    .find(`[data-id=${slotIdx}]`)
                    .find(".ui-team-member-name"),
                teamIcon: $(parent)
                    .find(`[data-id=${slotIdx}]`)
                    .find(".ui-team-member-icon"),
                teamStatus: $(parent)
                    .find(`[data-id=${slotIdx}]`)
                    .find(".ui-team-member-status"),
                teamHealthInner: $(parent)
                    .find(`[data-id=${slotIdx}]`)
                    .find(".ui-health-actual"),
                teamColor: $(parent)
                    .find(`[data-id=${slotIdx}]`)
                    .find(".ui-team-member-color"),
                playerId: 0,
                prevHealth: 0,
                prevStatus: {
                    disconnected: false,
                    dead: false,
                    downed: false,
                    role: "",
                },
                indicators: {
                    main: {
                        elem: $("#ui-team-indicators").find(
                            `.ui-indicator-main[data-id=${slotIdx}]`,
                        ),
                        displayed: false,
                    },
                },
            });
        }
        this.bindReplayControls();
        this.init();
    }

    private bindReplayControls() {
        this.replayElements.scrubber.on("keydown", (event) => event.preventDefault());
        this.replayElements.scrubber.on("input", (event) => {
            this.replayInputs.scrubberEvents.push({
                kind: "input",
                value: Number((event.target as HTMLInputElement).value),
            });
        });
        this.replayElements.scrubber.on("pointerdown", () => {
            this.replayInputs.scrubberEvents.push({ kind: "down" });
        });
        this.replayElements.scrubber.on("pointerup", () => {
            this.replayInputs.scrubberEvents.push({ kind: "up" });
        });
        this.replayElements.playbackButton.on("click", () => {
            this.replayInputs.playback = true;
        });
        this.replayElements.seekForwardButton.on("click", () => {
            this.replayInputs.seekForward = true;
        });
        this.replayElements.seekBackwardButton.on("click", () => {
            this.replayInputs.seekBackward = true;
        });
        this.replayElements.toFreecamButton.on("click", () => {
            this.replayInputs.toFreecam = true;
        });
        this.replayElements.copyLinkButton.on("click", () => {
            this.replayInputs.copyLink = true;
        });
        this.replayElements.downloadButton.on("click", () => {
            this.replayInputs.download = true;
        });
        this.replayElements.cyclePlaybackSpeedButton.on("click", () => {
            this.replayInputs.cyclePlaybackSpeed = true;
        });
    }

    m_free() {
        this.mapScores.destroy();
        this.gasRenderer.free();
        this.clearAmongUsTaskMapMarkers();

        this.clearUI();

        this.roleMenuConfirm.off("click");
        $(".ui-role-option").off("click");
        $(".ui-map-expand").off("mousedown");
        $(".ui-map-expand").off("click");
        $("#ui-map-minimize").off("mousedown");
        $("#ui-map-minimize").off("click");
        $("#ui-menu-display").off("click");
        this.moveStyleButton.off("touchstart");
        this.aimStyleButton.off("touchstart");
        this.aimLineButton.off("touchstart");
        $("#btn-game-controller-aim-guide").off("click");
        $(document).off("touchstart", this.onTouchScreen);
        this.bigmapClose.off("touchend");
        this.bigmapClose.off("mousedown");
        this.bigmapClose.off("click");
        this.gameTabBtns.off("click");
        this.fullScreenButton.off("mousedown");
        this.fullScreenButton.off("click");
        this.resumeButton.off("mousedown");
        this.resumeButton.off("click");
        $("#btn-spectate-quit").off("click");
        $("#btn-game-quit").off("mousedown");
        $("#btn-game-quit").off("click");
        this.specStatsButton.off("click");
        this.specNextButton.off("click");
        this.specPrevButton.off("click");
        this.specFreeCameraButton.off("click");
        this.specFreeCameraLayerButton.off("click");
        this.replayElements.scrubber.off();
        this.replayElements.playbackButton.off();
        this.replayElements.seekForwardButton.off();
        this.replayElements.seekBackwardButton.off();
        this.replayElements.toFreecamButton.off();
        this.replayElements.copyLinkButton.off();
        this.replayElements.downloadButton.off();
        this.replayElements.cyclePlaybackSpeedButton.off();
        this.interactionElems.off("touchstart");
        this.reloadElems.off("touchstart");
        this.weapSwitches.off("mousedown");
        $("#ui-game").off("mousemove");
        $("#ui-game").off("mouseup");
        $("#ui-weapon-id-1").off("mouseup");
        $("#ui-weapon-id-2").off("mouseup");
        this.muteButton.off("mousedown");
        this.muteButton.off("click");

        // Reset team member health bar widths
        $(".ui-team-member-health")
            .find(".ui-bar-inner")
            .css("width", this.teamMemberHealthBarWidth);

        $("#ui-center").off("mouseenter mouseleave");
        this.inputBinds.menuHovered = false;

        if (!this.hudVisible) {
            this.cycleHud();
        }

        this.m_pieTimer.destroy();
        this.clearStatsElems();
        this.setRoleMenuActive(false);
        this.init();
    }

    init() {
        $(".js-ui-map-hidden").css("display", "block");
        $("#ui-map-counter-default").css("display", "inline-block");
        $("#ui-map-counter-faction").css("display", "none");
        this.flairElems.css("display", "none");
        this.clearStatsElems();
        this.setSpectating(false);
        this.updateSpectatorCountDisplay(true);
        this.resetWeapSlotStyling();
        this.captureTheFlagMode = false;
        this.kingOfTheHillMode = false;
        this.dominationMode = false;
        this.bedWarMode = false;
        this.plantTheBombMode = false;
        this.kingOfTheHillLocked = false;
        this.clearCaptureTheFlagState();
        this.dead = false;

        // Reset team selector colors
        for (let i = 0; i < this.teamSelectors.length; i++) {
            this.teamSelectors[i].teamColor.removeAttr("style");
        }
    }

    onMapLoad(map: Map, camera: Camera) {
        this.clearAmongUsTaskMapMarkers();
        const ctfDef = map.getMapDef().gameMode.captureTheFlag;
        const bedWarDef = map.getMapDef().gameMode.bedWar;
        const plantTheBombDef = map.getMapDef().gameMode.plantTheBomb;
        this.plantTheBombMode =
            !!plantTheBombDef && this.game.m_privateMiniGame === "plant_the_bomb";
        this.bedWarMode = !!bedWarDef && this.game.m_privateMiniGame === "bed_war";
        this.kingOfTheHillMode =
            !!ctfDef && this.game.m_privateMiniGame === "king_of_the_hill";
        this.dominationMode = !!ctfDef && this.game.m_privateMiniGame === "domination";
        this.captureTheFlagMode =
            !!ctfDef &&
            !this.kingOfTheHillMode &&
            !this.dominationMode &&
            !this.plantTheBombMode;
        if (plantTheBombDef && this.plantTheBombMode) {
            this.captureTheFlagZones = plantTheBombDef.sites.map((pos, idx) => ({
                teamId: 0,
                status: CaptureTheFlagFlagStatus.AtBase,
                pos: v2.copy(pos),
                label: String.fromCharCode(65 + idx),
            }));
            this.captureTheFlagScoreState = {
                redScore: 0,
                blueScore: 0,
                scoreLimit: 10,
                matchTimeLeft: 120,
                roundNumber: 1,
                attackerTeamId: 1,
                plantPhase: PlantTheBombPhase.Round,
                receivedAt: performance.now(),
            };
            this.updateCaptureTheFlagScoreboard(true);
            this.updateCaptureTheFlagScoreboardVisibility();
        } else if (bedWarDef && this.bedWarMode) {
            const bedHealth = (MapObjectDefs.bed_war_01 as ObstacleDef).health;
            this.captureTheFlagZones = [];
            this.captureTheFlagZoneOverlay.clear();
            this.hideCaptureTheFlagZoneLabels();
            this.captureTheFlagScoreState = {
                redScore: bedHealth,
                blueScore: bedHealth,
                scoreLimit: bedHealth,
                matchTimeLeft: 600,
                redAlive: true,
                blueAlive: true,
                receivedAt: performance.now(),
            };
            this.updateCaptureTheFlagScoreboard(true);
            this.updateCaptureTheFlagScoreboardVisibility();
        } else if (ctfDef && this.captureTheFlagMode) {
            this.captureTheFlagZones = [
                {
                    teamId: 1,
                    status: CaptureTheFlagFlagStatus.AtBase,
                    pos: v2.copy(ctfDef.redFlag),
                },
                {
                    teamId: 2,
                    status: CaptureTheFlagFlagStatus.AtBase,
                    pos: v2.copy(ctfDef.blueFlag),
                },
            ];
            setCaptureTheFlagTimerState(
                {
                    status: CaptureTheFlagFlagStatus.AtBase,
                    pos: ctfDef.redFlag,
                    returnTime: 0,
                    returnDuration: 0,
                },
                {
                    status: CaptureTheFlagFlagStatus.AtBase,
                    pos: ctfDef.blueFlag,
                    returnTime: 0,
                    returnDuration: 0,
                },
            );
            this.captureTheFlagScoreState = {
                redScore: 0,
                blueScore: 0,
                scoreLimit: 100,
                matchTimeLeft: 600,
                receivedAt: performance.now(),
            };
            this.captureTheFlagLastTimeText = "";
            this.updateCaptureTheFlagScoreboard(true);
            this.updateCaptureTheFlagScoreboardVisibility();
        } else if (ctfDef && (this.kingOfTheHillMode || this.dominationMode)) {
            this.captureTheFlagZones = this.dominationMode
                ? (ctfDef.dominationLocations ?? []).map((pos, idx) => ({
                      teamId: 0,
                      status: CaptureTheFlagFlagStatus.AtBase,
                      pos: v2.copy(pos),
                      label: String.fromCharCode(65 + idx),
                  }))
                : [];
            this.captureTheFlagZoneOverlay.clear();
            this.hideCaptureTheFlagZoneLabels();
            this.captureTheFlagScoreState = {
                redScore: 0,
                blueScore: 0,
                scoreLimit: this.dominationMode ? 700 : 200,
                matchTimeLeft: 0,
                totalMatchTimeLeft: 600,
                receivedAt: performance.now(),
            };
            this.captureTheFlagLastTimeText = "";
            this.updateCaptureTheFlagScoreboard(true);
            this.updateCaptureTheFlagScoreboardVisibility();
        } else {
            this.clearCaptureTheFlagState();
        }
        this.resize(map, camera);
        if (this.hideTeamStatus) {
            $("#ui-team, #ui-team-indicators").css("display", "");
        }
        this.hideTeamStatus = !!map.getMapDef().gameMode.amongUsMode;
        this.applyTeamStatusVisibility();
        const displayLeader = map.getMapDef().gameMode.killLeaderEnabled;
        const displayLeaderboard =
            !map.mapName.startsWith("br_") &&
            !map.getMapDef().gameMode.captureTheFlag &&
            !map.getMapDef().gameMode.bedWar;

        $("#ui-kill-leader-container").css("display", displayLeader ? "block" : "none");
        $("#ui-kill-leaderboard-title").css("display", displayLeaderboard ? "" : "none");
        this.zoneDeathmatchState = null;
        this.colorTilesState = null;
        this.deadlyTrailsState = null;
        this.mapInfo.css(
            "visibility",
            this.game.m_privateMiniGame === "deadly_trails" ? "hidden" : "",
        );
        $("#ui-kill-leaderboard-title").text(
            this.game.m_privateMiniGame === "gun_game"
                ? "Gun Game · Weapons completed"
                : this.game.m_privateMiniGame === "zone_deathmatch"
                  ? "Respawn Deathmatch · Points"
                  : this.game.m_privateMiniGame === "color_tiles"
                    ? "Color Tiles · Points"
                    : this.game.m_privateMiniGame === "deadly_trails"
                      ? "Deadly Trails · Points"
                      : "Leaderboard",
        );
        $("#ui-kill-leaderboard").css("display", displayLeaderboard ? "" : "none");
        if (!displayLeaderboard) {
            this.clearLeaderboard();
        }

        if (!device.mobile) {
            $("#ui-killfeed-wrapper").css("top", displayLeader ? "60px" : "12px");
        }
    }

    setCaptureTheFlagState(msg: CaptureTheFlagMsg) {
        if (!this.captureTheFlagMode) {
            this.clearCaptureTheFlagState();
            return;
        }
        this.captureTheFlagScoreState = {
            redScore: msg.redScore,
            blueScore: msg.blueScore,
            scoreLimit: math.max(1, msg.scoreLimit),
            matchTimeLeft: msg.matchTimeLeft,
            receivedAt: performance.now(),
        };
        this.updateCaptureTheFlagScoreboard(true);
        this.captureTheFlagZones = [
            {
                teamId: 1,
                status: msg.redFlagStatus,
                pos: v2.copy(msg.redFlagPos),
            },
            {
                teamId: 2,
                status: msg.blueFlagStatus,
                pos: v2.copy(msg.blueFlagPos),
            },
        ];
        setCaptureTheFlagTimerState(
            {
                status: msg.redFlagStatus,
                pos: msg.redFlagPos,
                returnTime: msg.redFlagReturnTime,
                returnDuration: msg.droppedFlagReturnDuration,
            },
            {
                status: msg.blueFlagStatus,
                pos: msg.blueFlagPos,
                returnTime: msg.blueFlagReturnTime,
                returnDuration: msg.droppedFlagReturnDuration,
            },
        );
    }

    setKingOfTheHillState(msg: KingOfTheHillMsg) {
        this.kingOfTheHillMode = true;
        this.captureTheFlagMode = false;
        this.captureTheFlagScoreState = {
            redScore: msg.redScore,
            blueScore: msg.blueScore,
            scoreLimit: math.max(1, msg.scoreLimit),
            matchTimeLeft: msg.phaseTimeLeft,
            totalMatchTimeLeft: msg.matchTimeLeft,
            receivedAt: performance.now(),
        };
        this.kingOfTheHillLocked = msg.phase === KingOfTheHillPhase.Countdown;
        this.captureTheFlagZones = [];
        if (
            this.kingOfTheHillLocked &&
            msg.showPreviousHill &&
            (msg.previousHillPos.x !== 0 || msg.previousHillPos.y !== 0)
        ) {
            this.captureTheFlagZones.push({
                teamId:
                    msg.controllingTeamId === 1 || msg.controllingTeamId === 2
                        ? msg.controllingTeamId
                        : 0,
                status: CaptureTheFlagFlagStatus.AtBase,
                pos: v2.copy(msg.previousHillPos),
            });
        }
        if (msg.hillPos.x !== 0 || msg.hillPos.y !== 0) {
            this.captureTheFlagZones.push({
                teamId:
                    msg.phase === KingOfTheHillPhase.Active &&
                    (msg.controllingTeamId === 1 || msg.controllingTeamId === 2)
                        ? msg.controllingTeamId
                        : 0,
                status: CaptureTheFlagFlagStatus.AtBase,
                pos: v2.copy(msg.hillPos),
                locked: this.kingOfTheHillLocked,
            });
        }
        this.updateCaptureTheFlagScoreboard(true);
        const timeText =
            msg.phase === KingOfTheHillPhase.Active
                ? formatClockTime(msg.phaseTimeLeft)
                : `Next hill in ${Math.ceil(msg.phaseTimeLeft)}`;
        this.captureTheFlagLastTimeText = timeText;
        this.captureTheFlagTime.text(timeText);
        this.updateCaptureTheFlagScoreboardVisibility();
    }

    setDominationState(msg: DominationMsg) {
        this.dominationMode = true;
        this.kingOfTheHillMode = false;
        this.captureTheFlagMode = false;
        this.captureTheFlagScoreState = {
            redScore: msg.redScore,
            blueScore: msg.blueScore,
            scoreLimit: math.max(1, msg.scoreLimit),
            matchTimeLeft: msg.matchTimeLeft,
            receivedAt: performance.now(),
        };
        this.captureTheFlagZones = msg.points.map((point, idx) => ({
            teamId: point.ownerTeamId,
            status: CaptureTheFlagFlagStatus.AtBase,
            pos: v2.copy(point.pos),
            label: String.fromCharCode(65 + idx),
            progress: point.progress,
            captureDuration: point.captureDuration,
            contested: point.contested,
            resetting: point.resetting,
            capturingTeamId: point.capturingTeamId,
        }));
        this.updateCaptureTheFlagScoreboard(true);
        this.updateCaptureTheFlagScoreboardVisibility();
    }

    setBedWarState(msg: BedWarMsg) {
        this.bedWarMode = true;
        this.captureTheFlagMode = false;
        this.kingOfTheHillMode = false;
        this.dominationMode = false;
        this.captureTheFlagScoreState = {
            redScore: msg.redBedHealth,
            blueScore: msg.blueBedHealth,
            scoreLimit: math.max(1, msg.maxBedHealth),
            matchTimeLeft: msg.matchTimeLeft,
            redAlive: msg.redBedAlive,
            blueAlive: msg.blueBedAlive,
            receivedAt: performance.now(),
        };
        this.updateCaptureTheFlagScoreboard(true);
        this.updateCaptureTheFlagScoreboardVisibility();
    }

    setPlantTheBombState(msg: PlantTheBombMsg) {
        this.plantTheBombMode = true;
        this.captureTheFlagMode = false;
        this.kingOfTheHillMode = false;
        this.dominationMode = false;
        this.bedWarMode = false;
        this.captureTheFlagScoreState = {
            redScore: msg.redScore,
            blueScore: msg.blueScore,
            scoreLimit: math.max(1, msg.totalRounds),
            matchTimeLeft:
                msg.phase === PlantTheBombPhase.Planted
                    ? msg.bombTimeLeft
                    : msg.roundTimeLeft,
            roundNumber: msg.roundNumber,
            attackerTeamId: msg.attackerTeamId,
            plantPhase: msg.phase,
            bombState: msg.bombState,
            bombPos: v2.copy(msg.bombPos),
            bombCarrierId: msg.bombCarrierId,
            activeSite: msg.activeSite,
            receivedAt: performance.now(),
        };
        this.captureTheFlagZones = msg.sites.map((pos, idx) => ({
            teamId:
                msg.activeSite === idx + 1 && msg.phase === PlantTheBombPhase.Planted
                    ? msg.attackerTeamId
                    : 0,
            status: CaptureTheFlagFlagStatus.AtBase,
            pos: v2.copy(pos),
            label: String.fromCharCode(65 + idx),
            inactive: msg.activeSite !== 0 && msg.activeSite !== idx + 1,
        }));
        this.updateCaptureTheFlagScoreboard(true);
        this.updateCaptureTheFlagScoreboardVisibility();
    }

    private clearCaptureTheFlagState() {
        this.captureTheFlagZones = [];
        this.captureTheFlagZoneOverlay.clear();
        this.hideCaptureTheFlagZoneLabels();
        this.captureTheFlagScoreState = undefined;
        this.captureTheFlagLastTimeText = "";
        this.kingOfTheHillMode = false;
        this.dominationMode = false;
        this.bedWarMode = false;
        this.plantTheBombMode = false;
        this.kingOfTheHillLocked = false;
        this.captureTheFlagScoreboard.css("display", "none");
        this.captureTheFlagMatchTime.css("display", "none");
        this.captureTheFlagScoreGoal.css("display", "none");
        setCaptureTheFlagTimerState(
            {
                status: CaptureTheFlagFlagStatus.AtBase,
                pos: v2.create(0, 0),
                returnTime: 0,
                returnDuration: 0,
            },
            {
                status: CaptureTheFlagFlagStatus.AtBase,
                pos: v2.create(0, 0),
                returnTime: 0,
                returnDuration: 0,
            },
        );
    }

    private updateCaptureTheFlagScoreboardVisibility() {
        this.captureTheFlagScoreboard.css(
            "display",
            (this.captureTheFlagMode ||
                this.kingOfTheHillMode ||
                this.dominationMode ||
                this.bedWarMode ||
                this.plantTheBombMode) &&
                this.hudVisible &&
                !this.bigmapDisplayed
                ? "block"
                : "none",
        );
    }

    private updateCaptureTheFlagScoreboard(force = false) {
        const state = this.captureTheFlagScoreState;
        if (!state) return;

        const scoreLimit = math.max(1, state.scoreLimit);
        const redPct = math.clamp(state.redScore / scoreLimit, 0, 1) * 100;
        const bluePct = math.clamp(state.blueScore / scoreLimit, 0, 1) * 100;

        this.captureTheFlagRedScore.text(
            this.bedWarMode
                ? state.redAlive === false
                    ? "DESTROYED"
                    : `${state.redScore} HP`
                : `${state.redScore}`,
        );
        this.captureTheFlagBlueScore.text(
            this.bedWarMode
                ? state.blueAlive === false
                    ? "DESTROYED"
                    : `${state.blueScore} HP`
                : `${state.blueScore}`,
        );
        this.captureTheFlagRedProgress.css("width", `${redPct}%`);
        this.captureTheFlagBlueProgress.css("width", `${bluePct}%`);
        this.captureTheFlagRedTeamName.text(
            this.plantTheBombMode
                ? state.attackerTeamId === 1
                    ? "PLANTERS"
                    : "DEFENDERS"
                : "Red",
        );
        this.captureTheFlagBlueTeamName.text(
            this.plantTheBombMode
                ? state.attackerTeamId === 2
                    ? "PLANTERS"
                    : "DEFENDERS"
                : "Blue",
        );

        if (this.bedWarMode) {
            const elapsed = (performance.now() - state.receivedAt) / 1000;
            const matchTimeLeft = math.max(0, state.matchTimeLeft - elapsed);
            const timeText = formatClockTime(matchTimeLeft);
            if (force || timeText !== this.captureTheFlagLastTimeText) {
                this.captureTheFlagLastTimeText = timeText;
                this.captureTheFlagTime.text(timeText);
            }
            this.captureTheFlagMatchTime.css("display", "none");
            this.captureTheFlagScoreGoal
                .text(matchTimeLeft > 0 ? "BEDS BREAK IN" : "SUDDEN DEATH")
                .css("display", "block");
            return;
        }

        if (this.plantTheBombMode) {
            const elapsed = (performance.now() - state.receivedAt) / 1000;
            const timeLeft = math.max(0, state.matchTimeLeft - elapsed);
            const timeText = formatClockTime(timeLeft);
            if (force || timeText !== this.captureTheFlagLastTimeText) {
                this.captureTheFlagLastTimeText = timeText;
                this.captureTheFlagTime.text(timeText);
            }
            this.captureTheFlagMatchTime.css("display", "none");
            const carrierName = state.bombCarrierId
                ? this.game.m_playerBarn.getPlayerName(
                      state.bombCarrierId,
                      this.game.m_localId,
                      true,
                  )
                : "";
            const objective =
                state.bombState === PlantTheBombState.AtSpawn
                    ? "PICK UP THE BOMB"
                    : state.bombState === PlantTheBombState.Carried
                      ? `${carrierName || "A PLANTER"} HAS THE BOMB · PLANT AT SITE A OR B`
                      : state.bombState === PlantTheBombState.Dropped
                        ? "BOMB DROPPED · RECOVER IT"
                        : "BOMB ACTIVE";
            this.captureTheFlagScoreGoal
                .text(
                    state.plantPhase === PlantTheBombPhase.Planted
                        ? `BOMB ACTIVE · ROUND ${state.roundNumber}`
                        : state.plantPhase === PlantTheBombPhase.RoundEnd
                          ? `ROUND ${state.roundNumber} COMPLETE`
                          : `ROUND ${state.roundNumber}/${state.scoreLimit} · ${objective}`,
                )
                .css("display", "block");
            return;
        }

        const elapsed = (performance.now() - state.receivedAt) / 1000;
        const matchTimeLeft = math.max(0, state.matchTimeLeft - elapsed);
        const timeText =
            this.kingOfTheHillMode && this.kingOfTheHillLocked
                ? `Next hill in ${Math.ceil(matchTimeLeft)}`
                : formatClockTime(matchTimeLeft);
        if (force || timeText !== this.captureTheFlagLastTimeText) {
            this.captureTheFlagLastTimeText = timeText;
            this.captureTheFlagTime.text(timeText);
        }
        if (this.kingOfTheHillMode && state.totalMatchTimeLeft !== undefined) {
            const totalMatchTimeLeft = math.max(0, state.totalMatchTimeLeft - elapsed);
            this.captureTheFlagMatchTime
                .text(`Match ${formatClockTime(totalMatchTimeLeft)}`)
                .css("display", "block");
        } else {
            this.captureTheFlagMatchTime.css("display", "none");
        }
        if (this.dominationMode) {
            this.captureTheFlagScoreGoal
                .text(`GOAL: ${scoreLimit}`)
                .css("display", "block");
        } else {
            this.captureTheFlagScoreGoal.css("display", "none");
        }
    }

    private createCaptureTheFlagZoneLabel() {
        const label = new PIXI.Text("Flag Return", {
            align: "center",
            dropShadow: true,
            dropShadowAlpha: 0.55,
            dropShadowBlur: 3,
            dropShadowDistance: 1,
            fill: 0xffffff,
            fontFamily: "Roboto Condensed",
            fontSize: 24,
            fontWeight: "bold",
            stroke: 0x000000,
            strokeThickness: 3,
        });
        label.anchor.set(0.5);
        label.visible = false;
        return label;
    }

    private createCaptureTheFlagZoneFlagSprite() {
        const sprite = new PIXI.Sprite(PIXI.Texture.from("flag.img"));
        sprite.anchor.set(0.5);
        sprite.visible = false;
        return sprite;
    }

    private getCaptureTheFlagZoneFlagTint(teamId: 0 | 1 | 2) {
        return teamId === 1 ? 0xcc0000 : teamId === 2 ? 0x007eff : 0x9a9a9a;
    }

    private hideCaptureTheFlagZoneLabels() {
        for (let i = 0; i < this.captureTheFlagZoneLabels.length; i++) {
            this.captureTheFlagZoneLabels[i].visible = false;
            this.captureTheFlagZoneFlagSprites[i].visible = false;
        }
    }

    private renderCaptureTheFlagZones(
        camera: Camera,
        map: Map,
        renderer: Renderer,
        activePlayer: Player,
    ) {
        const gameModeDef = map.getMapDef().gameMode;
        const ctfDef = gameModeDef.captureTheFlag;
        const plantTheBombDef = gameModeDef.plantTheBomb;
        const overlay = this.captureTheFlagZoneOverlay;
        overlay.clear();
        this.hideCaptureTheFlagZoneLabels();

        if ((!ctfDef && !plantTheBombDef) || !this.hudVisible) return;

        const captureRadius = ctfDef?.captureRadius ?? 4;
        const captureZoneSize =
            (this.plantTheBombMode ? plantTheBombDef?.siteZoneSize : undefined) ??
            ctfDef?.captureZoneSize ??
            v2.create(captureRadius * 2.5, captureRadius * 8.5);
        const width = camera.m_scaleToScreen(captureZoneSize.x);
        const height = camera.m_scaleToScreen(captureZoneSize.y);
        const tileSize = math.max(14, camera.m_scaleToScreen(2));
        const borderSize = math.max(3, camera.m_scaleToScreen(0.18));
        const dashSize = math.max(10, camera.m_scaleToScreen(1.4));
        const gapSize = dashSize * 0.72;
        const pulse = 0.82 + Math.sin(performance.now() / 260) * 0.12;
        const controlPointMode =
            this.kingOfTheHillMode || this.dominationMode || this.plantTheBombMode;
        let labelIdx = 0;

        for (let i = 0; i < this.captureTheFlagZones.length; i++) {
            const zone = this.captureTheFlagZones[i];
            const zonePos = controlPointMode
                ? zone.pos
                : zone.teamId === 1
                  ? (ctfDef?.redFlag ?? zone.pos)
                  : zone.teamId === 2
                    ? (ctfDef?.blueFlag ?? zone.pos)
                    : zone.pos;

            const center = camera.m_pointToScreen(zonePos);
            const x = center.x - width / 2;
            const y = center.y - height / 2;
            const displayTeamId =
                this.dominationMode && zone.progress && !zone.resetting
                    ? zone.capturingTeamId
                    : zone.teamId;
            const color =
                displayTeamId === 1
                    ? 0xff2f2f
                    : displayTeamId === 2
                      ? 0x2f7dff
                      : 0xffffff;
            const lockedAlpha = controlPointMode && !!zone.locked;
            const inactiveAlpha = controlPointMode && !!zone.inactive;
            const zoneAlpha = inactiveAlpha ? 0.45 : 1;

            overlay.lineStyle(0);
            overlay.beginFill(color, (lockedAlpha ? 0.06 : 0.1) * pulse * zoneAlpha);
            overlay.drawRect(x, y, width, height);
            overlay.endFill();

            const cols = Math.ceil(width / tileSize);
            const rows = Math.ceil(height / tileSize);
            for (let row = 0; row < rows; row++) {
                for (let col = 0; col < cols; col++) {
                    if ((row + col) % 2 !== 0) continue;

                    overlay.beginFill(
                        0xffffff,
                        (lockedAlpha ? 0.035 : 0.06) * pulse * zoneAlpha,
                    );
                    overlay.drawRect(
                        x + col * tileSize,
                        y + row * tileSize,
                        math.min(tileSize, width - col * tileSize),
                        math.min(tileSize, height - row * tileSize),
                    );
                    overlay.endFill();
                }
            }

            overlay.beginFill(color, (lockedAlpha ? 0.12 : 0.2) * pulse * zoneAlpha);
            overlay.drawRect(x, y, width, borderSize);
            overlay.drawRect(x, y + height - borderSize, width, borderSize);
            overlay.drawRect(x, y, borderSize, height);
            overlay.drawRect(x + width - borderSize, y, borderSize, height);
            overlay.endFill();

            overlay.beginFill(0xffffff, 0.74 * zoneAlpha);
            for (let dashX = x; dashX < x + width; dashX += dashSize + gapSize) {
                const dashWidth = math.min(dashSize, x + width - dashX);
                overlay.drawRect(dashX, y - borderSize, dashWidth, borderSize);
                overlay.drawRect(dashX, y + height, dashWidth, borderSize);
            }
            for (let dashY = y; dashY < y + height; dashY += dashSize + gapSize) {
                const dashHeight = math.min(dashSize, y + height - dashY);
                overlay.drawRect(x - borderSize, dashY, borderSize, dashHeight);
                overlay.drawRect(x + width, dashY, borderSize, dashHeight);
            }
            overlay.endFill();

            const label = this.captureTheFlagZoneLabels[labelIdx++];
            const flagSprite = this.captureTheFlagZoneFlagSprites[labelIdx - 1];
            const showFlag = this.kingOfTheHillMode && !zone.locked && !zone.inactive;
            if (label) {
                const timeLeft = Math.max(
                    0,
                    (zone.captureDuration ?? 0) - (zone.progress ?? 0),
                );
                label.text = this.plantTheBombMode
                    ? zone.inactive
                        ? `${zone.label} · INACTIVE`
                        : zone.teamId
                          ? `${zone.label} · BOMB`
                          : `${zone.label} · PLANT SITE`
                    : this.dominationMode
                      ? zone.contested
                          ? `${zone.label} · Contested`
                          : zone.progress
                            ? `${zone.label} · ${zone.resetting ? `Resetting ${zone.progress.toFixed(1)}` : `${timeLeft.toFixed(1)}s`}`
                            : `${zone.label}`
                      : this.kingOfTheHillMode
                        ? zone.locked
                            ? "Locked"
                            : ""
                        : "Flag Return";
                label.x = center.x;
                label.y = center.y;
                label.visible =
                    (this.dominationMode || this.plantTheBombMode || !showFlag) &&
                    label.text.length > 0;
                label.alpha = (zone.locked ? 0.55 : 0.78) * pulse * zoneAlpha;
                label.scale.set(math.clamp(camera.m_zoom / 1.5, 0.75, 1.15));
            }
            if (flagSprite) {
                flagSprite.texture = PIXI.Texture.from(
                    this.plantTheBombMode
                        ? zone.label === "A"
                            ? "map-bomb-site-a.img"
                            : "map-bomb-site-b.img"
                        : "flag.img",
                );
                flagSprite.tint = this.plantTheBombMode
                    ? 0xffffff
                    : this.getCaptureTheFlagZoneFlagTint(zone.teamId);
                flagSprite.x = center.x;
                flagSprite.y = center.y;
                flagSprite.visible = showFlag;
                flagSprite.alpha = 0.88 * pulse;
                flagSprite.scale.set(math.clamp(camera.m_zoom * 0.55, 0.7, 1.1));
            }
        }

        renderer.addPIXIObj(overlay, activePlayer.renderLayer, 9, 0);
        renderer.addPIXIObj(
            this.captureTheFlagZoneIndicatorOverlay,
            activePlayer.renderLayer,
            17,
            0,
        );
    }

    private renderCaptureTheFlagMapZones(map: Map) {
        const gameModeDef = map.getMapDef().gameMode;
        const ctfDef = gameModeDef.captureTheFlag;
        const plantTheBombDef = gameModeDef.plantTheBomb;
        const overlay = this.display.captureTheFlagMapZones;
        overlay.clear();
        for (let i = 0; i < this.captureTheFlagMapFlagSprites.length; i++) {
            this.captureTheFlagMapFlagSprites[i].visible = false;
        }

        if (!ctfDef && !plantTheBombDef) return;

        const captureRadius = ctfDef?.captureRadius ?? 4;
        const captureZoneSize =
            (this.plantTheBombMode ? plantTheBombDef?.siteZoneSize : undefined) ??
            ctfDef?.captureZoneSize ??
            v2.create(captureRadius * 2.5, captureRadius * 8.5);
        const width = (captureZoneSize.x / map.width) * this.mapSprite.width;
        const height = (captureZoneSize.y / map.height) * this.mapSprite.height;
        const borderSize = math.max(1, math.min(width, height) * 0.08);
        const dashSize = math.max(3, math.min(width, height) * 0.22);
        const gapSize = dashSize * 0.72;
        const controlPointMode =
            this.kingOfTheHillMode || this.dominationMode || this.plantTheBombMode;
        let flagIdx = 0;

        for (let i = 0; i < this.captureTheFlagZones.length; i++) {
            const zone = this.captureTheFlagZones[i];
            const zonePos = controlPointMode
                ? zone.pos
                : zone.teamId === 1
                  ? (ctfDef?.redFlag ?? zone.pos)
                  : zone.teamId === 2
                    ? (ctfDef?.blueFlag ?? zone.pos)
                    : zone.pos;
            const center = this.getMapPosFromWorldPos(zonePos, map);
            const x = center.x - width / 2;
            const y = center.y - height / 2;
            const color =
                zone.teamId === 1 ? 0xff2f2f : zone.teamId === 2 ? 0x2f7dff : 0xffffff;

            overlay.lineStyle(0);
            overlay.beginFill(color, 0.14);
            overlay.drawRect(x, y, width, height);
            overlay.endFill();

            overlay.beginFill(color, 0.36);
            overlay.drawRect(x, y, width, borderSize);
            overlay.drawRect(x, y + height - borderSize, width, borderSize);
            overlay.drawRect(x, y, borderSize, height);
            overlay.drawRect(x + width - borderSize, y, borderSize, height);
            overlay.endFill();

            overlay.beginFill(0xffffff, 0.7);
            for (let dashX = x; dashX < x + width; dashX += dashSize + gapSize) {
                const dashWidth = math.min(dashSize, x + width - dashX);
                overlay.drawRect(dashX, y - borderSize, dashWidth, borderSize);
                overlay.drawRect(dashX, y + height, dashWidth, borderSize);
            }
            for (let dashY = y; dashY < y + height; dashY += dashSize + gapSize) {
                const dashHeight = math.min(dashSize, y + height - dashY);
                overlay.drawRect(x - borderSize, dashY, borderSize, dashHeight);
                overlay.drawRect(x + width, dashY, borderSize, dashHeight);
            }
            overlay.endFill();

            const flagSprite = this.captureTheFlagMapFlagSprites[flagIdx++];
            if (flagSprite) {
                const showFlag = this.plantTheBombMode
                    ? true
                    : controlPointMode
                      ? !zone.inactive
                      : zone.status !== CaptureTheFlagFlagStatus.Taken;
                const flagCenter = controlPointMode
                    ? center
                    : this.getMapPosFromWorldPos(zone.pos, map);
                const flagSize = math.max(6, math.min(width, height) * 0.72);
                flagSprite.texture = PIXI.Texture.from(
                    this.plantTheBombMode
                        ? zone.label === "A"
                            ? "map-bomb-site-a.img"
                            : "map-bomb-site-b.img"
                        : "flag.img",
                );
                flagSprite.tint = this.plantTheBombMode
                    ? 0xffffff
                    : this.getCaptureTheFlagZoneFlagTint(zone.teamId);
                flagSprite.x = flagCenter.x;
                flagSprite.y = flagCenter.y;
                flagSprite.width = flagSize;
                flagSprite.height = flagSize;
                flagSprite.alpha = this.plantTheBombMode
                    ? zone.inactive
                        ? 0.45
                        : 1
                    : zone.locked
                      ? 0.65
                      : 0.9;
                flagSprite.visible = showFlag;
            }
        }
    }

    applyTeamStatusVisibility() {
        if (!this.hideTeamStatus) return;

        $("#ui-team, #ui-team-indicators").css("display", "none");
    }

    m_update(
        dt: number,
        player: Player,
        map: Map,
        gas: Gas,
        playerBarn: PlayerBarn,
        camera: Camera,
        renderer: Renderer,
        teamMode: TeamMode,
        factionMode: boolean,
        completedAmongUsTasks: ReadonlySet<AmongUsTaskId>,
    ) {
        const localPlayer = player;
        const activeVehicle = map.m_npcPool
            .m_getPool()
            .find(
                (npc) => npc.active && npc.__id === localPlayer.m_localData.m_vehicleId,
            );
        this.vehicleHud.update(
            dt,
            localPlayer.m_localData.m_vehicleId,
            localPlayer.m_localData.m_vehicleSpeed,
            activeVehicle ? NpcDefs[activeVehicle.type]?.vehicle : undefined,
        );

        if (this.weapsDirty) {
            this.resetWeapSlotStyling();
        }

        this.weapsDirty = false;
        this.mapIndicatorBarn.updateIndicatorPulses(dt);
        this.renderCaptureTheFlagZones(camera, map, renderer, player);
        this.updateCaptureTheFlagScoreboard();

        // Gas timer display
        const timeLeft = math.max(
            Math.floor(gas.timerDuration * (1 - gas.circleT) + gas.timerOffset),
            0,
        );
        const gasState = {
            mode: gas.mode,
            time: timeLeft,
        };
        if (this.gasState.mode != gasState.mode || this.gasState.time != gasState.time) {
            this.gasState = gasState;
            const gasMoving = this.gasState.mode == GasMode.Moving;
            this.mapInfo.removeClass("icon-pulse");
            this.gasIcon.removeClass("gas-icon");
            this.gasIcon.removeClass("danger-icon");

            if (gasMoving) {
                this.mapInfo.addClass("icon-pulse");
            }
            this.gasIcon.addClass(gasMoving ? "danger-icon" : "gas-icon");

            const minutes = Math.floor(this.gasState.time / 60);
            const seconds = this.gasState.time % 60;
            const strSeconds = `0${seconds}`.slice(-2);
            this.gasTimer.html(`${minutes}:${strSeconds}`);
        }

        // Spectator count display
        this.spectatorCount = player.m_localData.m_spectatorCount;
        this.updateSpectatorCountDisplay(false);

        if (player.m_netData.m_dead && !this.dead) {
            this.dead = true;
            this.m_pieTimer.stop();
        } else if (!player.m_netData.m_dead && this.dead) {
            this.dead = false;
            if (this.displayingStats) {
                this.hideStats();
            }
        }

        if (localPlayer.downed || this.dead) {
            this.resetWeapSlotStyling();
        }

        // Action pie timer
        if (
            this.actionSeq != player.m_action.seq &&
            ((this.actionSeq = player.m_action.seq),
            this.m_pieTimer.stop(),
            player.m_action.type != Action.None && !this.displayingStats)
        ) {
            let desc = "";
            let actionTxt1 = "";
            let actionTxt2 = "";
            switch (player.m_action.type) {
                case Action.Reload:
                case Action.ReloadAlt:
                    if (GameObjectDefs[player.m_action.item]) {
                        actionTxt1 = this.localization.translate("game-reloading");
                    }
                    break;
                case Action.UseItem:
                    if (GameObjectDefs[player.m_action.item]) {
                        actionTxt1 = this.localization.translate("game-using");
                        actionTxt2 = this.localization.translate(
                            `game-${player.m_action.item}`,
                        );
                    }
                    break;
                case Action.Revive: {
                    const targetName = playerBarn.getPlayerInfo(
                        player.m_action.targetId,
                    ).name;
                    actionTxt1 = this.localization.translate("game-reviving");
                    actionTxt2 = localPlayer.downed ? "" : targetName;
                    break;
                }
                case Action.PlantBomb:
                    actionTxt1 = "Planting Bomb";
                    break;
                case Action.DefuseBomb:
                    actionTxt1 = "Defusing Bomb";
                    break;
            }

            if (actionTxt1 != "" || actionTxt2 != "") {
                // Change subject/verb/object order
                if (this.localization.translate("word-order") == "svo") {
                    desc += actionTxt1 || "";
                    desc += actionTxt2 ? ` ${actionTxt2}` : "";
                } else if (this.localization.translate("word-order") == "sov") {
                    desc += actionTxt2 ? `${actionTxt2} ` : "";
                    desc += actionTxt1 ? ` ${actionTxt1}` : "";
                }
                this.m_pieTimer.start(
                    desc,
                    player.m_action.time,
                    player.m_action.duration,
                );
            }
        }

        if (!this.bigmapDisplayed) {
            this.mapSprite.x =
                this.minimapPos.x +
                this.mapSprite.width / 2 -
                (player.m_visualPos.x / map.width) * this.mapSprite.width;
            this.mapSprite.y =
                this.minimapPos.y -
                this.mapSprite.height / 2 +
                (player.m_visualPos.y / map.height) * this.mapSprite.height;
        }

        const camExtents = v2.create(
            (camera.m_screenWidth * 0.5) / camera.m_z(),
            (camera.m_screenHeight * 0.5) / camera.m_z(),
        );
        const camAabb = {
            min: v2.sub(camera.m_pos, camExtents),
            max: v2.add(camera.m_pos, camExtents),
        };

        // Update team UI elements
        const playerInfo = playerBarn.getPlayerInfo(player.__id);
        const groupId = playerInfo.groupId;
        let groupInfo =
            groupId !== undefined ? playerBarn.getGroupInfo(groupId) : undefined;

        if (!groupInfo && this.spectating) {
            const groups = Object.keys(playerBarn.groupInfo);
            for (let i = 0; i < groups.length; i++) {
                const candidate = playerBarn.groupInfo[groups[i] as unknown as number];
                if (candidate && candidate.playerIds.length > 0) {
                    groupInfo = candidate;
                    break;
                }
            }
        }

        if (!groupInfo) {
            const err = {
                playerId: player.__id,
                groupId,
                spectating: this.spectating,
                playing: this.game.m_playingTicker,
                groupInfo: playerBarn.groupInfo,
            };
            console.error(`badTeamInfo_1: ${JSON.stringify(err)}`);
        }

        const layoutSm = device.uiLayout == device.UiLayout.Sm;
        const groupPlayerIds = groupInfo ? groupInfo.playerIds : [];
        const groupPlayerCount = math.min(
            groupPlayerIds.length,
            this.teamSelectors.length,
        );

        for (let i = 0; i < groupPlayerCount; i++) {
            const teamElems = this.teamSelectors[i];
            const playerId = groupPlayerIds[i];
            const playerInfo = playerBarn.getPlayerInfo(playerId);
            const isLocalPlayer = playerId == localPlayer.__id;
            const playerStatus = playerBarn.getPlayerStatus(playerId);
            if (playerStatus && teamMode > TeamMode.Solo) {
                if (!teamElems.groupIdDisplayed) {
                    teamElems.groupId.css("display", "block");
                    teamElems.groupIdDisplayed = true;
                }

                // Team UI
                this.updateTeam(
                    i,
                    playerBarn.getPlayerNameHtml(playerId, localPlayer.__id, false),
                    playerStatus.health!,
                    {
                        disconnected: playerStatus.disconnected,
                        dead: playerStatus.dead,
                        downed: playerStatus.downed,
                        role: playerStatus.role,
                    },
                    playerInfo.playerId,
                );

                // Team indicators
                for (const key in teamElems.indicators) {
                    if (teamElems.indicators.hasOwnProperty(key)) {
                        const indicator = teamElems.indicators[key];
                        const elem = indicator.elem;
                        let hideIndicator = true;

                        if ((!isLocalPlayer || indicator.displayAll) && !factionMode) {
                            const playerPos = playerStatus.pos;
                            const dir = v2.normalizeSafe(
                                v2.sub(playerPos, camera.m_pos),
                                v2.create(1, 0),
                            );
                            const edge = coldet.intersectRayAabb(
                                camera.m_pos,
                                dir,
                                camAabb.min,
                                camAabb.max,
                            )!;
                            // fixme: find actual cause for the indicator rotation facing backwards
                            const rot = Math.atan2(dir.y, -dir.x) - Math.PI * 0.5;
                            const screenEdge = camera.m_pointToScreen(edge);
                            const onscreen = coldet.testCircleAabb(
                                playerPos,
                                GameConfig.player.radius,
                                camAabb.min,
                                camAabb.max,
                            );
                            if (!playerStatus.dead && !onscreen) {
                                let off = 32;
                                let transform = `translate(-50%, -50%) rotate(${rot.toFixed(3)}rad)`;
                                if (layoutSm) {
                                    off = 16;
                                    transform += " scale(0.5)";
                                }
                                hideIndicator = false;
                                const heightAdjust = 0;
                                const left = Math.round(
                                    math.clamp(
                                        screenEdge.x,
                                        off,
                                        camera.m_screenWidth - off,
                                    ),
                                );
                                const top = Math.round(
                                    math.clamp(
                                        screenEdge.y,
                                        off,
                                        camera.m_screenHeight - off - heightAdjust,
                                    ),
                                );
                                const cssKey = `${left},${top},${transform}`;
                                if (indicator.cssKey !== cssKey) {
                                    indicator.cssKey = cssKey;
                                    elem.css({ left, top, transform });
                                }
                                if (!indicator.displayed) {
                                    elem.css("display", "block");
                                    indicator.displayed = true;
                                }
                            }
                        }
                        if (hideIndicator && indicator.displayed) {
                            elem.css("display", "none");
                            indicator.displayed = false;
                        }
                    }
                }
            }
        }
        // Hide unused elements
        for (let i = groupPlayerCount; i < this.teamSelectors.length; i++) {
            const teamElems = this.teamSelectors[i];
            for (const key in teamElems.indicators) {
                if (teamElems.indicators.hasOwnProperty(key)) {
                    const indicator = teamElems.indicators[key];
                    if (indicator.displayed) {
                        indicator.elem.css("display", "none");
                        indicator.displayed = false;
                    }
                }
            }
            if (teamElems.groupIdDisplayed) {
                teamElems.groupId.css("display", "none");
                teamElems.groupIdDisplayed = false;
            }
        }

        // Faction specific rendering
        if (map.factionMode) {
            const localPlayerInfo = playerBarn.getPlayerInfo(localPlayer.__id);
            if (this.flairId != localPlayerInfo.teamId) {
                this.flairId = localPlayerInfo.teamId;
                // Assume red or blue for now
                const flairColor = this.flairId == 1 ? "red" : "blue";
                this.flairElems.css({
                    display: "block",
                    "background-image": `url(../img/gui/player-patch-${flairColor}.svg)`,
                });
            }
        }

        // Set the spectate options height if player count changed
        let spectateOptionsTop = this.spectateOptionsTop;
        if (
            teamMode > TeamMode.Solo &&
            this.groupPlayerCount != groupPlayerCount &&
            device.uiLayout == device.UiLayout.Lg
        ) {
            this.groupPlayerCount = groupPlayerCount;
            spectateOptionsTop = this.groupPlayerCount * this.teamMemberHeight + 12;
        } else if (teamMode == TeamMode.Solo) {
            spectateOptionsTop = 12;
        }
        if (spectateOptionsTop != this.spectateOptionsTop) {
            this.spectateOptionsTop = spectateOptionsTop;
            this.spectateOptionsWrapper.css({ top: spectateOptionsTop });
        }
        this.updatePlayerMapSprites(player, playerBarn, map);
        this.updateAmongUsTaskMapMarkers(map, completedAmongUsTasks);
        this.mapSpriteBarn.update(dt, this, map);
        this.m_pieTimer.update(dt, camera);

        // Update role selection menu
        if (this.roleMenuActive) {
            this.roleMenuTicker -= dt;

            const seconds = Math.max(0, Math.ceil(this.roleMenuTicker));
            const label = this.perkMenuMode ? "game-perk-continue" : "game-enter-game";
            const html = `${this.localization.translate(label)} (${seconds})`;
            if (html != this.roleMenuFooterHtml) {
                this.roleMenuFooterEnterElem.html(html);
                this.roleMenuFooterHtml = html;
            }
            if (
                !this.roleMenuInst &&
                this.audioManager.isSoundLoaded("ambient_lab_01", "ambient")
            ) {
                this.roleMenuInst = this.audioManager.playSound("ambient_lab_01", {
                    channel: "ambient",
                });
            }
            if (this.roleMenuTicker <= 0) {
                this.roleSelected = this.roleDisplayed;
                this.setRoleMenuActive(false);
            }
        }
    }

    updatePlayerMapSprites(activePlayer: Player, playerBarn: PlayerBarn, map: Map) {
        const activePlayerInfo = playerBarn.getPlayerInfo(activePlayer.__id);

        let spriteIdx = 0;
        const addSprite = (
            pos: Vec2,
            scale: number,
            alpha: number,
            visible: boolean,
            zOrder: number,
            texture: string,
            tint: number,
        ) => {
            if (spriteIdx >= this.playerMapSprites.length) {
                const m = this.mapSpriteBarn.addSprite();
                this.playerMapSprites.push(m);
            }
            const mapSprite = this.playerMapSprites[spriteIdx++];
            mapSprite.pos = v2.copy(pos);
            mapSprite.scale = scale;
            mapSprite.alpha = alpha;
            mapSprite.visible = visible;
            mapSprite.zOrder = zOrder;
            mapSprite.sprite.texture = PIXI.Texture.from(texture);
            mapSprite.sprite.tint = tint;
        };
        const isObjectiveCarrierRole = (role: string) =>
            (this.captureTheFlagMode &&
                (role === "ctf_flag_red" || role === "ctf_flag_blue")) ||
            (this.plantTheBombMode && role === "plant_bomb_carrier");
        const keys = Object.keys(playerBarn.playerStatus);
        for (let i = 0; i < keys.length; i++) {
            const playerStatus = playerBarn.playerStatus[keys[i] as unknown as number];
            const playerId = playerStatus.playerId!;
            const playerInfo = playerBarn.getPlayerInfo(playerId);
            const sameGroup = playerInfo.groupId == activePlayerInfo.groupId;
            let zOrder = 65535 + playerId * 2;
            if (playerId == activePlayerInfo.playerId) {
                zOrder += 65535 * 2;
            }
            const roleDef = RoleDefs[playerStatus.role];
            const customMapIcon = roleDef?.mapIcon;
            if (customMapIcon) {
                zOrder += 65535;
            }
            const ctfRole = isObjectiveCarrierRole(playerStatus.role);
            const bombCarrierRole = playerStatus.role === "plant_bomb_carrier";
            const livePlayer = ctfRole ? playerBarn.getPlayerById(playerId) : null;
            const mapPos =
                ctfRole && livePlayer && !playerStatus.dead
                    ? livePlayer.m_pos
                    : playerStatus.pos;

            // Add the inner dot sprite
            let texture = "player-map-inner.img";
            if (customMapIcon && roleDef.mapIcon?.alive) {
                texture = roleDef.mapIcon.alive;
            }
            if (playerStatus.dead) {
                texture = "skull-outlined.img";
                if (roleDef?.mapIcon?.dead) {
                    texture = roleDef.mapIcon!.dead;
                }
            } else if (playerStatus.downed) {
                texture = sameGroup ? "player-map-inner.img" : "player-map-downed.img";
            }
            const teamColorVision = this.game.m_arenaPrivate || this.spectating;
            let tint = teamColorVision
                ? playerBarn.getTeamColor(playerInfo.teamId)
                : sameGroup
                  ? playerBarn.getGroupColor(playerId)
                  : playerBarn.getTeamColor(playerInfo.teamId);
            const dotTint = tint;
            if (ctfRole) {
                tint = bombCarrierRole
                    ? 0xffffff
                    : (roleDef?.color ?? roleDef?.mapIndicator?.tint ?? tint);
            } else if ((map.factionMode || teamColorVision) && customMapIcon) {
                tint = playerBarn.getTeamColor(playerInfo.teamId);
            }
            const dotScale = device.uiLayout == device.UiLayout.Sm ? 0.15 : 0.2;
            let scale = dotScale;

            if (sameGroup) {
                scale = playerStatus.dead
                    ? dotScale * 1.5
                    : ctfRole
                      ? bombCarrierRole
                          ? dotScale * 0.7
                          : dotScale * 2
                      : customMapIcon
                        ? dotScale * 1.25
                        : dotScale;
            } else {
                scale =
                    playerStatus.dead || playerStatus.downed
                        ? dotScale * 1.25
                        : ctfRole
                          ? bombCarrierRole
                              ? dotScale * 0.7
                              : dotScale * 2
                          : customMapIcon
                            ? dotScale * 1.25
                            : dotScale * 0.75;
            }

            if (ctfRole && !playerStatus.dead && !playerStatus.downed) {
                addSprite(
                    mapPos,
                    dotScale,
                    playerStatus.minimapAlpha!,
                    playerStatus.minimapVisible!,
                    zOrder - 2,
                    "player-map-inner.img",
                    dotTint,
                );
                addSprite(
                    mapPos,
                    scale * 1.35,
                    playerStatus.minimapAlpha!,
                    playerStatus.minimapVisible!,
                    zOrder - 1,
                    texture,
                    0xffffff,
                );
            }

            addSprite(
                mapPos,
                scale,
                playerStatus.minimapAlpha!,
                playerStatus.minimapVisible!,
                zOrder,
                texture,
                tint,
            );

            // Add an outer sprite if this player is in our group
            if (sameGroup) {
                const scale = device.uiLayout == device.UiLayout.Sm ? 0.25 : 0.3;
                const visible = playerStatus.minimapVisible! && !customMapIcon;

                addSprite(
                    mapPos,
                    scale,
                    playerStatus.minimapAlpha!,
                    visible,
                    zOrder - 1,
                    "player-map-outer.img",
                    0xffffff,
                );
            }
        }

        const bombState = this.captureTheFlagScoreState;
        const localTeamId = playerBarn.getPlayerInfo(this.game.m_localId).teamId;
        if (
            this.plantTheBombMode &&
            bombState?.bombPos &&
            localTeamId === bombState.attackerTeamId &&
            (bombState.bombState === PlantTheBombState.AtSpawn ||
                bombState.bombState === PlantTheBombState.Dropped)
        ) {
            addSprite(
                bombState.bombPos,
                device.uiLayout == device.UiLayout.Sm ? 0.12 : 0.14,
                1,
                true,
                65535 * 5,
                "map-planted-bomb.img",
                0xffffff,
            );
        }

        // Hide any sprites that weren't used
        for (let i = this.playerMapSprites.length - 1; i >= spriteIdx; i--) {
            this.playerMapSprites[i].visible = false;
        }
    }

    getMinimapMargin() {
        if (device.uiLayout == device.UiLayout.Sm) {
            return 4;
        }
        return 16;
    }

    getMinimapSize() {
        if (device.uiLayout == device.UiLayout.Sm) {
            return 192;
        }
        return 256;
    }

    getMinimapBorderWidth() {
        if (device.uiLayout == device.UiLayout.Sm) {
            return 1;
        }
        return 4;
    }

    setDeathmatchRoundState(msg: DeathmatchRoundMsg) {
        const container = $("#ui-kill-leaderboard").empty().removeClass("hide-on-mobile");
        $("#ui-kill-leaderboard-title").text("Round scores");
        $("<div>", {
            class: "deathmatch-round-heading",
            text: msg.firstTo
                ? `ROUND ${msg.roundNumber} | FIRST TO ${msg.firstTo}`
                : `ROUND ${msg.roundNumber} | INFINITE`,
        }).appendTo(container);
        for (const { team, teamId, wins } of msg.teams) {
            const row = $("<div>", {
                class: "leaderboard-item deathmatch-team-score",
            }).css(
                "border-left-color",
                helpers.colorToHexString(this.game.m_playerBarn.getTeamColor(teamId)),
            );
            $("<div>", {
                text: msg.firstTo ? `Team ${team}` : team === "A" ? "You" : "Bot",
            }).appendTo(row);
            $("<div>", {
                text: msg.firstTo ? `${wins} / ${msg.firstTo}` : String(wins),
            }).appendTo(row);
            row.toggleClass(
                "deathmatch-team-winner",
                msg.matchOver && team === msg.winner,
            );
            container.append(row);
        }
        if (msg.roundOver) {
            const result = msg.winner
                ? `${msg.firstTo ? `Team ${msg.winner}` : msg.winner === "A" ? "You" : "Bot"} ${!msg.firstTo && msg.winner === "A" ? "win" : "wins"}${msg.matchOver ? " the match" : " the round"}`
                : "Round draw";
            $("<div>", {
                class: "deathmatch-round-status",
                text: msg.matchOver
                    ? result
                    : `${result} | Next round in ${msg.nextRoundIn}s`,
            }).appendTo(container);
        }
    }

    setColorTilesState(msg: ColorTilesMsg) {
        const prev = this.colorTilesState;
        this.colorTilesState = msg;
        this.renderRoundPoints(
            msg,
            prev,
            msg.callNumber === 0
                ? "Stand on the called color! Hold to charge your punch, release to push"
                : "",
            "Everyone fell! No point this round",
        );
    }

    setDeadlyTrailsState(msg: DeadlyTrailsMsg) {
        const prev = this.deadlyTrailsState;
        this.deadlyTrailsState = msg;
        this.renderRoundPoints(
            msg,
            prev,
            msg.phase === DeadlyTrailsPhase.Ready
                ? "Every trail is deadly, even yours! Last rider alive wins"
                : "",
            "Everyone crashed! No point this round",
        );
        if (msg.roundOver || !prev || prev.phase === msg.phase) return;
        if (msg.phase === DeadlyTrailsPhase.Shrink) {
            this.displayAnnouncement("The zone is closing!", 2000);
        }
    }

    renderDeadlyTrailsMap(trails: DeadlyTrailsRenderer, map: Map) {
        const overlay = this.display.deadlyTrailsZone;
        overlay.clear();
        if (!trails.visible || !map.mapLoaded) return;
        const center = v2.create(map.width / 2, map.height / 2);
        const drawSquare = (halfSize: number) => {
            const min = this.getMapPosFromWorldPos(
                v2.add(center, v2.create(-halfSize, halfSize)),
                map,
            );
            const max = this.getMapPosFromWorldPos(
                v2.add(center, v2.create(halfSize, -halfSize)),
                map,
            );
            overlay.drawRect(min.x, min.y, max.x - min.x, max.y - min.y);
        };
        const zone = trails.getZoneHalfSize();
        overlay.beginFill(0x7a1a26);
        drawSquare(DeadlyTrailsConfig.arenaHalfSize);
        overlay.endFill();
        if (zone <= 0) return;
        overlay.lineStyle(2, 0xff2436).beginFill(0x14171f);
        drawSquare(zone);
        overlay.endFill();
        if (trails.zoneTarget > 0 && trails.zoneTarget < zone) {
            overlay.lineStyle(1, 0xffffff, 0.8);
            drawSquare(trails.zoneTarget);
        }
        overlay.lineStyle(0);
    }

    private renderRoundPoints(
        msg: RoundPointsState,
        prev: RoundPointsState | null,
        intro: string,
        drawText: string,
    ) {
        const tiebreak = msg.roundNumber > msg.totalGames;
        const round = tiebreak
            ? "Tiebreaker"
            : `Round ${msg.roundNumber} / ${msg.totalGames}`;

        if (!prev && intro) {
            this.displayAnnouncement(intro, 3000);
        } else if (prev && msg.roundNumber > prev.roundNumber) {
            this.displayAnnouncement(round, 2000);
        } else if (msg.matchOver && !prev?.matchOver) {
            this.displayAnnouncement(
                msg.matchWinner
                    ? `${helpers.htmlEscape(msg.matchWinner)} wins the match!`
                    : "The match is a draw!",
                3500,
            );
        } else if (msg.roundOver && !prev?.roundOver) {
            this.displayAnnouncement(
                msg.roundWinner
                    ? `${helpers.htmlEscape(msg.roundWinner)} wins the round! +1 point`
                    : drawText,
                2500,
            );
        }

        $("#ui-kill-leaderboard-title").text(`${round} · Points`);
        const container = $("#ui-kill-leaderboard").empty().removeClass("hide-on-mobile");
        msg.standings.forEach(({ name, points, color }, index) => {
            const row = $("<div>", { class: "leaderboard-item" });
            if (color !== undefined) {
                row.addClass("deathmatch-team-score").css(
                    "border-left-color",
                    helpers.colorToHexString(DeadlyTrailsColors[color].color),
                );
            }
            $("<div>", { text: `${index + 1}. ${name}` }).appendTo(row);
            $("<div>", { text: `${points} ${points === 1 ? "pt" : "pts"}` }).appendTo(
                row,
            );
            container.append(row);
        });
        let status = `${msg.aliveCount} left`;
        if (msg.matchOver) {
            status = msg.matchWinner ? `${msg.matchWinner} wins the match` : "Match draw";
        } else if (msg.roundOver) {
            status = `Next round in ${msg.nextRoundIn}s`;
        }
        $("<div>", { class: "deathmatch-round-status", text: status }).appendTo(
            container,
        );
    }

    setZoneDeathmatchState(msg: ZoneDeathmatchMsg) {
        const prev = this.zoneDeathmatchState;
        this.zoneDeathmatchState = msg;

        if (prev && msg.roundNumber > prev.roundNumber) {
            this.displayAnnouncement(
                `Game ${msg.roundNumber} of ${msg.totalGames} - fight!`,
                2500,
            );
        } else if (msg.matchOver && !prev?.matchOver) {
            this.displayAnnouncement(
                `${msg.matchWinner || "Nobody"} wins the match!`,
                3500,
            );
        } else if (msg.respawnsClosed && prev && !prev.respawnsClosed) {
            this.displayAnnouncement("Respawns closed - last one standing wins!", 3500);
        }

        $("#ui-kill-leaderboard-title").text(
            `Game ${msg.roundNumber} / ${msg.totalGames} · Points`,
        );
        this.renderZoneDeathmatchStatus();
    }

    renderZoneDeathmatchStatus() {
        const msg = this.zoneDeathmatchState;
        if (!msg || this.game.m_privateMiniGame !== "zone_deathmatch") return;
        const container = $("#ui-kill-leaderboard").empty().removeClass("hide-on-mobile");

        msg.standings.slice(0, 5).forEach(({ name, halfPoints }, index) => {
            const row = $("<div>", { class: "leaderboard-item" });
            $("<div>", { text: `${index + 1}. ${name}` }).appendTo(row);
            $("<div>", { text: `${halfPoints / 2} pts` }).appendTo(row);
            container.append(row);
        });

        let status = msg.respawnsClosed ? "Respawns closed" : "Respawns on";
        if (msg.matchOver) {
            status = `${msg.matchWinner || "Nobody"} wins the match`;
        } else if (msg.roundOver) {
            status = `Next game in ${msg.nextRoundIn}s`;
        }
        $("<div>", { class: "deathmatch-round-status", text: status }).appendTo(
            container,
        );
    }

    updateLeaderboard(players: LeaderboardMsg["players"]) {
        if (
            this.game.m_deathmatchFirstTo > 0 ||
            isBotDuelMiniGame(this.game.m_privateMiniGame)
        )
            return;
        if (
            this.game.m_privateMiniGame === "zone_deathmatch" ||
            this.game.m_privateMiniGame === "color_tiles" ||
            this.game.m_privateMiniGame === "deadly_trails"
        )
            return;
        if (!players.length) return;

        const container = $("#ui-kill-leaderboard");

        container.empty();

        players.slice(0, 5).forEach((p, index) => {
            const item = $("<div>").addClass("leaderboard-item");
            $("<div>")
                .text(`${index + 1}. ${p.name}`)
                .appendTo(item);
            const gunGame = this.game.m_privateMiniGame === "gun_game";
            $("<div>")
                .text(gunGame ? `${p.kills}/${GunGameWeapons.length}` : p.kills)
                .appendTo(item);
            if (gunGame) {
                const weapon =
                    GunGameWeapons[Math.min(p.kills, GunGameWeapons.length - 1)];
                const def = GameObjectDefs[weapon];
                const name =
                    def.type === "gun" || def.type === "melee" ? def.name : weapon;
                item.children()
                    .first()
                    .append(
                        $("<small>", {
                            class: "gun-game-weapon",
                            text: p.kills >= GunGameWeapons.length ? "Winner" : name,
                        }),
                    );
            }
            container.append(item);
        });
    }

    clearLeaderboard() {
        $("#ui-kill-leaderboard").empty().addClass("hide-on-mobile");
    }

    clearAmongUsTaskMapMarkers() {
        for (const marker of this.amongUsTaskMapMarkers.values()) {
            marker.free();
        }
        this.amongUsTaskMapMarkers.clear();
    }

    updateAmongUsTaskMapMarkers(map: Map, completedTasks: ReadonlySet<AmongUsTaskId>) {
        if (!map.getMapDef().gameMode.amongUsMode) {
            if (this.amongUsTaskMapMarkers.size > 0) {
                this.clearAmongUsTaskMapMarkers();
            }
            return;
        }

        const activeStationIds = new Set<string>();
        for (let objectIdx = 0; objectIdx < map.mapData.objects.length; objectIdx++) {
            const object = map.mapData.objects[objectIdx];
            const buildingDef = MapObjectDefs[object.type];
            if (!buildingDef || buildingDef.type !== "building") continue;

            const rotation = math.oriToRad(object.ori);
            for (
                let stationIdx = 0;
                stationIdx < buildingDef.mapObjects.length;
                stationIdx++
            ) {
                const station = buildingDef.mapObjects[stationIdx];
                if (typeof station.type !== "string") continue;

                const stationDef = MapObjectDefs[station.type];
                if (
                    !stationDef ||
                    stationDef.type !== "obstacle" ||
                    !stationDef.amongUsTask ||
                    completedTasks.has(stationDef.amongUsTask)
                ) {
                    continue;
                }

                const stationId = `${objectIdx}:${stationIdx}`;
                activeStationIds.add(stationId);
                let marker = this.amongUsTaskMapMarkers.get(stationId);
                if (!marker) {
                    marker = this.mapSpriteBarn.addSprite();
                    marker.scale = device.uiLayout == device.UiLayout.Sm ? 0.18 : 0.24;
                    marker.zOrder = 100;
                    marker.sprite.texture = PIXI.Texture.from(
                        PingDefs.ping_danger.mapTexture!,
                    );
                    marker.sprite.tint = 0xe3262e;
                    this.amongUsTaskMapMarkers.set(stationId, marker);
                }
                marker.pos = v2.add(
                    object.pos,
                    v2.rotate(v2.mul(station.pos, object.scale), rotation),
                );
                marker.visible = true;
            }
        }

        for (const [stationId, marker] of this.amongUsTaskMapMarkers) {
            if (!activeStationIds.has(stationId)) {
                marker.free();
                this.amongUsTaskMapMarkers.delete(stationId);
            }
        }
    }

    createPing(
        pingType: string,
        pos: Vec2,
        playerId: number,
        activePlayerId: number,
        playerBarn: PlayerBarn,
    ) {
        const pingDef = PingDefs[pingType];
        if (pingDef) {
            const createPingSprite = (scale: number, tint: number) => {
                const s = this.mapSpriteBarn.addSprite();
                s.pos = v2.copy(pos);
                s.scale = scale;
                s.lifetime = pingDef.mapLife!;
                s.pulse = false;
                s.zOrder = 100;
                s.sprite.texture = PIXI.Texture.from(pingDef.mapTexture!);
                s.sprite.tint = tint;
                return s;
            };
            const createPulseSprite = (tint: number) => {
                const s = this.mapSpriteBarn.addSprite();
                s.pos = v2.copy(pos);
                s.scale = 0;
                s.lifetime = pingDef.pingLife!;
                s.pulse = true;
                s.zOrder = 99;
                s.sprite.texture = PIXI.Texture.from("ping-map-pulse.img");
                s.sprite.tint = tint;
                return s;
            };
            if (pingDef.mapEvent) {
                // Map-event pings free themselves after they are finished;
                // there's no limit to the number that an occur simultaneously.
                const scale =
                    pingDef.mapScale ??
                    (device.uiLayout == device.UiLayout.Sm ? 0.15 : 0.2) * 1.5;
                createPingSprite(scale, pingDef.tint!).release();

                if (pingDef.pingLife) {
                    createPulseSprite(pingDef.tint!).release();
                }
            } else {
                //
                // Player pings
                //

                // Figure out which tint to use by determining if this player
                // is in our group; if they are use their group color.
                // Otherwise, use their team color.
                // Faction leaders get a special color.
                let tint = 0xffffff;
                const activePlayerInfo = playerBarn.getPlayerInfo(activePlayerId);
                const playerInfo = playerBarn.getPlayerInfo(playerId);
                const playerStatus = playerBarn.getPlayerStatus(playerId);
                if (activePlayerInfo && playerInfo && playerStatus) {
                    if (playerStatus.role == "leader") {
                        // Use a special color if they are a faction leader
                        tint = 0x00ff00;
                    } else if (activePlayerInfo.groupId == playerInfo.groupId) {
                        // Use group color
                        tint = playerBarn.getGroupColor(playerId);
                    } else {
                        // Use the team color
                        tint = playerBarn.getTeamColor(playerInfo.teamId);
                    }
                }

                // Store ping sprites per-player so we can cancel the most recent
                if (!this.playerPingSprites[playerId]) {
                    this.playerPingSprites[playerId] = [];
                }

                // Free the most recently created ping sprites
                const pingSprites = this.playerPingSprites[playerId];
                for (let i = 0; i < pingSprites.length; i++) {
                    pingSprites[i].free();
                }

                // Create new ping sprites for this player
                const scale = device.uiLayout == device.UiLayout.Sm ? 0.15 : 0.2;
                const pingSprite = createPingSprite(scale, tint);
                const pulseSprite = createPulseSprite(tint);
                pingSprites.push(pingSprite);
                pingSprites.push(pulseSprite);
            }
        }
    }

    /* not used? */
    updateMapSprite(
        mapSprite: any,
        sprite: PIXI.Sprite,
        spriteVisible: boolean,
        dt: number,
    ) {
        if (mapSprite.displayed) {
            if (mapSprite.life != undefined) {
                mapSprite.life -= dt;
                mapSprite.displayed = mapSprite.life > 0;
                // Quickfades
                if (mapSprite.maxLife - mapSprite.life < 0.1) {
                    sprite.alpha = (mapSprite.maxLife - mapSprite.life) / 0.1;
                } else if (mapSprite.life < 0.5) {
                    sprite.alpha = math.max(mapSprite.life / 0.5, 0);
                } else {
                    sprite.alpha = 1;
                }
            }
            if (mapSprite.pulse && mapSprite.displayed) {
                mapSprite.scale = mapSprite.scale + dt / 2.5;
                sprite.scale.set(mapSprite.scale, mapSprite.scale);
            }
            sprite.visible = spriteVisible && sprite.alpha > 0;
        }
    }

    updateMapIndicators(data: MapIndicator[]) {
        this.mapIndicatorBarn.updateIndicatorData(data);
    }

    getMapPosFromWorldPos(worldPos: Vec2, map: Map) {
        const xPos =
            this.mapSprite.x -
            this.mapSprite.width / 2 +
            (worldPos.x / map.width) * this.mapSprite.width;
        const yPos =
            this.mapSprite.y +
            this.mapSprite.height / 2 -
            (worldPos.y / map.height) * this.mapSprite.height;
        return v2.create(xPos, yPos);
    }

    getWorldPosFromMapPos(screenPos: Vec2, map: Map, camera: Camera): Vec2 {
        let insideMap = false;
        if (this.bigmapDisplayed) {
            const xBuffer = (camera.m_screenWidth - this.mapSprite.width) / 2;
            let yBuffer = (camera.m_screenHeight - this.mapSprite.height) / 2;
            if (device.uiLayout == device.UiLayout.Sm && !device.isLandscape) {
                yBuffer = 0;
            }
            insideMap =
                screenPos.x > xBuffer &&
                screenPos.x < camera.m_screenWidth - xBuffer &&
                screenPos.y > yBuffer &&
                screenPos.y < camera.m_screenHeight - yBuffer;
        } else if (this.minimapDisplayed) {
            const thisMinimapSize = this.getMinimapSize();
            const thisMinimapMargin = this.getMinimapMargin();
            const minimapSize = thisMinimapSize * this.screenScaleFactor;
            const halfSize = (minimapSize + thisMinimapMargin) * 0.5;
            insideMap =
                screenPos.x > this.minimapPos.x - halfSize &&
                screenPos.x < this.minimapPos.x + halfSize &&
                screenPos.y > this.minimapPos.y - halfSize &&
                screenPos.y < this.minimapPos.y + halfSize;
        }
        if (insideMap) {
            const mapOrigin = v2.create(
                this.mapSprite.x - this.mapSprite.width / 2,
                this.mapSprite.y + this.mapSprite.height / 2,
            );
            const xWorldPos =
                ((screenPos.x - mapOrigin.x) / this.mapSprite.width) * map.width;
            const yWorldPos =
                ((mapOrigin.y - screenPos.y) / this.mapSprite.height) * map.height;
            return v2.create(xWorldPos, yWorldPos);
        }
        // @ts-expect-error why? just why?
        return false;
    }

    hideAll() {
        this.gameElem.css("display", "none");
    }

    showAll() {
        this.gameElem.css("display", "block");
    }

    setLocalKills(kills: number) {
        this.playerKills.html(kills);
    }

    removeAds() {
        SDK.removeAllAds();
    }

    refreshMainPageAds() {
        const ads = ["728x90"];

        if (SDK.isCrazyGames) {
            for (let i = 0; i < ads.length; i++) {
                SDK.requestAd(ads[i]);
            }
        }

        SDK.showStickyAd();
    }

    clearUI() {
        this.m_pieTimer.stop();
        // @ts-expect-error not used anywhere, should be removed, I think.
        this.curAction = {
            type: Action.None,
        };
        this.displayMapLarge(true);
        this.displayMiniMap();
        this.clearStatsElems();
        this.clearTeamUI();
        this.toggleEscMenu(true);
        this.toggleLocalStats(true);
        this.visibilityMode = 0;
        this.spectatorCount = 0;
        this.setLocalKills(0);
    }

    beginSpectating(targetId = 0) {
        this.specBegin = true;
        this.specTargetId = targetId;
    }

    hideStats() {
        this.displayingStats = false;
        this.statsMain.css("display", "none");
        this.statsElem.stop().css({
            display: "none",
            opacity: 0,
        });
        this.statsContents.stop().hide();
        SDK.hideStickyAd();
    }

    teamModeToString(teamMode: TeamMode) {
        const l10nMap = {
            unknown: "game-rank",
            [TeamMode.Solo]: "game-solo-rank",
            [TeamMode.Duo]: "game-duo-rank",
            [TeamMode.Squad]: "game-squad-rank",
            [TeamMode.Ten]: "game-squad-rank",
            [TeamMode.Fifteen]: "game-squad-rank",
        };
        const val = l10nMap[teamMode] || l10nMap.unknown;
        return this.localization.translate(val);
    }

    getTitleVictoryText(spectatingAnotherTeam: boolean, gameMode: MapDef["gameMode"]) {
        if (spectatingAnotherTeam) {
            return `${this.spectatedPlayerName} ${this.localization.translate(
                "game-won-the-game",
            )}`;
        }
        let chickenTxt = "game-chicken";
        if (gameMode.turkeyMode) {
            chickenTxt = "game-turkey";
        }
        return this.localization.translate(chickenTxt);
    }

    getTitleDefeatText(teamMode: TeamMode, spectatingAnotherTeam: boolean) {
        if (spectatingAnotherTeam) {
            return `${this.spectatedPlayerName} ${this.localization.translate(
                "game-player-died",
            )}.`;
        }
        if (teamMode > TeamMode.Solo) {
            return this.localization.translate("game-team-eliminated");
        }
        return `${this.localization.translate(
            "game-You",
        )} ${this.localization.translate("game-you-died")}.`;
    }

    getAmongUsTitleText(localRole: string, victory: boolean) {
        if (victory) {
            return this.localization.translate("game-among-us-you-won") || "You won";
        }
        if (localRole === "crewmate") {
            return (
                this.localization.translate("game-among-us-impostor-won") ||
                "IMPOSTOR won"
            );
        }
        if (localRole === "impostor") {
            return (
                this.localization.translate("game-among-us-crewmates-won") ||
                "CREWMATES won"
            );
        }
        return this.localization.translate("game-team-eliminated");
    }

    getAmongUsTitleClass(localRole: string, victory: boolean) {
        if (victory) return "ui-stats-header-title-among-us-win";
        if (localRole === "crewmate") {
            return "ui-stats-header-title-among-us-impostor";
        }
        if (localRole === "impostor") {
            return "ui-stats-header-title-among-us-crewmate";
        }
        return "";
    }

    getOverviewElems(
        teamMode: TeamMode,
        teamRank: number,
        teamKills: number,
        factionMode: boolean,
    ) {
        if (factionMode) {
            const redTeamTxt = this.localization.translate("game-red-team");
            const blueTeamTxt = this.localization.translate("game-blue-team");
            return `<div class="ui-stats-header-right ui-stats-header-red-team"><span class="ui-stats-header-stat">${redTeamTxt} </span><span class="ui-stats-header-value">${this.playersAliveRedCounter}</span></div><div class="ui-stats-header-left ui-stats-header-blue-team"><span class="ui-stats-header-stat">${blueTeamTxt} </span><span class="ui-stats-header-value">${this.playersAliveBlueCounter}</span></div>`;
        }
        if (teamMode == TeamMode.Solo) {
            return `<div><span class="ui-stats-header-stat">${this.teamModeToString(
                teamMode,
            )} </span><span class="ui-stats-header-value">#${teamRank}</span></div>`;
        }
        return `<div class="ui-stats-header-right"><span class="ui-stats-header-stat">${this.teamModeToString(
            teamMode,
        )} </span><span class="ui-stats-header-value">#${teamRank}</span></div><div class="ui-stats-header-left"><span class="ui-stats-header-stat">${this.localization.translate(
            "game-team-kills",
        )} </span><span class="ui-stats-header-value">${teamKills}</span></div>`;
    }

    quitGame() {
        this.game.m_gameOver = true;
        this.refreshMainPageAds();
        this.game.onQuit();
    }

    showStats(
        playerStats: Array<PlayerStatsMsg["playerStats"]>,
        teamId: number,
        teamRank: number,
        winningTeamId: number,
        gameOver: boolean,
        localTeamId: number,
        teamMode: TeamMode,
        spectating: boolean,
        playerBarn: PlayerBarn,
        _audioManager: AudioManager,
        map: Map,
        ui2: UiManager2,
    ) {
        const localStats = playerStats.find(
            (stats) => stats.playerId === this.game.m_localId,
        );
        const amongUsMode = Boolean(map.getMapDef().gameMode.amongUsMode);
        const captureTheFlagMode =
            Boolean(map.getMapDef().gameMode.captureTheFlag) &&
            this.game.m_privateMiniGame !== "king_of_the_hill" &&
            this.game.m_privateMiniGame !== "domination" &&
            this.game.m_privateMiniGame !== "plant_the_bomb";
        const kingOfTheHillMode = this.game.m_privateMiniGame === "king_of_the_hill";
        const dominationMode = this.game.m_privateMiniGame === "domination";
        const plantTheBombMode = this.game.m_privateMiniGame === "plant_the_bomb";
        if (
            (amongUsMode ||
                plantTheBombMode ||
                this.game.m_deathmatchFirstTo > 0 ||
                isBotDuelMiniGame(this.game.m_privateMiniGame) ||
                this.game.m_privateMiniGame === "zone_deathmatch" ||
                this.game.m_privateMiniGame === "color_tiles" ||
                this.game.m_privateMiniGame === "deadly_trails") &&
            !gameOver &&
            localStats?.dead
        ) {
            this.beginSpectating();
            this.clearStatsElems();
            this.hideStats();
            return;
        }
        // If we're spectating a team that's not our own, and the game isn't over yet,
        // don't display the stats screen again.
        if (!spectating || teamId == localTeamId || gameOver) {
            const statsVisible =
                Number.parseFloat(this.statsElem.css("opacity")) > 0 ||
                Number.parseFloat(this.statsContents.css("opacity")) > 0;
            const updatingStats =
                this.displayingStats &&
                this.statsMain.css("display") !== "none" &&
                statsVisible;
            this.toggleEscMenu(true);
            this.displayingStats = true;
            this.m_pieTimer.stop();
            this.displayMapLarge(true);
            this.clearStatsElems();
            this.setSpectating(false, teamMode);

            this.removeAds();
            this.statsMain.css("display", "block");
            this.statsLogo.css("display", amongUsMode ? "block" : "none");
            this.statsContents.toggleClass("ui-stats-battle-results", !amongUsMode);

            this.statsContentsContainer.css({
                top: "",
            });
            this.statsInfoBox.css({
                height: "",
            });

            const victory = localTeamId == winningTeamId;
            const statsDelay = updatingStats ? 0 : victory ? 1750 : 2500;

            if (!updatingStats) {
                this.setBannerAd(statsDelay, ui2);
            }

            const isLocalTeamWinner =
                localTeamId == winningTeamId || (spectating && winningTeamId == teamId);
            const localRole =
                playerBarn.getPlayerInfo(this.game.m_localId).amongUsRole || "";
            const titleClass = amongUsMode
                ? this.getAmongUsTitleClass(localRole, isLocalTeamWinner)
                : "";
            const S = amongUsMode
                ? this.getAmongUsTitleText(localRole, isLocalTeamWinner)
                : (captureTheFlagMode ||
                        kingOfTheHillMode ||
                        dominationMode ||
                        plantTheBombMode) &&
                    gameOver
                  ? winningTeamId === 1
                      ? "Red Team Won"
                      : winningTeamId === 2
                        ? "Blue Team Won"
                        : "Red and Blue Tied"
                  : "Battle Results";
            const orderedPlayerStats = [...playerStats].sort((a, b) => {
                if (a.dead !== b.dead) return a.dead ? 1 : -1;
                if (a.timeAlive !== b.timeAlive) return b.timeAlive - a.timeAlive;
                if (a.kills !== b.kills) return b.kills - a.kills;
                return a.playerId - b.playerId;
            });
            let teamKills = 0;
            for (let i = 0; i < orderedPlayerStats.length; i++) {
                const stats = orderedPlayerStats[i];
                const playerInfo = playerBarn.getPlayerInfo(stats.playerId);
                if (playerInfo.teamId == teamId) {
                    teamKills += stats.kills;
                }
            }
            const z = this.getOverviewElems(
                teamMode,
                teamRank,
                teamKills,
                map.getMapDef().gameMode.factionMode! ||
                    captureTheFlagMode ||
                    kingOfTheHillMode ||
                    dominationMode ||
                    plantTheBombMode,
            );
            const I = $("<div/>").append(
                $("<div/>", {
                    class: `ui-stats-header-title${titleClass ? ` ${titleClass}` : ""}`,
                    html: S,
                }),
            );
            if (
                amongUsMode ||
                map.getMapDef().gameMode.factionMode ||
                captureTheFlagMode ||
                kingOfTheHillMode ||
                dominationMode ||
                plantTheBombMode
            ) {
                I.append(
                    $("<div/>", {
                        class: "ui-stats-header-overview",
                        html: z,
                    }),
                );
            }
            this.statsHeader.html(I as unknown as HTMLElement);
            this.statsInfoBox.addClass("ui-stats-info-box-list");
            this.statsInfoBox.append(
                $("<div/>", {
                    class: "ui-stats-player-row ui-stats-player-row-header ui-stats-player-row-header-small",
                })
                    .append($("<div/>"))
                    .append($("<div/>", { html: "battle" }))
                    .append($("<div/>", { html: "damage" }))
                    .append($("<div/>", { html: "damage" }))
                    .append($("<div/>", { html: "survival" })),
            );
            this.statsInfoBox.append(
                $("<div/>", {
                    class: "ui-stats-player-row ui-stats-player-row-header",
                })
                    .append($("<div/>", { html: "player" }))
                    .append($("<div/>", { html: "kills" }))
                    .append($("<div/>", { html: "done" }))
                    .append($("<div/>", { html: "taken" }))
                    .append($("<div/>", { html: "time" })),
            );
            const alivePlayerIds = new Set(
                orderedPlayerStats
                    .filter((stats) => !stats.dead)
                    .map((stats) => stats.playerId),
            );
            const rankByPlayerId = new globalThis.Map<number, number>();
            if (teamMode == TeamMode.Solo) {
                let nextRank = alivePlayerIds.size + 1;
                for (let i = 0; i < orderedPlayerStats.length; i++) {
                    const stats = orderedPlayerStats[i];
                    rankByPlayerId.set(stats.playerId, stats.dead ? nextRank++ : 1);
                }
            } else {
                const aliveTeamKeys = new Set<number>();
                for (const stats of orderedPlayerStats) {
                    if (stats.dead) continue;
                    const info = playerBarn.getPlayerInfo(stats.playerId);
                    aliveTeamKeys.add(
                        map.getMapDef().gameMode.factionMode || !info.groupId
                            ? info.teamId
                            : info.groupId,
                    );
                }

                const rankByTeamKey = new globalThis.Map<number, number>();
                let nextRank = aliveTeamKeys.size + 1;
                for (const stats of orderedPlayerStats) {
                    const info = playerBarn.getPlayerInfo(stats.playerId);
                    const teamKey =
                        map.getMapDef().gameMode.factionMode || !info.groupId
                            ? info.teamId
                            : info.groupId;
                    if (!rankByTeamKey.has(teamKey)) {
                        rankByTeamKey.set(teamKey, stats.dead ? nextRank++ : 1);
                    }
                    rankByPlayerId.set(stats.playerId, rankByTeamKey.get(teamKey)!);
                }
            }
            for (let C = 0; C < orderedPlayerStats.length; C++) {
                const stats = orderedPlayerStats[C];
                const playerInfo = playerBarn.getPlayerInfo(stats.playerId);
                const D = humanizeTime(stats.timeAlive);
                const rankText = !stats.dead
                    ? gameOver
                        ? "#1"
                        : "?"
                    : `#${rankByPlayerId.get(stats.playerId) ?? C + 1}`;
                const spectateTargetId = stats.dead
                    ? alivePlayerIds.has(stats.killerId)
                        ? stats.killerId
                        : 0
                    : stats.playerId;
                const playerNameHtml =
                    playerBarn.getPlayerNameHtml(
                        stats.playerId,
                        this.game.m_localId,
                        false,
                    ) || helpers.htmlEscape(stats.name || `Player${stats.playerId}`);
                const B = $("<div/>", {
                    class: `ui-stats-player-row${stats.dead ? " ui-stats-info-status" : ""}${
                        stats.playerId == this.game.m_localId
                            ? " ui-stats-player-row-current"
                            : ""
                    }`,
                });
                B.append(
                    $("<div/>", {
                        class: "ui-stats-player-rank",
                        html: rankText,
                    }),
                )
                    .append(
                        $("<div/>", {
                            class: "ui-stats-info-player-name",
                            html: playerNameHtml,
                        }),
                    )
                    .append(
                        $("<div/>", {
                            class: `ui-stats-player-spectate-icon${
                                spectateTargetId
                                    ? ""
                                    : " ui-stats-player-spectate-disabled"
                            }`,
                        }).on("click", () => {
                            if (spectateTargetId) {
                                this.beginSpectating(spectateTargetId);
                                this.hideStats();
                            }
                        }),
                    )
                    .append($("<div/>", { html: `${stats.kills}` }))
                    .append($("<div/>", { html: stats.damageDealt }))
                    .append($("<div/>", { html: stats.damageTaken }))
                    .append($("<div/>", { html: D }));
                if (map.getMapDef().gameMode.factionMode && gameOver) {
                    switch (C) {
                        case 1:
                            B.append(
                                $("<div/>", {
                                    class: "ui-stats-info-player-badge ui-stats-info-player-red-leader",
                                }),
                            );
                            break;
                        case 2:
                            B.append(
                                $("<div/>", {
                                    class: "ui-stats-info-player-badge ui-stats-info-player-blue-leader",
                                }),
                            );
                            break;
                        case 3: {
                            const R =
                                playerInfo.teamId == 1
                                    ? "ui-stats-info-player-red-ribbon"
                                    : "ui-stats-info-player-blue-ribbon";
                            B.append(
                                $("<div/>", {
                                    class: `ui-stats-info-player-badge ${R}`,
                                }),
                            );
                        }
                    }
                }
                this.statsInfoBox.append(B);
            }
            const localKillerId = localStats?.killerId ?? 0;
            const findKillerButton = $("<a/>", {
                class: `ui-stats-find-killer menu-option${
                    localKillerId ? "" : " btn-disabled"
                }`,
                html: "Find Killer",
            });
            findKillerButton.on("click", () => {
                if (localKillerId) {
                    this.beginSpectating(localKillerId);
                    this.hideStats();
                }
            });
            this.statsOptions.append(findKillerButton);
            const restartButton = $("<a/>", {
                class: "ui-stats-restart ui-stats-play-again menu-option",
                html: "Play Again",
            });
            restartButton.on("click", () => {
                SDK.requestFullscreenAd(() => {
                    this.quitGame();
                });
            });
            this.statsOptions.append(restartButton);
            if (gameOver || this.waitingForPlayers) {
                restartButton.css({ left: "" });
            }

            let elemIdx = 0;
            const elemFadeTime = 500;
            const elemDelay = 250 / math.max(1, orderedPlayerStats.length);
            const baseDelay = 750 / math.max(1, orderedPlayerStats.length);
            if (updatingStats) {
                this.statsInfoBox.children().css("opacity", 1);
                this.statsInfoBox.children().children().css("opacity", 1);
                this.statsOptions.children().show();
                this.statsElem.stop().css({
                    display: "block",
                    opacity: 1,
                });
                this.statsContents.stop().css({
                    display: "block",
                    opacity: 1,
                });
                return;
            }
            this.statsInfoBox.children().each((idx, elem) => {
                const e = $(elem);
                e.css("opacity", 0);
                e.delay(statsDelay + baseDelay + (elemIdx + idx) * elemDelay).animate(
                    {
                        opacity: 1,
                    },
                    elemFadeTime,
                    () => {
                        e.children().each((idx, elem) => {
                            $(elem)
                                .delay(idx * elemDelay)
                                .animate(
                                    {
                                        opacity: 1,
                                    },
                                    elemFadeTime,
                                );
                        });
                    },
                );
                e.children().each((_idx, elem) => {
                    $(elem).css("opacity", 0);
                    elemIdx++;
                });
                elemIdx++;
            });

            this.statsOptions.children().each((idx, elem) => {
                const e = $(elem);
                e.hide();
                const delay = statsDelay + baseDelay + (elemIdx + idx) * elemDelay + 500;
                e.delay(delay).fadeIn(elemFadeTime);
                elemIdx++;
            });

            this.statsElem.stop();
            this.statsElem.css("display", "block");
            this.statsElem.delay(statsDelay).animate(
                {
                    opacity: 1,
                },
                1000,
            );

            this.statsContents.stop();
            this.statsContents.css("display", "block");
            this.statsContents.delay(statsDelay).animate(
                {
                    opacity: 1,
                },
                1000,
            );
        }
    }

    clearStatsElems() {
        this.statsHeader.empty();
        this.statsInfoBox.empty();
        this.statsInfoBox.removeClass("ui-stats-info-box-list");
        this.statsContents.removeClass("ui-stats-battle-results");
        this.statsOptions.empty();
        this.statsAds.css("display", "none");
        this.statsContents.stop();
        this.statsContents.css({
            display: "none",
            opacity: 0,
        });
        this.statsElem.stop();
        this.statsElem.css({
            display: "none",
            opacity: 0,
        });
        this.statsMain.css("display", "none");
    }

    showTeamAd(playerStats: PlayerStatsMsg["playerStats"], _ui2Manager: unknown) {
        const amongUsMode = Boolean(this.game.m_map.getMapDef().gameMode.amongUsMode);
        const plantTheBombMode = this.game.m_privateMiniGame === "plant_the_bomb";
        if (
            (amongUsMode ||
                plantTheBombMode ||
                this.game.m_deathmatchFirstTo > 0 ||
                isBotDuelMiniGame(this.game.m_privateMiniGame) ||
                this.game.m_privateMiniGame === "zone_deathmatch" ||
                this.game.m_privateMiniGame === "color_tiles" ||
                this.game.m_privateMiniGame === "deadly_trails") &&
            !this.game.m_gameOver &&
            playerStats.dead
        ) {
            this.beginSpectating();
            this.setSpectating(true, this.game.teamMode);
            this.clearStatsElems();
            this.hideStats();
            return;
        }
        this.toggleEscMenu(true);
        this.displayMapLarge(true);
        this.clearStatsElems();
        this.statsMain.css("display", "block");
        this.statsLogo.css("display", "none");
        this.m_pieTimer.stop();
        this.displayingStats = true;
        this.statsHeader.html(
            (() => {
                let t = this.localization.translate("game-You");
                t += " ";
                t += this.localization.translate("game-you-died");
                t += ".";
                let a = `<div><span class="ui-stats-header-stat">${this.localization.translate(
                    "game-kills",
                )} </span>`;
                a += `<span class="ui-stats-header-value">${playerStats.kills}</span></div>`;
                return $("<div/>", {
                    class: "",
                })
                    .append(
                        $("<div/>", {
                            class: "ui-stats-header-title",
                            html: t,
                        }),
                    )
                    .append(
                        $("<div/>", {
                            class: "ui-stats-header-overview",
                            html: a,
                        }),
                    ) as unknown as HTMLElement;
            })(),
        );
        this.statsContentsContainer.css({
            top: "10%",
        });
        this.statsInfoBox.css({
            height: 0,
        });
        const a = $("<a/>", {
            class: "ui-stats-restart btn-green btn-darken menu-option",
            html: this.localization.translate("game-play-new-game"),
        });
        a.on("click", () => {
            SDK.requestFullscreenAd(() => {
                this.quitGame();
            });
        });
        this.statsOptions.append(a);
        a.css({
            left: device.uiLayout != device.UiLayout.Sm || device.tablet ? -72 : -46,
        });
        const i = $("<a/>", {
            class: "btn-green btn-darken menu-option ui-stats-spectate",
            html: this.localization.translate("game-spectate"),
        });
        i.on("click", () => {
            this.beginSpectating();
        });
        this.statsOptions.append(i);
        let elemIdx = 0;

        this.statsOptions.children().each((idx, elem) => {
            const e = $(elem);
            e.hide();
            const delay = 4100 + (elemIdx + idx) * 300 + 300;
            e.delay(delay).fadeIn(750);
            elemIdx++;
        });

        this.statsElem.stop();
        this.statsElem.css("display", "block");
        this.statsElem.delay(2500).animate(
            {
                opacity: 1,
            },
            1000,
        );
        this.statsContents.stop();
        this.statsContents.css("display", "block");
        this.statsContents.delay(2500).animate(
            {
                opacity: 1,
            },
            1000,
        );
    }

    setBannerAd(time: number, ui2: UiManager2) {
        let delay = Math.max(time - 150, 0);
        setTimeout(() => {
            const bannerAd = $("#ui-stats-ad-container-desktop");
            bannerAd.css("display", "inline-block");
            SDK.showStickyAd();

            ui2.hideKillMessage();
        }, delay);
    }

    setSpectateTarget(
        targetId: number,
        localId: number,
        teamMode: TeamMode,
        playerBarn: PlayerBarn,
    ) {
        if (targetId != this.spectatedPlayerId) {
            this.setSpectating(true, teamMode);
            const name = playerBarn.getPlayerName(targetId, localId, false);
            this.spectatedPlayerId = targetId;
            this.spectatedPlayerName = helpers.htmlEscape(name);
            this.spectatedPlayerText
                .find("#spectate-player")
                .html(this.spectatedPlayerName);
            this.actionSeq = -1;
            this.m_pieTimer.stop();
        }
    }

    setSpectating(spectating: boolean, teamMode?: TeamMode) {
        if (!spectating) {
            this.specBegin = false;
            this.specTargetId = 0;
            this.specNext = false;
            this.specPrev = false;
            this.spectatedPlayerId = 0;
        }

        const freeCameraAvailable =
            spectating && this.game.m_arenaPrivate && this.game.m_spectatorOnly;
        if (this.specFreeCameraButtonVisible !== freeCameraAvailable) {
            this.specFreeCameraButtonVisible = freeCameraAvailable;
            this.specFreeCameraButton.css(
                "display",
                freeCameraAvailable ? "block" : "none",
            );
        }
        if (!freeCameraAvailable) {
            this.setFreeCamera(false);
        }

        if (this.spectating != spectating) {
            this.spectating = spectating;
            if (this.spectating) {
                this.spectateMode.css("display", "block");
                $(".ui-zoom").removeClass("ui-zoom-hover");
                const hideSpec = teamMode == TeamMode.Solo;
                this.specPrevButton.css("display", hideSpec ? "none" : "block");
                this.specNextButton.css("display", hideSpec ? "none" : "block");
                this.hideStats();
            } else {
                this.spectateMode.css("display", "none");
                $(".ui-zoom").addClass("ui-zoom-hover");
            }
        }
    }

    setFreeCamera(enabled: boolean) {
        this.specFreeCamera =
            enabled && this.game.m_arenaPrivate && this.game.m_spectatorOnly;
        const labelKey = this.specFreeCamera ? "game-follow-player" : "game-free-camera";
        if (this.specFreeCameraLabelKey !== labelKey) {
            this.specFreeCameraLabelKey = labelKey;
            this.specFreeCameraButton
                .attr("data-l10n", labelKey)
                .html(this.localization.translate(labelKey));
        }
        if (this.specFreeCameraLayerVisible !== this.specFreeCamera) {
            this.specFreeCameraLayerVisible = this.specFreeCamera;
            this.specFreeCameraLayerButton.css(
                "display",
                this.specFreeCamera ? "block" : "none",
            );
        }
        if (!this.specFreeCamera) {
            this.setFreeCameraUnderground(false);
        }
    }

    setFreeCameraUnderground(underground: boolean) {
        this.specFreeCameraUnderground = underground && this.specFreeCamera;
        const labelKey = this.specFreeCameraUnderground
            ? "game-go-above-ground"
            : "game-go-underground";
        if (this.specFreeCameraLayerLabelKey !== labelKey) {
            this.specFreeCameraLayerLabelKey = labelKey;
            this.specFreeCameraLayerButton
                .attr("data-l10n", labelKey)
                .html(this.localization.translate(labelKey));
        }
    }

    setLocalStats(stats: PlayerStatsMsg["playerStats"]) {
        const displayStats = {
            kills: this.localization.translate("game-kills"),
            damageDealt: this.localization.translate("game-damage-dealt"),
            damageTaken: this.localization.translate("game-damage-taken"),
            timeAlive: this.localization.translate("game-survived"),
        };

        this.spectateModeStatsData.empty();
        for (const k in displayStats) {
            if (displayStats.hasOwnProperty(k)) {
                const text = displayStats[k as keyof typeof displayStats];
                const stat =
                    k == "timeAlive"
                        ? humanizeTime(stats[k])
                        : stats[k as keyof typeof displayStats];
                const html = `<tr><td class="ui-spectate-stats-category">${text}</td><td class="ui-spectate-stats-value">${stat}</td></tr>`;
                this.spectateModeStatsData.append(html);
            }
        }
    }

    toggleLocalStats(hide = false) {
        const display = this.spectateModeStats.css("display") == "none" && !hide;
        this.spectateModeStats.css("display", display ? "inline-block" : "none");
        this.specStatsButton.html(
            display
                ? this.localization.translate("game-hide-match-stats")
                : this.localization.translate("game-view-match-stats"),
        );
    }

    updatePlayersAlive(alive: number) {
        this.playersAlive.html(alive);

        this.leaderboardAlive.css("display", "block");
        this.leaderboardAliveFaction.css("display", "none");
    }

    updatePlayersAliveRed(alive: number) {
        this.playersAliveRed.html(alive);
        this.playersAliveRedCounter = alive;

        this.leaderboardAlive.css("display", "none");
        this.leaderboardAliveFaction.css("display", "block");

        $("#ui-map-counter-default").css("display", "none");
        $("#ui-map-counter-faction").css("display", "inline-block");
    }

    updatePlayersAliveBlue(alive: number) {
        this.playersAliveBlue.html(alive);
        this.playersAliveBlueCounter = alive;

        this.leaderboardAlive.css("display", "none");
        this.leaderboardAliveFaction.css("display", "block");

        $("#ui-map-counter-default").css("display", "none");
        $("#ui-map-counter-faction").css("display", "inline-block");
    }

    updateKillLeader(
        playerId: number,
        playerName: string,
        kills: number,
        gameMode: MapDef["gameMode"],
    ) {
        const valid = playerId != 0;
        const waitTxt = gameMode?.sniperMode
            ? this.localization.translate("game-waiting-for-hunted")
            : this.localization.translate("game-waiting-for-new-leader");
        this.killLeaderName.html(valid ? playerName : waitTxt);
        this.killLeaderCount.html(valid ? kills : 0);
    }

    displayMapLarge(clear?: boolean) {
        this.bigmapDisplayed = !clear && !this.bigmapDisplayed;
        this.mapScores.setOpen(this.bigmapDisplayed);
        if (this.bigmapDisplayed) {
            this.container.alpha = 1;
        } else {
            this.container.alpha = this.minimapDisplayed ? 1 : 0;
        }
        let mapHidden =
            device.uiLayout == device.UiLayout.Sm
                ? ".js-ui-mobile-map-hidden"
                : "js-ui-desktop-map-hidden";
        mapHidden += ", .js-ui-map-hidden";
        $(this.visibilityMode == 2 ? ".js-ui-hud-show" : mapHidden).css(
            "display",
            this.bigmapDisplayed ? "none" : "block",
        );
        $(".js-ui-map-show").css("display", this.bigmapDisplayed ? "block" : "none");
        this.applyTeamStatusVisibility();
        this.updateCaptureTheFlagScoreboardVisibility();
        this.updateSpectatorCountDisplay(true);
        this.redraw(this.game.m_camera);
    }

    updateSpectatorCountDisplay(dirty: boolean) {
        const displayCounter = !this.bigmapDisplayed && this.spectatorCount > 0;
        dirty =
            dirty ||
            (this.spectatorCount > 0 && !this.spectatorCounterDisplayed) ||
            (this.spectatorCount == 0 && this.spectatorCounterDisplayed);

        if (this.spectatorCount != this.prevSpectatorCount) {
            this.spectatorCounter.html(this.spectatorCount as unknown as string);
            this.prevSpectatorCount = this.spectatorCount;
        }
        if (dirty) {
            this.spectatorCounterContainer.css(
                "display",
                displayCounter ? "block" : "none",
            );
            this.spectatorCounterDisplayed = displayCounter;
        }
    }

    toggleMiniMap() {
        if (this.minimapDisplayed) {
            this.hideMiniMap();
        } else {
            this.displayMiniMap();
        }
    }

    cycleVisibilityMode() {
        if (!this.bigmapDisplayed) {
            switch (this.visibilityMode) {
                case 0:
                    this.hideMiniMap();
                    this.visibilityMode = 1;
                    break;
                case 1:
                    this.displayMiniMap();
                    this.visibilityMode = 0;
            }
        }
    }

    cycleHud() {
        if (this.gameElem.css("display") == "none") {
            this.gameElem.css("display", "block");
            this.displayMiniMap();
            this.hudVisible = true;
        } else {
            this.gameElem.css("display", "none");
            this.hideMiniMap();
            this.hudVisible = false;
        }
        this.updateCaptureTheFlagScoreboardVisibility();
    }

    hideMiniMap() {
        if (!this.bigmapDisplayed) {
            this.minimapDisplayed = false;
            this.container.alpha = 0;
            this.mapInfo.css("bottom", "auto");
            this.spectatorCounterContainer.css({
                bottom: 6,
                left: 98,
            });
        }
    }

    displayMiniMap() {
        if (!this.bigmapDisplayed) {
            const layoutSm = device.uiLayout == device.UiLayout.Sm;
            this.minimapDisplayed = true;
            this.container.alpha = 1;
            this.mapInfo.css("bottom", this.mapInfoBottom);
            this.spectatorCounterContainer.css({
                bottom: layoutSm ? 0 : 218,
                left: layoutSm ? 0 : 6,
            });
        }
    }

    displayAnnouncement(message: string, holdTime = 3000) {
        if (!message) return;

        window.clearTimeout(this.announcementFadeTimeout);
        this.announcement.stop(true, true);
        this.announcement.html(message);
        this.announcement.fadeIn(400, () => {
            this.announcementFadeTimeout = window.setTimeout(() => {
                this.announcement.fadeOut(800);
            }, holdTime);
        });
    }

    displayGasAnnouncement(type: GasMode, timeLeft: number) {
        let message = "";
        switch (type) {
            case GasMode.Waiting: {
                message = this.localization.translate("game-red-zone-advances");
                const minutes = Math.floor(timeLeft / 60);
                const seconds = timeLeft - minutes * 60;
                message +=
                    minutes > 1
                        ? ` ${minutes} ${this.localization.translate("game-minutes")}`
                        : "";
                message +=
                    minutes == 1
                        ? ` ${minutes} ${this.localization.translate("game-minute")}`
                        : "";
                message +=
                    seconds > 0
                        ? ` ${Math.floor(seconds)} ${this.localization.translate(
                              "game-seconds",
                          )}`
                        : "";
                break;
            }
            case GasMode.Moving:
                message = this.localization.translate("game-red-zone-advancing");
                break;
        }
        this.displayAnnouncement(message);
    }

    setWaitingForPlayers(waiting: boolean) {
        this.waitingForPlayers = waiting;
        this.waitingText.css("display", waiting ? "block" : "none");
    }

    m_render(playerPos: Vec2, gas: Gas, map: Map, planeBarn: PlaneBarn) {
        // Gas
        const circle = gas.getCircle(1);
        const gasPos = this.getMapPosFromWorldPos(circle.pos, map);
        const gasEdge = this.getMapPosFromWorldPos(
            v2.add(circle.pos, v2.create(circle.rad, 0)),
            map,
        );
        const gasRad = v2.length(v2.sub(gasEdge, gasPos));
        this.gasRenderer.render(gasPos, gasRad, gas.isActive());

        // Gas safe zone
        const circleSafe = gas.circleNew;
        const safePos = this.getMapPosFromWorldPos(circleSafe.pos, map);
        const safeEdge = this.getMapPosFromWorldPos(
            v2.add(circleSafe.pos, v2.create(circleSafe.rad, 0)),
            map,
        );
        const safeRad = v2.length(v2.sub(safeEdge, safePos));
        const playerMapPos = this.getMapPosFromWorldPos(playerPos, map);
        const drawCircle = gas.isActive();
        const drawLine = gas.isActive() && !this.bigmapDisplayed;
        this.gasSafeZoneRenderer.render(
            safePos,
            safeRad,
            playerMapPos,
            drawCircle,
            drawLine,
        );

        planeBarn.renderAirstrikeZones(this, map);
        this.renderCaptureTheFlagMapZones(map);
    }

    updateHealthBar(
        innerWidth: number,
        selectorInner: JQuery<HTMLElement>,
        selectorDepleted: JQuery<HTMLElement> | null,
        status: {
            health: number;
            dead: boolean;
            downed: boolean;
        },
    ) {
        const healthBarWidth = innerWidth;
        let uiHealth = status.health * 0.01 * healthBarWidth;
        uiHealth = status.dead ? 0 : math.max(uiHealth, 1);

        selectorInner.css("width", uiHealth);
        if (uiHealth > 0) {
            selectorDepleted?.css("width", uiHealth);
        }

        const val = status.health;
        let l = this.healthRed;
        let c = this.healthDarkpink;
        if (val > 25) {
            if (status.downed) {
                selectorInner.css({
                    backgroundColor: "red",
                });
            } else {
                if (math.eqAbs(val, 100, 0.2)) {
                    l = this.healthGrey;
                    c = this.healthGrey;
                } else if (math.eqAbs(val, 75, 0.2) || val >= 75) {
                    l = this.healthWhite;
                    c = this.healthWhite;
                } else {
                    l = this.healthDarkpink;
                    c = this.healthLightpink;
                }
                const m = l.getColors();
                const p = c.getColors();
                const h = Interpolate(m.r, p.r, 45, val);
                const d = Interpolate(m.g, p.g, 45, val);
                const u = Interpolate(m.b, p.b, 45, val);
                selectorInner.css({
                    backgroundColor: `rgba(${h},${d},${u},1)`,
                });
            }
            selectorInner.removeClass("ui-bar-danger");
        } else {
            selectorInner.addClass("ui-bar-danger");
        }
    }

    updateTeam(
        slotIdx: number,
        name: string,
        health: number,
        status: PrevStatus,
        playerId: number,
    ) {
        const groupId = this.teamSelectors[slotIdx].groupId;
        const teamName = this.teamSelectors[slotIdx].teamName;
        const prevHealth = this.teamSelectors[slotIdx].prevHealth;
        const prevStatus = this.teamSelectors[slotIdx].prevStatus;

        const statusChange =
            status.dead != prevStatus.dead ||
            status.disconnected != prevStatus.disconnected ||
            status.downed != prevStatus.downed ||
            status.role != prevStatus.role;
        if (
            this.teamSelectors[slotIdx].playerId != playerId ||
            health != prevHealth ||
            statusChange
        ) {
            const teamStatus = this.teamSelectors[slotIdx].teamStatus;
            const teamHealthInner = this.teamSelectors[slotIdx].teamHealthInner;
            this.teamSelectors[slotIdx].playerId = playerId;
            this.teamSelectors[slotIdx].teamNameHtml = name;
            teamName.html(name);
            this.updateHealthBar(this.teamMemberHealthBarWidth, teamHealthInner, null, {
                health,
                dead: status.dead,
                downed: status.downed,
            });
            if (statusChange) {
                teamStatus.attr("class", "ui-team-member-status");
                if (status.disconnected) {
                    teamStatus.addClass("ui-team-member-status-disconnected");
                } else if (status.dead) {
                    teamStatus.addClass("ui-team-member-status-dead");
                } else if (status.downed) {
                    teamStatus
                        .addClass("ui-team-member-status-downed")
                        .addClass("icon-pulse");
                }
                teamName.css("opacity", status.disconnected || status.dead ? 0.3 : 1);
            }
            groupId.css("display", "block");
            this.teamSelectors[slotIdx].prevStatus =
                status as this["teamSelectors"][number]["prevStatus"];
            this.teamSelectors[slotIdx].prevHealth = health;
        }
    }

    clearTeamUI() {
        $(".ui-team-member").css("display", "none");
        $(".ui-team-indicator").css("display", "none");
        $(".ui-team-member-name").removeAttr("style");
        $(".ui-team-member-status").removeAttr("style");
        $(".ui-team-member-status").removeClass(
            "ui-team-member-status-downed ui-team-member-status-dead ui-team-member-status-disconnected icon-pulse",
        );
        this.teamSelectors = [];
    }

    resize(map: Map, camera: Camera) {
        this.screenScaleFactor =
            device.uiLayout == device.UiLayout.Sm
                ? 0.5626
                : math.min(
                      1,
                      math.clamp(camera.m_screenWidth / 1280, 0.75, 1) *
                          math.clamp(camera.m_screenHeight / 1024, 0.75, 1),
                  );
        this.m_pieTimer.resize(this.touch, this.screenScaleFactor);

        this.gasRenderer.resize();

        this.mapSprite.texture = map.getMapTexture()!;

        const roleMenuScale = math.min(
            1,
            math.min(camera.m_screenWidth / 1200, camera.m_screenHeight / 900),
        );

        this.roleMenuElem.css(
            "transform",
            `translateX(-50%) translateY(-50%) scale(${roleMenuScale})`,
        );

        this.redraw(camera);
    }

    redraw(camera: Camera) {
        const screenWidth = camera.m_screenWidth;
        const screenHeight = camera.m_screenHeight;

        const thisMinimapMargin = this.getMinimapMargin();

        let thisMinimapMarginXAdjust = 0;
        let thisMinimapMarginYAdjust = 0;

        // Squeeze in thisMinimapMarginXAdjust on iPhoneX+
        if (device.model == "iphonex") {
            if (device.isLandscape) {
                thisMinimapMarginXAdjust += 28;
            } else {
                thisMinimapMarginYAdjust += 32;
            }
        }
        const thisMinimapSize = this.getMinimapSize();
        const thisMinimapBorderWidth = this.getMinimapBorderWidth();
        const layoutSm = device.uiLayout == device.UiLayout.Sm;
        const mapAspect =
            this.mapSprite.texture.height > 0
                ? this.mapSprite.texture.width / this.mapSprite.texture.height
                : 1;

        this.display.border.clear();
        this.container.mask?.clear();

        if (this.bigmapDisplayed) {
            const mapWidth = math.min(screenWidth, screenHeight * mapAspect);
            const mapHeight = mapWidth / mapAspect;
            this.mapSprite.width = mapWidth;
            this.mapSprite.height = mapHeight;
            this.mapSprite.x = screenWidth / 2;
            this.mapSprite.y = screenHeight / 2;
            this.mapSprite.alpha = 1;
            this.container.mask.beginFill(0xffffff, 1);
            this.container.mask.drawRect(
                this.mapSprite.x - this.mapSprite.width / 2,
                this.mapSprite.y - this.mapSprite.height / 2,
                this.mapSprite.width,
                this.mapSprite.height,
            );
            this.container.mask.endFill();
            if (device.touch) {
                this.bigmapCollision.css({
                    width: screenHeight,
                    height: screenWidth,
                });
            }
        } else {
            const minimapScale = (this.screenScaleFactor * 1600) / 1.2;
            const minimapSize = thisMinimapSize * this.screenScaleFactor;

            this.mapSprite.height = minimapScale;
            this.mapSprite.width = minimapScale * mapAspect;
            this.mapSprite.alpha = 0.8;

            // Start with a fall back
            let scaleCss: Record<string, number | string> = {
                zoom: this.screenScaleFactor,
            };
            if (document.body) {
                if ("WebkitTransform" in document.body.style) {
                    scaleCss = {
                        "-webkit-transform": `scale(${this.screenScaleFactor})`,
                    };
                } else if ("transform" in document.body.style) {
                    scaleCss = {
                        transform: `scale(${this.screenScaleFactor})`,
                    };
                }
            }
            this.mapContainer.css(scaleCss);
            this.mapContainer.css(
                "bottom",
                this.mapContainerBottom * this.screenScaleFactor,
            );
            const minimapPosY = layoutSm
                ? minimapSize / 2 + thisMinimapMargin
                : screenHeight - minimapSize / 2 - thisMinimapMargin;
            this.minimapPos.x =
                thisMinimapMargin + minimapSize / 2 + thisMinimapMarginXAdjust;
            this.minimapPos.y = minimapPosY + thisMinimapMarginYAdjust;
            this.display.border.lineStyle(thisMinimapBorderWidth, 0);
            this.display.border.beginFill(0, 0);
            const u = layoutSm
                ? thisMinimapMargin + thisMinimapBorderWidth / 2
                : screenHeight -
                  minimapSize -
                  thisMinimapMargin +
                  thisMinimapBorderWidth / 2;
            this.display.border.drawRect(
                thisMinimapMargin + thisMinimapBorderWidth / 2 + thisMinimapMarginXAdjust,
                u + thisMinimapMarginYAdjust,
                minimapSize - thisMinimapBorderWidth,
                minimapSize - thisMinimapBorderWidth,
            );
            this.display.border.endFill();

            const minimapMaskAnchorY = layoutSm
                ? thisMinimapMargin
                : screenHeight - minimapSize - thisMinimapMargin;
            this.container.mask.beginFill(0xffffff, 1);
            this.container.mask.drawRect(
                thisMinimapMargin + thisMinimapMarginXAdjust,
                minimapMaskAnchorY - 0.5 + thisMinimapMarginYAdjust,
                minimapSize,
                minimapSize,
            );
            this.container.mask.endFill();
        }
    }

    toggleEscMenu(clear = false) {
        if (!this.displayingStats) {
            if (this.escMenuDisplayed || clear) {
                this.escMenuDisplayed = false;
                this.escMenuElem.css("display", "none");
                this.setCurrentGameTab("settings");
                $("#ui-center").off("mouseenter mouseleave");
                this.inputBinds.menuHovered = false;
                if (this.roleMenuActive) {
                    this.displayRoleMenu();
                }
            } else if (this.bigmapDisplayed) {
                this.displayMapLarge(true);
            } else {
                if (this.visibilityMode == 2) {
                    this.cycleVisibilityMode();
                }
                this.escMenuDisplayed = true;
                this.escMenuElem.css("display", "block");
                $("#ui-center")
                    .on("mouseenter", () => {
                        this.inputBinds.menuHovered = true;
                    })
                    .on("mouseleave", () => {
                        this.inputBinds.menuHovered = false;
                    });
                this.inputBinds.menuHovered = false;
                if (this.roleMenuActive) {
                    this.hideRoleMenu();
                }
            }
        }
    }

    setReplayScrubberMax(max: number) {
        this.replayElements.scrubber.prop("max", max);
    }

    setReplayScrubberValue(value: number) {
        this.replayElements.scrubber.prop("value", value);
    }

    setReplayElapsedTimeLabel(seconds: number) {
        this.replayElements.timeLabel.elapsed.text(formatClockTime(seconds));
    }

    setReplayTotalTimeLabel(seconds: number) {
        this.replayElements.timeLabel.total.text(formatClockTime(seconds));
    }

    setReplayCyclePlaybackSpeedLabel(value: number) {
        this.replayElements.cyclePlaybackSpeedButton.text(`${value.toFixed(2)}x`);
    }

    displayReplayMenu(display = !this.replayMenuDisplayed) {
        this.replayMenuDisplayed = display;
        this.replayMenu.css("display", display ? "block" : "none");
    }

    setReplayPlaybackIconState(state: "play" | "pause" | "restart") {
        const label =
            state === "pause" ? "Pause" : state === "restart" ? "Restart" : "Play";
        this.replayElements.playbackButton
            .removeClass("btn-replay-play btn-replay-pause btn-replay-restart")
            .addClass(`btn-replay-${state}`)
            .attr({ "aria-label": label, title: label });
    }

    setReplayGuideKeybinds(_keybinds: globalThis.Map<number, string>) {}

    displayReplayGuide() {}

    setReplayEventMarkers(markers: EventMarker[]) {
        this.replayElements.track.find(".ui-replay-event-marker-group").remove();
        for (const marker of markers) {
            const element = $("<button>", {
                class: "ui-replay-event-marker-group",
                type: "button",
                title: "Jump to event",
            }).css({
                left: `${marker.progress * 100}%`,
                backgroundColor: marker.backgroundColor,
            });
            element.on("click", () => {
                this.replayInputs.markerClicked = marker.value;
            });
            this.replayElements.track.append(element);
        }
    }

    setReplayCopyLinkVisibility(visible: boolean) {
        this.replayElements.copyLinkButton.toggle(visible);
    }

    setCurrentGameTab(tab: string) {
        this.currentGameTab = tab;
        this.gameTabs.css("display", "none");
        this.gameTabBtns.removeClass("btn-game-menu-selected");
        $(`#ui-game-tab-${this.currentGameTab}`).css("display", "block");
        $(`#btn-game-${this.currentGameTab}`).addClass("btn-game-menu-selected");
        if (this.currentGameTab == "keybinds") {
            this.inputBindUi.refresh();
        } else {
            this.inputBindUi.cancelBind();
        }
    }

    setRoleMenuActive(active: boolean) {
        this.roleMenuActive = active;
        if (this.roleMenuActive) {
            this.roleMenuTicker = this.perkMenuMode
                ? GameConfig.player.perkSelectDuration
                : GameConfig.player.perkModeRoleSelectDuration;
            const label = this.perkMenuMode ? "game-perk-continue" : "game-enter-game";
            this.roleMenuFooterHtml = `${this.localization.translate(label)} (${this.roleMenuTicker})`;
            this.roleMenuFooterEnterElem.text(this.roleMenuFooterHtml);
            this.displayRoleMenu();
        } else {
            if (this.roleMenuInst) {
                this.audioManager.stopSound(this.roleMenuInst);
                this.roleMenuInst = null;
            }
            this.hideRoleMenu();
        }
    }

    displayRoleMenu() {
        this.roleMenuElemWrapper.css("display", "block");
    }

    hideRoleMenu() {
        this.roleMenuElemWrapper.css("display", "none");
    }

    setRoleMenuOptions(role: string, roles: string[]) {
        this.perkMenuMode = false;
        this.roleMenuElem.removeClass("ui-perk-menu");
        $("#ui-role-footer-desc")
            .attr("data-l10n", "game-select-class")
            .text(this.localization.translate("game-select-class"));
        $("#ui-role-header").html("");

        for (let a = 0; a < roles.length; a++) {
            const role = roles[a];
            const roleDef = GameObjectDefs[role] as RoleDef;
            const roleOption = $("<div/>", {
                class: "ui-role-option",
                "data-role": role,
            });
            roleOption.css({
                "background-image": `url('${roleDef.guiImg}')`,
            });
            $("#ui-role-header").append(roleOption);
        }

        $(".ui-role-option").on("click", (e) => {
            e.stopPropagation();
            const el = $(e.currentTarget);
            this.setRoleMenuInfo(el.data("role"));
        });

        let selectedRole = roles[0];
        if (roles.includes(role)) {
            selectedRole = role;
        }
        this.setRoleMenuInfo(selectedRole);
    }

    setPerkMenuOptions(savedPerk: string) {
        this.perkMenuMode = true;
        this.roleMenuElem.addClass("ui-perk-menu").css("border-color", "");
        $("#ui-role-footer-desc")
            .attr("data-l10n", "game-select-perk")
            .text(this.localization.translate("game-select-perk"));
        const header = $("#ui-role-header").empty();
        for (const perk of selectablePerks) {
            const name = this.localization.translate(`game-${perk}`);
            const option = $("<button/>", {
                type: "button",
                class: "ui-perk-option",
                "data-perk": perk,
                "aria-label": name,
                title: name,
            });
            option.append(
                $("<span/>", { class: "ui-perk-option-icon" }).css(
                    "background-image",
                    `url('${helpers.getSvgFromGameType(perk)}')`,
                ),
                $("<span/>", { class: "ui-perk-option-name", text: name }),
            );
            option.on("click", (e) => {
                e.stopPropagation();
                this.setPerkMenuInfo(perk);
            });
            header.append(option);
        }
        this.setPerkMenuInfo(getSelectedPerk(savedPerk));
    }

    setPerkMenuInfo(perk: string) {
        $(".ui-perk-option").each((_idx, element) => {
            const selected = $(element).data("perk") === perk;
            $(element)
                .toggleClass("selected", selected)
                .attr("aria-pressed", String(selected));
        });
        $("#ui-role-body")
            .empty()
            .append(
                $("<div/>", { class: "ui-role-body-left" }).append(
                    $("<div/>", {
                        class: "ui-role-body-name",
                        text: this.localization.translate(`game-${perk}`),
                    }),
                    $("<div/>", { class: "ui-role-body-image" }).css(
                        "background-image",
                        `url('${helpers.getSvgFromGameType(perk)}')`,
                    ),
                ),
                $("<div/>", { class: "ui-role-body-right" }).append(
                    $("<div/>", {
                        class: "ui-perk-details-desc",
                        text: this.localization
                            .translate(`game-${perk}-desc`)
                            .replace(/<\/?br\s*\/?>/gi, " "),
                    }),
                ),
            );
        this.roleDisplayed = perk;
    }

    setRoleMenuInfo(role: string) {
        const roleDef = GameObjectDefs[role] as RoleDef;
        $(".ui-role-option").css({
            "background-size": 132,
            opacity: 0.5,
        });
        $("#ui-role-header").find(`[data-role=${role}]`).css({
            "background-size": 164,
            opacity: 1,
        });
        const roleBodyLeft = $("<div/>", {
            class: "ui-role-body-left",
        });
        const roleBodyName = $("<div/>", {
            class: "ui-role-body-name",
        });
        const roleBodyImg = $("<div/>", {
            class: "ui-role-body-image",
        });

        const roleName = this.localization.translate(`game-${role}`);
        roleBodyName.html(roleName);
        roleBodyImg.css({
            "background-image": `url('${roleDef.guiImg}')`,
        });
        const borderColor = roleDef.color
            ? helpers.colorToHexString(roleDef.color)
            : "default";
        this.roleMenuElem.css("border-color", borderColor);

        roleBodyLeft.append(roleBodyName).append(roleBodyImg);

        const roleBodyRight = $("<div/>", {
            class: "ui-role-body-right",
        });
        const rolePerks = roleDef.perks!;
        for (let i = 0; i < rolePerks.length; i++) {
            const perk = rolePerks[i];
            const perkElem = $("<div/>", {
                class: "ui-role-body-perk",
            });
            const perkElemImg = $("<div/>", {
                class: "ui-role-body-perk-image-wrapper",
            }).append(
                $("<div/>", {
                    class: "ui-role-body-perk-image-icon",
                }),
            );
            const perkElemName = $("<div/>", {
                class: "ui-role-body-perk-name",
            });

            const perkImg = helpers.getSvgFromGameType(
                perk instanceof Function ? perk() : perk,
            );
            perkElemImg.find(".ui-role-body-perk-image-icon").css({
                "background-image": `url('${perkImg}')`,
            });

            const perkName = this.localization.translate(`game-${perk}`);
            perkElemName.html(perkName);
            perkElem.append(perkElemImg).append(perkElemName);
            roleBodyRight.append(perkElem);
        }
        $("#ui-role-body").html("").append(roleBodyLeft).append(roleBodyRight);
        this.roleDisplayed = role;
    }
}
