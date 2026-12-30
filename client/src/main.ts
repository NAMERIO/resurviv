import $ from "jquery";
import * as PIXI from "pixi.js-legacy";
import { normalizeDeathmatchFirstTo } from "../../shared/deathmatch/rounds";
import { getBotDuelProfile } from "../../shared/defs/botDuelProfile";
import { isFreeFallTicketLive } from "../../shared/defs/gameObjects/freeFallTicketDefs";
import { OutfitDefs } from "../../shared/defs/gameObjects/outfitDefs";
import {
    AmongUsImpostorCounts,
    type ArenaTeam,
    ArenaTeamIds,
    capArenaTeamSize,
    DefaultAmongUsImpostorCount,
    DefaultArenaTeamCount,
    DefaultPrivateLobbyMiniGame,
    FreeForAllLobbyCapacity,
    getArenaTeamCountOptions,
    getMaxArenaTeamCount,
    getPrivateLobbyMiniGameDef,
    isBotDuelMiniGame,
    isFreeForAllArena,
    isZoneDeathmatchTeams,
    normalizeAmongUsImpostorCount,
    normalizeArenaTeamCount,
    type PrivateLobbyMiniGame,
    PrivateLobbyMiniGameDefs,
    PrivateLobbyMiniGameIds,
    type PrivateLobbyZoneMode,
    PrivateLobbyZoneModes,
    privateLobbyAllowsMmrShuffle,
    privateLobbyMiniGameUsesKnockdowns,
    privateLobbyMiniGameUsesRounds,
    privateLobbyMiniGameUsesZone,
    privateLobbyShowsMmr,
    privateLobbyUsesTeamCount,
} from "../../shared/defs/miniGame";
import {
    hasCustomMapSettings,
    type PrivateLobbyMapSettings,
    privateLobbyMiniGameUsesMapSettings,
} from "../../shared/defs/privateLobbyMap";
import {
    hasStartingGuns,
    type PrivateLobbyStartingGuns,
    privateLobbyMiniGameUsesStartingGuns,
} from "../../shared/defs/startingGuns";
import { GameConfig } from "../../shared/gameConfig";
import * as net from "../../shared/net/net";
import type {
    FindGameBody,
    FindGameError,
    FindGameMatchData,
    FindGameResponse,
} from "../../shared/types/api";
import type { NewsResponse } from "../../shared/types/news";
import type {
    ArenaReplayHistoryEntry,
    ArenaReplayHistoryResponse,
} from "../../shared/types/replay";
import { math } from "../../shared/utils/math";
import { Account } from "./account";
import { type GoogleH5AdPlacementInfo, googleH5Ads } from "./ads/googleH5Ads";
import { Ambiance } from "./ambiance";
import { antiCheat } from "./antiCheat";
import { api } from "./api";
import { AudioManager } from "./audioManager";
import { ConfigManager, type ConfigType } from "./config";
import { crosshair } from "./crosshair";
import { device } from "./device";
import { discordPresence } from "./discordPresence";
import { errorLogManager } from "./errorLogs";
import { Game } from "./game";
import { gameMod } from "./gameMod";
import { isSoftwareRenderer, setPerformanceMode } from "./graphics";
import { createLootPreview, helpers } from "./helpers";
import { InputHandler } from "./input";
import { InputBinds, InputBindUi } from "./inputBinds";
import { isNativeMobile, prepareNativeClient } from "./nativePlatform";
import { appendNewsDocument, NewsManager } from "./newsManager";
import { PingTest } from "./pingTest";
import { proxy } from "./proxy";
import { Replay, type ReplaySource } from "./replay";
import { ResourceManager } from "./resources";
import { SDK } from "./sdk/sdk";
import { SiteInfo } from "./siteInfo";
import type { ClanUi } from "./ui/clanUi";
import type { FriendsUi } from "./ui/friendsUi";
import { LoadoutMenu } from "./ui/loadoutMenu";
import { Localization } from "./ui/localization";
import { installMapMissions } from "./ui/mapMissions";
import { describeMapSettings, MapSettingsPicker } from "./ui/mapSettingsPicker";
import Menu from "./ui/menu";
import { MenuModal } from "./ui/menuModal";
import { LoadoutDisplay } from "./ui/opponentDisplay";
import { Pass } from "./ui/pass";
import { ProfileUi } from "./ui/profileUi";
import type { ShopMenu } from "./ui/shopMenu";
import { describeStartingGuns, StartingGunsPicker } from "./ui/startingGunsPicker";
import { TeamMenu } from "./ui/teamMenu";
import { loadStaticDomImages } from "./ui/ui2";

export class Application {
    nameInput = $("#player-name-input-solo");
    serverSelect = $("#server-select-main");
    gameModeSelect = $<HTMLSelectElement>("#game-mode-select-main");
    playMode0Btn = $("#btn-start-mode-0");
    playMode1Btn = $("#btn-start-mode-1");
    playMode2Btn = $("#btn-start-mode-2");
    muteBtns = $(".btn-sound-toggle");
    aimLineBtn = $("#btn-game-aim-line");
    masterSliders = $<HTMLInputElement>(".sl-master-volume");
    soundSliders = $<HTMLInputElement>(".sl-sound-volume");
    musicSliders = $<HTMLInputElement>(".sl-music-volume");
    controllerDeadZoneSliders = $<HTMLInputElement>(".sl-controller-dead-zone");
    controllerAimSliders = $<HTMLInputElement>(".sl-controller-aim");
    controllerScopedSliders = $<HTMLInputElement>(".sl-controller-scoped");
    serverWarning = $("#server-warning");
    languageSelect = $<HTMLSelectElement>(".language-select");
    startMenuWrapper = $("#start-menu-wrapper");
    gameAreaWrapper = $("#game-area-wrapper");
    playButtons = $(".play-button-container");
    playLoading = $(".play-loading-outer");
    prestigeArenaModal = $("#modal-prestige-arena");
    prestigeArenaWrapper = $("#modal-prestige-wrapper");
    prestigeArenaBattleTab = $("#prestige-battle-button");
    prestigeArenaHistoryTab = $("#prestige-history-button");
    prestigeArenaCreateTab = $("#prestige-create-button");
    prestigeArenaBattlePane = $("#modal-battle-window");
    prestigeArenaHistoryPane = $("#modal-history-window");
    prestigeArenaHistoryStatus = $("#arena-history-status");
    prestigeArenaHistoryList = $("#arena-history-list");
    prestigeArenaCreatePane = $("#modal-create-window");
    prestigeArenaBattleModeRow = $("#modal-battle-window .battle-mode");
    prestigeArenaBattleTypeRow = $("#modal-battle-window .battle-type");
    prestigeArenaBattleTeamCountRow = $("#modal-battle-window .battle-team-count");
    prestigeArenaBattleMiniGameRow = $("#modal-battle-window .battle-minigame");
    prestigeArenaCodeInput = $<HTMLInputElement>(".battle-link-entry");
    prestigeArenaBattleInputGroup = $("#modal-battle-window .input-group");
    prestigeArenaJoinBtn = $("#battle-button");
    prestigeArenaLoadoutBtn = $("#battle-loadout-button");
    prestigeArenaRosterActions = $("#battle-roster-actions");
    prestigeArenaCreateBtn = $("#create-button");
    prestigeArenaDisableAirstrikesBtn = $<HTMLButtonElement>(
        "#create-disable-airstrikes",
    );
    prestigeArenaMovingZoneBtn = $<HTMLButtonElement>("#create-moving-zone");
    prestigeArenaDisablePerksBtn = $<HTMLButtonElement>("#create-disable-perks");
    prestigeArenaDisableLootingBtn = $<HTMLButtonElement>("#create-disable-looting");
    prestigeArenaHideEnemiesBtn = $<HTMLButtonElement>("#create-hide-enemies");
    prestigeArenaBattleOptions = $("#battle-private-options");
    prestigeArenaBattleDisableAirstrikesBtn = $<HTMLButtonElement>(
        "#battle-disable-airstrikes",
    );
    prestigeArenaBattleMovingZoneBtn = $<HTMLButtonElement>("#battle-moving-zone");
    prestigeArenaBattleDisablePerksBtn = $<HTMLButtonElement>("#battle-disable-perks");
    prestigeArenaBattleDisableLootingBtn = $<HTMLButtonElement>(
        "#battle-disable-looting",
    );
    prestigeArenaNoLootBtns = $<HTMLButtonElement>("#create-no-loot, #battle-no-loot");
    prestigeArenaKnockdownsBtns = $<HTMLButtonElement>(
        "#create-knockdowns, #battle-knockdowns",
    );
    prestigeArenaZoneTeamsBtns = $<HTMLButtonElement>(
        "#create-zone-teams, #battle-zone-teams",
    );
    prestigeArenaRefreshMiniGame?: () => void;
    prestigeArenaBattleHideEnemiesBtn = $<HTMLButtonElement>("#battle-hide-enemies");
    prestigeArenaPlayerCounter = $("#battle-player-counter");
    prestigeArenaPlayerCount = $("#battle-total");
    prestigeArenaPlayerMax = $("#battle-max");
    prestigeArenaCodeRow = $("#battle-code-row");
    prestigeArenaSpectatorCodeNote = $("#battle-spectator-code-note");
    prestigeArenaRoomCode = $("#battle-room-code");
    prestigeArenaCopyCodeBtn = $("#battle-copy-code");
    prestigeArenaHideCodeBtn = $("#battle-hide-code");
    prestigeArenaTeamsBoard = $("#arena-teams-board");
    prestigeArenaBrTeamBoard = $("#arena-br-team-board");
    prestigeArenaTeamAList = $("#arena-team-a-list");
    prestigeArenaTeamBList = $("#arena-team-b-list");
    prestigeArenaSpectatorsBoard = $("#arena-spectators-board");
    prestigeArenaSpectatorList = $("#arena-spectator-list");
    prestigeArenaGameStatusToStart = $("#game-status-to-start");
    prestigeArenaGameStatusStarted = $("#game-status-started");
    prestigeArenaGameStatus = $("#game-status");
    prestigeArenaModeDropdown = $("#create-mode");
    prestigeArenaModeSelection = $("#create-mode-selection");
    prestigeArenaTypeDropdown = $("#create-type");
    prestigeArenaTypeSelection = $("#create-type-selection");
    prestigeArenaTeamCountDropdown = $("#create-team-count");
    prestigeArenaTeamCountSelection = $("#create-team-count-selection");
    prestigeArenaMiniGameDropdown = $("#create-minigame");
    prestigeArenaMiniGameSelection = $("#create-minigame-selection");
    prestigeArenaZoneModeBtn = $<HTMLButtonElement>("#create-zone-mode");
    prestigeArenaBattleZoneModeBtn = $<HTMLButtonElement>("#battle-zone-mode");
    prestigeArenaStartingGunsBtn = $<HTMLButtonElement>("#create-starting-guns");
    prestigeArenaBattleStartingGunsBtn = $<HTMLButtonElement>("#battle-starting-guns");
    prestigeArenaMapSettingsBtn = $<HTMLButtonElement>("#create-map-settings");
    prestigeArenaBattleMapSettingsBtn = $<HTMLButtonElement>("#battle-map-settings");
    startingGunsPicker?: StartingGunsPicker;
    mapSettingsPicker?: MapSettingsPicker;
    prestigeArenaImpostorCountDropdown = $("#create-impostors");
    prestigeArenaImpostorCountGroup = $("#create-impostors-group");
    prestigeArenaImpostorCountSelection = $("#create-impostors-selection");
    prestigeArenaBattleModeSelection = $("#battle-mode-selection");
    prestigeArenaBattleTypeSelection = $("#battle-type-selection");
    prestigeArenaBattleTeamCountSelection = $("#battle-team-count-selection");
    prestigeArenaBattleMiniGameSelection = $("#battle-minigame-selection");
    prestigeArenaBattleImpostorCountRow = $("#modal-battle-window .battle-impostors");
    prestigeArenaBattleImpostorCountSelection = $("#battle-impostors-selection");
    prestigeArenaRegionSelect = $("#create-region-select");
    prestigeArenaRegionOpts = $("#create-region-opts");
    prestigeArenaBattleRegionSelect = $("#battle-region-select");
    prestigeArenaBattleRegionOpts = $("#battle-region-opts");
    prestigeArenaModeLabel = $("#create-link-mode");
    prestigeArenaTypeLabel = $("#create-link-type");
    prestigeArenaTeamCountLabel = $("#create-link-team-count");
    prestigeArenaMiniGameLabel = $("#create-link-minigame");
    prestigeArenaImpostorCountLabel = $("#create-link-impostors");
    prestigeArenaBattleModeLabel = $("#battle-link-mode");
    prestigeArenaBattleTypeLabel = $("#battle-link-type");
    prestigeArenaBattleTeamCountLabel = $("#battle-link-team-count");
    prestigeArenaBattleMiniGameLabel = $("#battle-link-minigame");
    prestigeArenaBattleImpostorCountLabel = $("#battle-link-impostors");
    prestigeArenaPreviewReqId = 0;
    lastArenaPreloadedMapName = "";
    prestigeArenaSummaryTab = $("#prestige-game-summary-button");
    prestigeArenaSpectateTab = $("#prestige-spectate-button");
    errorModal = new MenuModal($("#modal-notification"));
    refreshModal = new MenuModal($("#modal-refresh"));
    ipBanModal = new MenuModal($("#modal-ip-banned"));
    config = new ConfigManager();
    localization = new Localization();

    account!: Account;
    loadoutMenu!: LoadoutMenu;
    pass!: Pass;
    profileUi!: ProfileUi;
    clanUi?: ClanUi;
    friendsUi?: FriendsUi;
    shopMenu?: ShopMenu;
    private clanUiPromise?: Promise<ClanUi>;
    private friendsUiPromise?: Promise<FriendsUi>;
    private shopMenuPromise?: Promise<ShopMenu>;

    pingTest = new PingTest();
    audioManager = new AudioManager();
    ambience = new Ambiance();

    siteInfo!: SiteInfo;
    teamMenu!: TeamMenu;

    pixi: PIXI.Application<PIXI.ICanvas> | null = null;
    resourceManager: ResourceManager | null = null;
    input: InputHandler | null = null;
    inputBinds: InputBinds | null = null;
    inputBindUi: InputBindUi | null = null;
    game: Game | null = null;
    replay?: Replay;
    loadoutDisplay: LoadoutDisplay | null = null;
    socialEvents: EventSource | null = null;
    domContentLoaded = false;
    configLoaded = false;
    initialized = false;
    active = false;
    sessionId = helpers.random64();
    contextListener = function (e: MouseEvent) {
        e.preventDefault();
    };

    errorMessage = "";
    quickPlayPendingModeIdx = -1;
    findGameAttempts = 0;
    lobbyReturnAdCounter = 0;
    lobbyReturnAdShowing = false;
    findGameTime = 0;
    pauseTime = 0;
    wasPlayingVideo = false;
    checkedPingTest = false;
    hasFocus = true;
    autoRes = {
        lowFpsTime: 0,
        frameMsSum: 0,
        frameCount: 0,
        evalTime: 0,
        evalPrevRes: 1,
        evalBeforeMs: 0,
        disabled: false,
    };
    frameLimiter = {
        capMs: 0,
        lastFrameTime: -1,
        frameMs: 1000 / 60,
        vsyncMs: 1000 / 60,
        windowMinMs: Number.POSITIVE_INFINITY,
        windowTicks: 0,
    };
    newsDisplayed = false;
    latestNewsTimestamp = 0;
    newsManager: NewsManager;
    prestigeArenaSelectedModeIdx = 0;
    prestigeArenaSelectedMap = "main";
    prestigeArenaSelectedTeamMode = 2;
    prestigeArenaSelectedMiniGame: PrivateLobbyMiniGame = DefaultPrivateLobbyMiniGame;
    prestigeArenaRenderedZoneTeams = false;
    prestigeArenaSelectedImpostorCount = DefaultAmongUsImpostorCount;
    prestigeArenaModalRequestedOpen = false;
    prestigeArenaCurrentTab: "battle" | "history" = "battle";
    modeDisplayNameByMap: Record<string, string> = {
        main: "Normal",
        br_main: "Normal",
        br_main_spring: "Spring",
        br_main_summer: "Summer",
        br_desert: "Desert",
        br_faction: "Faction",
        br_halloween: "Halloween",
        br_potato: "Potato",
        br_potato_spring: "Potato Spring",
        br_snow: "Snow",
        br_woods: "Woods",
        br_woods_snow: "Woods Snow",
        br_woods_spring: "Woods Spring",
        br_woods_summer: "Woods Summer",
        br_savannah: "Savannah",
        br_cobalt: "Cobalt",
        br_turkey: "Turkey",
        br_birthday: "Birthday",
        br_beach: "Beach",
        br_contact: "Contact",
        may: "May 4th",
        br_may: "May 4th",
        contact: "Contact",
        woods: "Woods",
        potato: "Potato",
        desert: "Desert",
        savannah: "Savannah",
        snow: "Snow",
        cobalt: "Cobalt",
        perks: "Perks",
        valentine: "Valentine",
        inferno: "Inferno",
        stPatrick: "Saint Patrick",
    };

    getModeDisplayName(mapName: string) {
        return this.modeDisplayNameByMap[mapName] || mapName;
    }

    isBattleRoyaleMiniGame(miniGame?: PrivateLobbyMiniGame) {
        return miniGame === "battle_royale";
    }

    getArenaTeamModeDisplayName(teamMode: number, miniGame?: PrivateLobbyMiniGame) {
        if (isBotDuelMiniGame(miniGame)) return "Solo";
        if (isFreeForAllArena(miniGame, this.teamMenu.roomData.zoneDeathmatchTeams)) {
            return `${FreeForAllLobbyCapacity} players`;
        }
        if (this.isBattleRoyaleMiniGame(miniGame)) {
            const teamModeMap: Record<number, string> = {
                1: "Solo",
                2: "Duo",
                4: "Squad",
            };
            return teamModeMap[teamMode] || "Duo";
        }
        return this.getTeamModeDisplayName(teamMode);
    }

    normalizeRoomTeamCount(teamCount: unknown) {
        return normalizeArenaTeamCount(
            teamCount,
            getMaxArenaTeamCount(
                this.teamMenu.roomData.miniGame || this.prestigeArenaSelectedMiniGame,
                this.teamMenu.roomData.zoneDeathmatchTeams,
            ),
        );
    }

    getArenaTeamCountDisplayName(teamCount: number) {
        return `${teamCount} Teams`;
    }

    getTeamModeDisplayName(teamMode: number) {
        const teamModeMap: Record<number, string> = {
            1: "1v1",
            2: "2v2",
            4: "4v4",
            10: "10v10",
            15: "15v15",
        };
        return teamModeMap[teamMode] || "2v2";
    }

    getTeamModeIcon(teamMode: number) {
        if (teamMode === 1) return "/img/gui/player-gui.svg";
        if (teamMode === 2) return "/img/ui/duo-player.svg";
        return "/img/ui/squad-player.svg";
    }

    getArenaTeamCountIcon() {
        return "/img/ui/squad-player.svg";
    }

    updateLogoBasedOnLanguage(lang: string) {
        const header = $("#start-row-header");
        if (!header.length) return;
        header.toggleClass("lang-ru", lang === "ru");
    }

    constructor() {
        this.account = new Account(this.config);
        this.newsManager = new NewsManager(this.account, () => this.loadNews());
        this.loadoutMenu = new LoadoutMenu(this.account, this.localization, this.config);
        this.pass = new Pass(this.account, this.loadoutMenu, this.localization);
        installMapMissions(this.account, this.localization, () =>
            this.replay ? null : this.game,
        );
        this.siteInfo = new SiteInfo(this.config, this.localization);
        this.loadoutMenu.showCombatLoadoutCategories =
            this.canUseCombatLoadoutCategories.bind(this);

        this.teamMenu = new TeamMenu(
            this.config,
            this.pingTest,
            this.siteInfo,
            this.localization,
            this.audioManager,
            this.onTeamMenuJoinGame.bind(this),
            this.onTeamMenuLeave.bind(this),
        );
        this.teamMenu.onStateUpdated = () => {
            this.syncPrestigeArenaRoomUi();
        };

        const onLoadComplete = () => {
            this.config.load(() => {
                this.configLoaded = true;
                this.tryLoad();
            });
        };
        this.loadBrowserDeps(onLoadComplete);
    }

    async loadBrowserDeps(onLoadCompleteCb: () => void) {
        await SDK.init(this);
        onLoadCompleteCb();
    }

    async tryLoad() {
        if (this.domContentLoaded && this.configLoaded && !this.initialized) {
            this.initialized = true;
            if (window.discordRPC?.isElectron) {
                $("#desktop-downloads").css("display", "none");
            }
            // this should be this.config.config.teamAutofill = true???
            // this.config.teamAutoFill = true;
            if (device.mobile) {
                Menu.applyMobileBrowserStyling(device.tablet);
            }
            if (SDK.isSpellSync) {
                this.localization.setLocale(window.spellSync.language);
                this.updateLogoBasedOnLanguage(window.spellSync.language);
            } else {
                const language =
                    this.config.get("language") || this.localization.detectLocale();
                this.config.set("language", language);
                this.localization.setLocale(language);
                this.updateLogoBasedOnLanguage(language);
            }
            this.localization.populateLanguageSelect();
            this.startPingTest();
            this.siteInfo.load();
            this.localization.localizeIndex();

            const hasInitialInvite =
                window.location.hash.length > 1 && !this.isGoogleFullscreenAdHash();
            if (hasInitialInvite) {
                // Direct invite links should connect before the account, shop, pass,
                // renderer, and game systems perform their startup work.
                this.nameInput.val(this.config.get("playerName") || "");
                this.active = true;
                this.tryJoinTeam(false, undefined, false, undefined, false);
                await this.waitForInitialInviteUi();
            }

            this.account.addEventListener("login", () => {
                // Check for owner notices on login without opening the clan menu.
                if (!this.clanUi && !this.clanUiPromise) {
                    void this.loadClanUi().catch((error) => {
                        if (!this.clanUi) this.clanUiPromise = undefined;
                        console.error("Could not load clan notices", error);
                    });
                }
                discordPresence.setHome(
                    this.account.profile.username ||
                        this.config.get("playerName") ||
                        "Guest",
                );
                this.refreshUi();
                this.newsManager.updateAccess();
            });
            this.account.addEventListener("gpBalance", () => {
                if (!this.shopMenu) {
                    $("#start-gp-display-amount").text(String(this.account.gpBalance));
                }
            });
            this.account.addEventListener("shopBanned", (shopBanned: boolean) => {
                $("#open-store-button")
                    .toggleClass("shop-banned", shopBanned)
                    .attr("title", shopBanned ? "You are banned from the shop." : null);
                if (shopBanned) {
                    this.shopMenu?.modal.hide();
                }
            });
            $("#start-gp-display-amount").text(String(this.account.gpBalance));
            this.newsManager.init();
            this.account.init();

            // Initialize ProfileUi after DOM is ready
            this.profileUi = new ProfileUi(
                this.account,
                this.localization,
                this.loadoutMenu,
                this.errorModal,
            );
            $("#start-shop-shortcut, #open-store-button").on(
                "click.lazyShop",
                (event) => {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    if (this.account.shopBanned) return false;
                    void this.openShopMenu();
                    return false;
                },
            );
            $("#btn-friends").on("click.lazyFriends", (event) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                void this.openFriendsUi();
                return false;
            });
            $("#btn-clans").on("click", () => {
                void this.openClanUi();
            });

            this.nameInput.attr("maxLength", net.Constants.PlayerNameMaxLen);

            this.playMode0Btn.on("click", () => {
                this.tryQuickStartGame(this.getSelectedGameModeIdx());
            });
            this.playMode1Btn.on("click", () => {
                this.tryQuickStartGame(1);
            });
            this.playMode2Btn.on("click", () => {
                this.tryQuickStartGame(2);
            });

            this.serverSelect.on("change", () => {
                const t = this.serverSelect.find(":selected").val();
                this.config.set("region", t as string);
            });
            this.gameModeSelect.on("change", () => {
                this.warmupSelectedGameAssets();
            });
            this.nameInput.on("blur", (_t) => {
                this.setConfigFromDOM();
            });
            this.muteBtns.on("click", (_t) => {
                this.config.set("muteAudio", !this.config.get("muteAudio"));
            });
            this.muteBtns.on("mousedown", (e) => {
                e.stopPropagation();
            });
            $(this.masterSliders).on("mousedown", (e) => {
                e.stopPropagation();
            });
            $(this.soundSliders).on("mousedown", (e) => {
                e.stopPropagation();
            });
            $(this.musicSliders).on("mousedown", (e) => {
                e.stopPropagation();
            });
            this.controllerDeadZoneSliders
                .add(this.controllerAimSliders)
                .add(this.controllerScopedSliders)
                .on("mousedown", (e) => {
                    e.stopPropagation();
                });
            this.masterSliders.on("input", (t) => {
                const r = Number($(t.target).val()) / 100;
                this.audioManager.setMasterVolume(r);
                this.config.set("masterVolume", r);
            });
            this.soundSliders.on("input", (t) => {
                const r = Number($(t.target).val()) / 100;
                this.audioManager.setSoundVolume(r);
                this.config.set("soundVolume", r);
            });
            this.musicSliders.on("input", (t) => {
                const r = Number($(t.target).val()) / 100;
                this.audioManager.setMusicVolume(r);
                this.config.set("musicVolume", r);
            });
            this.controllerDeadZoneSliders.on("input", (t) => {
                this.config.set("controllerDeadZone", Number($(t.target).val()) / 100);
            });
            this.controllerAimSliders.on("input", (t) => {
                this.config.set(
                    "controllerAimSensitivity",
                    Number($(t.target).val()) / 100,
                );
            });
            this.controllerScopedSliders.on("input", (t) => {
                this.config.set(
                    "controllerScopedSensitivity",
                    Number($(t.target).val()) / 100,
                );
            });
            $(".modal-settings-item")
                .children("input")
                .each((_t, r) => {
                    const a = $(r);
                    a.prop("checked", this.config.get(a.prop("id")));
                });
            $(".modal-settings-item > input:checkbox").on("change", (t) => {
                const r = $(t.target);
                this.config.set(r.prop("id"), r.is(":checked"));
            });
            $(".btn-fullscreen-toggle").on("click", () => {
                helpers.toggleFullScreen();
            });
            const fpsCapSelect = $<HTMLSelectElement>("#fps-cap-select");
            fpsCapSelect.val(String(this.getFpsCap()));
            fpsCapSelect.on("change", (t) => {
                this.config.set("fpsCap", Number(t.target.value) || 0);
            });
            this.languageSelect.on("change", (t) => {
                const r = t.target.value;
                if (r) {
                    this.config.set("language", r as ConfigType["language"]);
                    if (SDK.isSpellSync && window.spellSync) {
                        window.spellSync.changeLanguage(r);
                    }
                    this.updateLogoBasedOnLanguage(r);
                }
            });
            $("#btn-create-team").on("click", () => {
                this.tryJoinTeam(true);
            });
            $("#btn-prestige-arena").on("click", () => {
                this.showPrestigeArenaModal();
            });
            $("#arena-mobile-spectators-tab").on("click", () => {
                this.setPrestigeArenaMobilePanel("spectators");
            });
            $("#arena-mobile-chat-tab").on("click", () => {
                this.setPrestigeArenaMobilePanel("chat");
            });
            $("#modal-prestige-close").on("click", () => {
                if (this.teamMenu.active && this.teamMenu.arena && this.teamMenu.joined) {
                    this.hidePrestigeArenaModal();
                    if (window.history) {
                        window.history.replaceState("", "", "/");
                    }
                    $("#news-block").css("display", "block");
                    this.game?.free();
                    this.teamMenu.leave();
                    return;
                }
                this.hidePrestigeArenaModal();
            });
            this.prestigeArenaBattleTab.on("click", () => {
                if (this.teamMenu.active && this.teamMenu.arena && this.teamMenu.joined) {
                    this.setPrestigeArenaTab("battle");
                    return;
                }
                this.setPrestigeArenaTab("battle");
                if (
                    !(this.teamMenu.active && this.teamMenu.arena && this.teamMenu.joined)
                ) {
                    this.setPrestigeArenaUnjoinedUi();
                }
            });
            this.prestigeArenaHistoryTab.on("click", () => {
                this.setPrestigeArenaTab("history");
                void this.loadArenaReplayHistory();
            });
            $("#arena-replay-import").on("change", (event) => {
                const input = event.currentTarget as HTMLInputElement;
                const file = input.files?.[0];
                input.value = "";
                if (file) void this.importArenaReplay(file);
            });
            this.prestigeArenaCreateTab.on("click", () => {
                if (this.teamMenu.active && this.teamMenu.arena && this.teamMenu.joined) {
                    if (!this.teamMenu.isLeader) {
                        this.setPrestigeArenaTab("battle");
                        return;
                    }
                    this.populatePrestigeArenaModes();
                    this.syncPrestigeArenaCreateOptions();
                    this.setPrestigeArenaTab("battle");
                    this.renderPrestigeArenaTeams();
                    return;
                }
                this.setPrestigeArenaTab("battle");
                if (
                    !(this.teamMenu.active && this.teamMenu.arena && this.teamMenu.joined)
                ) {
                    this.setPrestigeArenaUnjoinedUi();
                }
            });
            this.prestigeArenaJoinBtn.on("click", () => {
                if (this.teamMenu.active && this.teamMenu.arena && this.teamMenu.joined) {
                    if (this.teamMenu.isLeader) {
                        this.teamMenu.tryStartGame();
                    } else if (
                        this.isBattleRoyaleMiniGame(this.teamMenu.roomData.miniGame) ||
                        isBotDuelMiniGame(this.teamMenu.roomData.miniGame)
                    ) {
                        this.teamMenu.joinCurrentArenaGame();
                    }
                    return;
                }
                const codeInput = (this.prestigeArenaCodeInput.val() || "").trim();
                const parsedInvite = this.parseInviteTarget(codeInput, true);
                if (parsedInvite.roomUrl.length !== 6) {
                    this.showErrorModal(
                        this.localization.translate("index-arena-invalid-code"),
                    );
                    return;
                }
                this.hidePrestigeArenaModal();
                this.tryJoinTeam(false, codeInput, true, {
                    preferredTeam: parsedInvite.preferredTeam,
                    spectator: parsedInvite.spectator,
                });
            });
            this.prestigeArenaLoadoutBtn.on("click", () => {
                this.loadoutMenu.show();
                return false;
            });
            $("#battle-spectate-all").on("click", () =>
                this.teamMenu.changeArenaRoster("spectateAll"),
            );
            $("#battle-shuffle-teams").on("click", () =>
                this.teamMenu.changeArenaRoster("shuffleTeams"),
            );
            $("#battle-mmr-shuffle").on("click", () =>
                this.teamMenu.changeArenaRoster("mmrShuffle"),
            );
            $("#battle-search-button").on("click", () => {
                this.prestigeArenaJoinBtn.trigger("click");
            });
            this.prestigeArenaCodeInput.on("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    this.prestigeArenaJoinBtn.trigger("click");
                }
            });
            this.prestigeArenaCodeInput.on("input", () => {
                this.updatePrestigeJoinButtonState();
                this.updatePrestigeArenaJoinPreview();
            });
            this.prestigeArenaCopyCodeBtn.on("click", (e) => {
                const code = (this.prestigeArenaRoomCode.text() || "").trim();
                if (!code) return;
                const miniGameDef = getPrivateLobbyMiniGameDef(
                    this.teamMenu.roomData.miniGame,
                );
                const inviteUrl = new URL(window.location.href);
                inviteUrl.search = "?arena";
                const singleTeam =
                    miniGameDef.singleTeam &&
                    !isZoneDeathmatchTeams(
                        miniGameDef.id,
                        this.teamMenu.roomData.zoneDeathmatchTeams,
                    );
                inviteUrl.hash = singleTeam ? `#${code}?A` : `#${code}`;
                helpers.copyTextToClipboard(inviteUrl.toString());
                this.showCopyToast(
                    this.prestigeArenaCopyCodeBtn.offset()?.left ?? e.pageX,
                    this.prestigeArenaCopyCodeBtn.offset()?.top ?? e.pageY,
                );
            });
            this.prestigeArenaHideCodeBtn.on("click", () => {
                const hidden = !this.config.get("teamInviteHidden");
                this.config.set("teamInviteHidden", hidden);
                this.teamMenu.hideUrl = hidden;
                this.teamMenu.applyInviteCodeVisibility();
                this.applyPrestigeArenaCodeVisibility();
            });
            this.prestigeArenaModeDropdown.on("click", () => {
                const visible = this.prestigeArenaModeSelection.css("display") !== "none";
                this.prestigeArenaModeSelection.css("display", visible ? "none" : "grid");
                if (!visible) {
                    this.prestigeArenaTypeSelection.css("display", "none");
                    this.prestigeArenaTeamCountSelection.css("display", "none");
                    this.prestigeArenaMiniGameSelection.css("display", "none");
                    this.prestigeArenaImpostorCountSelection.css("display", "none");
                    this.hidePrestigeArenaBattleSelections();
                }
            });
            this.prestigeArenaTypeDropdown.on("click", () => {
                const visible = this.prestigeArenaTypeSelection.css("display") !== "none";
                this.prestigeArenaTypeSelection.css("display", visible ? "none" : "grid");
                if (!visible) {
                    this.prestigeArenaModeSelection.css("display", "none");
                    this.prestigeArenaTeamCountSelection.css("display", "none");
                    this.prestigeArenaMiniGameSelection.css("display", "none");
                    this.prestigeArenaImpostorCountSelection.css("display", "none");
                    this.hidePrestigeArenaBattleSelections();
                }
            });
            $("#create-first-to, #battle-first-to").on("change", (event) => {
                if (this.teamMenu.joined && !this.canEditPrestigeArenaLiveOptions())
                    return;
                const firstTo = normalizeDeathmatchFirstTo(
                    Number($(event.currentTarget).val()),
                );
                if (this.teamMenu.active && this.teamMenu.arena) {
                    this.teamMenu.setRoomProperty("deathmatchFirstTo", firstTo);
                } else {
                    this.teamMenu.roomData.deathmatchFirstTo = firstTo;
                }
                this.syncPrestigeArenaAmongUsOptions();
            });
            this.prestigeArenaTeamCountDropdown.on("click", () => {
                const visible =
                    this.prestigeArenaTeamCountSelection.css("display") !== "none";
                this.prestigeArenaTeamCountSelection.css(
                    "display",
                    visible ? "none" : "grid",
                );
                if (!visible) {
                    this.prestigeArenaModeSelection.css("display", "none");
                    this.prestigeArenaTypeSelection.css("display", "none");
                    this.prestigeArenaMiniGameSelection.css("display", "none");
                    this.prestigeArenaImpostorCountSelection.css("display", "none");
                    this.hidePrestigeArenaBattleSelections();
                }
            });
            this.prestigeArenaMiniGameDropdown.on("click", () => {
                const visible =
                    this.prestigeArenaMiniGameSelection.css("display") !== "none";
                this.prestigeArenaMiniGameSelection.css(
                    "display",
                    visible ? "none" : "grid",
                );
                if (!visible) {
                    this.prestigeArenaModeSelection.css("display", "none");
                    this.prestigeArenaTypeSelection.css("display", "none");
                    this.prestigeArenaTeamCountSelection.css("display", "none");
                    this.prestigeArenaImpostorCountSelection.css("display", "none");
                    this.hidePrestigeArenaBattleSelections();
                }
            });

            this.prestigeArenaZoneModeBtn
                .add(this.prestigeArenaBattleZoneModeBtn)
                .on("click", () => {
                    const zones = PrivateLobbyZoneModes.map((zone) => zone.id);
                    const current = zones.indexOf(
                        this.teamMenu.roomData.zoneMode || "classic",
                    );
                    this.setPrestigeArenaZoneMode(zones[(current + 1) % zones.length]);
                });
            this.prestigeArenaStartingGunsBtn
                .add(this.prestigeArenaBattleStartingGunsBtn)
                .on("click", () => {
                    this.startingGunsPicker ??= new StartingGunsPicker({
                        getGuns: () => this.teamMenu.roomData.startingGuns,
                        canEdit: () => this.canEditPrestigeArenaOptions(),
                        onChange: (guns) => this.setPrestigeArenaStartingGuns(guns),
                    });
                    this.startingGunsPicker.open();
                });
            this.prestigeArenaMapSettingsBtn
                .add(this.prestigeArenaBattleMapSettingsBtn)
                .on("click", () => {
                    this.mapSettingsPicker ??= new MapSettingsPicker({
                        getSettings: () => this.teamMenu.roomData.mapSettings,
                        canEdit: () => this.canEditPrestigeArenaOptions(),
                        onChange: (settings) =>
                            this.setPrestigeArenaMapSettings(settings),
                    });
                    this.mapSettingsPicker.open();
                });
            this.prestigeArenaImpostorCountDropdown.on("click", () => {
                if (
                    this.teamMenu.active &&
                    this.teamMenu.arena &&
                    this.teamMenu.joined &&
                    !this.teamMenu.isLeader
                ) {
                    return;
                }
                const visible =
                    this.prestigeArenaImpostorCountSelection.css("display") !== "none";
                this.prestigeArenaImpostorCountSelection.css(
                    "display",
                    visible ? "none" : "grid",
                );
                if (!visible) {
                    this.prestigeArenaModeSelection.css("display", "none");
                    this.prestigeArenaTypeSelection.css("display", "none");
                    this.prestigeArenaTeamCountSelection.css("display", "none");
                    this.prestigeArenaMiniGameSelection.css("display", "none");
                    this.hidePrestigeArenaBattleSelections();
                }
            });
            this.prestigeArenaBattleModeRow.on("click", () => {
                if (!this.canEditPrestigeArenaLiveOptions()) return;
                this.togglePrestigeArenaBattleSelection(
                    this.prestigeArenaBattleModeSelection,
                    this.prestigeArenaBattleModeRow,
                );
            });
            this.prestigeArenaBattleTypeRow.on("click", () => {
                if (!this.canEditPrestigeArenaLiveOptions()) return;
                this.togglePrestigeArenaBattleSelection(
                    this.prestigeArenaBattleTypeSelection,
                    this.prestigeArenaBattleTypeRow,
                );
            });
            this.prestigeArenaBattleTeamCountRow.on("click", () => {
                if (!this.canEditPrestigeArenaLiveOptions()) return;
                this.togglePrestigeArenaBattleSelection(
                    this.prestigeArenaBattleTeamCountSelection,
                    this.prestigeArenaBattleTeamCountRow,
                );
            });
            this.prestigeArenaBattleMiniGameRow.on("click", () => {
                if (!this.canEditPrestigeArenaLiveOptions()) return;
                this.togglePrestigeArenaBattleSelection(
                    this.prestigeArenaBattleMiniGameSelection,
                    this.prestigeArenaBattleMiniGameRow,
                );
            });
            this.prestigeArenaBattleImpostorCountRow.on("click", () => {
                if (!this.canEditPrestigeArenaLiveOptions()) return;
                this.togglePrestigeArenaBattleSelection(
                    this.prestigeArenaBattleImpostorCountSelection,
                    this.prestigeArenaBattleImpostorCountRow,
                );
            });
            $(document).on("click", (e) => {
                if (!this.prestigeArenaModal.hasClass("is-open")) return;
                const target = $(e.target);
                if (
                    target.closest(
                        [
                            "#create-mode",
                            "#create-type",
                            "#create-team-count",
                            "#create-minigame",
                            "#create-impostors",
                            "#create-mode-selection",
                            "#create-type-selection",
                            "#create-team-count-selection",
                            "#create-minigame-selection",
                            "#create-impostors-selection",
                            "#modal-battle-window .battle-mode",
                            "#modal-battle-window .battle-type",
                            "#modal-battle-window .battle-team-count",
                            "#modal-battle-window .battle-minigame",
                            "#modal-battle-window .battle-impostors",
                            "#battle-mode-selection",
                            "#battle-type-selection",
                            "#battle-team-count-selection",
                            "#battle-minigame-selection",
                            "#battle-impostors-selection",
                        ].join(","),
                    ).length
                ) {
                    return;
                }
                this.prestigeArenaModeSelection.css("display", "none");
                this.prestigeArenaTypeSelection.css("display", "none");
                this.prestigeArenaTeamCountSelection.css("display", "none");
                this.prestigeArenaMiniGameSelection.css("display", "none");
                this.prestigeArenaImpostorCountSelection.css("display", "none");
                this.hidePrestigeArenaBattleSelections();
            });
            this.prestigeArenaRegionSelect.on("change", () => {
                const region = this.prestigeArenaRegionSelect.find(":selected").val();
                if (region) {
                    this.config.set("region", region as string);
                    if (
                        this.teamMenu.active &&
                        this.teamMenu.arena &&
                        this.teamMenu.joined &&
                        this.teamMenu.isLeader
                    ) {
                        this.teamMenu.setRoomProperty("region", region as string);
                    }
                }
            });
            this.prestigeArenaBattleRegionSelect.on("change", () => {
                const region = this.prestigeArenaBattleRegionSelect
                    .find(":selected")
                    .val();
                if (region && this.canEditPrestigeArenaLiveOptions()) {
                    this.config.set("region", region as string);
                    this.teamMenu.setRoomProperty("region", region as string);
                }
            });
            this.prestigeArenaDisableAirstrikesBtn.on("click", () => {
                this.setPrestigeArenaCreateOption(
                    "disableAirstrikes",
                    !this.teamMenu.roomData.disableAirstrikes,
                );
            });
            this.prestigeArenaMovingZoneBtn.on("click", () => {
                this.setPrestigeArenaCreateOption(
                    "movingZone",
                    !this.teamMenu.roomData.movingZone,
                );
            });
            this.prestigeArenaDisablePerksBtn.on("click", () => {
                this.setPrestigeArenaCreateOption(
                    "disablePerks",
                    !this.teamMenu.roomData.disablePerks,
                );
            });
            this.prestigeArenaDisableLootingBtn.on("click", () => {
                this.setPrestigeArenaCreateOption(
                    "disableLooting",
                    !this.teamMenu.roomData.disableLooting,
                );
            });
            this.prestigeArenaHideEnemiesBtn.on("click", () => {
                this.setPrestigeArenaCreateOption(
                    "showEnemiesOnMap",
                    this.teamMenu.roomData.showEnemiesOnMap === false,
                );
            });
            this.prestigeArenaBattleDisableAirstrikesBtn.on("click", () => {
                this.setPrestigeArenaCreateOption(
                    "disableAirstrikes",
                    !this.teamMenu.roomData.disableAirstrikes,
                );
            });
            this.prestigeArenaBattleMovingZoneBtn.on("click", () => {
                this.setPrestigeArenaCreateOption(
                    "movingZone",
                    !this.teamMenu.roomData.movingZone,
                );
            });
            this.prestigeArenaBattleDisablePerksBtn.on("click", () => {
                this.setPrestigeArenaCreateOption(
                    "disablePerks",
                    !this.teamMenu.roomData.disablePerks,
                );
            });
            this.prestigeArenaBattleDisableLootingBtn.on("click", () => {
                this.setPrestigeArenaCreateOption(
                    "disableLooting",
                    !this.teamMenu.roomData.disableLooting,
                );
            });
            this.prestigeArenaNoLootBtns.on("click", () => {
                this.setPrestigeArenaCreateOption(
                    "noLoot",
                    !this.teamMenu.roomData.noLoot,
                );
            });
            this.prestigeArenaKnockdownsBtns.on("click", () => {
                this.setPrestigeArenaCreateOption(
                    "knockdowns",
                    !this.teamMenu.roomData.knockdowns,
                );
            });
            this.prestigeArenaZoneTeamsBtns.on("click", () => {
                if (!this.canEditPrestigeArenaOptions()) return;
                this.setPrestigeArenaCreateOption(
                    "zoneDeathmatchTeams",
                    !this.teamMenu.roomData.zoneDeathmatchTeams,
                );
            });
            this.prestigeArenaBattleHideEnemiesBtn.on("click", () => {
                this.setPrestigeArenaCreateOption(
                    "showEnemiesOnMap",
                    this.teamMenu.roomData.showEnemiesOnMap === false,
                );
            });
            this.prestigeArenaCreateBtn.on("click", () => {
                if (!this.account.loggedIn) {
                    this.profileUi.showLoginMenu({ modal: true });
                    return;
                }
                if (this.teamMenu.active && this.teamMenu.arena && this.teamMenu.joined) {
                    this.setPrestigeArenaTab("battle");
                    return;
                }
                const modeIdx = this.prestigeArenaSelectedModeIdx;
                if (Number.isFinite(modeIdx) && modeIdx >= 0) {
                    this.config.set("gameModeIdx", modeIdx);
                }
                this.teamMenu.roomData.miniGame = this.prestigeArenaSelectedMiniGame;
                this.teamMenu.roomData.amongUsImpostorCount =
                    this.prestigeArenaSelectedImpostorCount;
                this.tryJoinTeam(true, undefined, true);
            });
            $("#btn-team-mobile-link-join").on("click", () => {
                const t = $<HTMLInputElement>("#team-link-input").val()?.trim()!;
                if (t.length > 0) {
                    $("#team-mobile-link").css("display", "none");
                    this.tryJoinTeam(false, t);
                } else {
                    $("#team-mobile-link-desc").css("display", "none");
                    $("#team-mobile-link-warning").css("display", "none").fadeIn(100);
                }
            });
            $("#btn-team-leave, #btn-team-close").on("click", () => {
                if (window.history) {
                    window.history.replaceState("", "", "/");
                }
                $("#news-block").css("display", "block");
                this.game?.free();
                this.teamMenu.leave();
            });
            const staticNewsDate = String($("#news-current").data("date") ?? "");
            this.latestNewsTimestamp = new Date(staticNewsDate).getTime() || 0;
            $(".news-toggle").on("click", () => {
                this.config.set("lastNewsTimestamp", this.latestNewsTimestamp);
                $(".news-toggle").find(".account-alert").css("display", "none");
                $("#friends-wrapper").removeClass("open");
                $("#news-wrapper").fadeIn(250);
                this.newsDisplayed = true;
            });
            $("#news-wrapper").on("click touchend", (e) => {
                if ($(e.target).closest("#modal-news-card").length === 0) {
                    $("#news-wrapper").fadeOut(250);
                    this.newsDisplayed = false;
                    return false;
                }
            });
            $(".pass-toggle").on("click", () => {
                $("#news-wrapper").fadeOut(250);
                this.newsDisplayed = false;
            });
            this.updateNewsAlert();
            void this.loadNews();
            this.setDOMFromConfig();
            this.setAppActive(true);
            const domCanvas = document.querySelector<HTMLCanvasElement>("#cvs")!;

            const performanceMode = Boolean(this.config.get("performanceMode"));
            setPerformanceMode(performanceMode);
            const rendererRes = performanceMode
                ? 0.75
                : this.config.get("highResTex")
                  ? math.clamp(window.devicePixelRatio || 1, 1, 2)
                  : 1;

            if (device.os == "ios") {
                PIXI.settings.PRECISION_FRAGMENT = PIXI.PRECISION.HIGH;
            }

            const createPixiApplication = (forceCanvas: boolean) => {
                return new PIXI.Application({
                    width: window.innerWidth,
                    height: window.innerHeight,
                    view: domCanvas,
                    antialias: false,
                    resolution: rendererRes,
                    powerPreference: "high-performance",
                    hello: true,
                    forceCanvas,
                });
            };
            let pixi = null;
            try {
                pixi = createPixiApplication(false);
            } catch (_e) {
                pixi = createPixiApplication(true);
            }
            this.pixi = pixi;
            if (isSoftwareRenderer(this.pixi.renderer)) {
                this.pixi.renderer.resolution = Math.min(rendererRes, 0.75);
                if (!device.mobile) {
                    this.showSoftwareRenderingWarning();
                }
            }
            this.pixi.renderer.events.destroy();
            this.pixi.ticker.add(this.onTick, this);
            this.pixi.ticker.remove(this.pixi.render, this.pixi);
            this.pixi.renderer.background.color = 7378501;
            this.resourceManager = new ResourceManager(
                this.pixi.renderer,
                this.audioManager,
                this.config,
            );
            this.input = new InputHandler(document.getElementById("game-touch-area")!);
            this.inputBinds = new InputBinds(this.input, this.config);
            this.inputBindUi = new InputBindUi(
                this.input,
                this.inputBinds,
                this.localization,
            );
            const onJoin = () => {
                this.loadoutDisplay!.free();
                this.game!.init();
                this.onResize();
                this.findGameAttempts = 0;
                this.ambience.onGameStart();
                const currentLoadout = this.config.get("loadout");
                if (currentLoadout?.crosshair) {
                    crosshair.setGameCrosshair(currentLoadout.crosshair);
                }
            };
            const onQuit = (errMsg?: string) => {
                this.replay?.free();
                this.replay = undefined;
                if (this.account.loggedIn) {
                    this.pass.scheduleUpdatePass(
                        this.game!.m_updatePass ? this.game!.m_updatePassDelay : 1,
                    );
                }
                this.game!.free();
                this.errorMessage = this.localization.translate(errMsg || "");
                this.teamMenu.onGameComplete();
                this.ambience.onGameComplete(this.audioManager);
                this.setAppActive(true);
                this.setPlayLockout(false);
                if (errMsg == "index-invalid-protocol") {
                    this.showInvalidProtocolModal();
                }
                if (errMsg == "rate_limited") {
                    this.onJoinGameError(errMsg);
                }
                if (errMsg) {
                    this.showErrorModal(errMsg);
                }
                if (errMsg) {
                    console.warn("Game quit with error", errMsg);
                } else {
                    console.log("Game quit");
                }
                SDK.gamePlayStop();
                if (!errMsg) {
                    this.lobbyReturnAdCounter++;
                    if (this.lobbyReturnAdCounter % 3 === 0) {
                        const teamLobbyHistoryPath = this.getTeamLobbyHistoryPath();
                        this.lobbyReturnAdShowing = true;
                        console.info("[H5 Ads] Requesting return-to-lobby ad");
                        googleH5Ads.requestInterstitial("next", "return-to-lobby", {
                            adBreakDone: (placementInfo?: GoogleH5AdPlacementInfo) => {
                                console.info(
                                    "[H5 Ads] return-to-lobby ad finished",
                                    placementInfo?.breakStatus ?? "not_requested",
                                );
                                this.lobbyReturnAdShowing = false;
                                this.restoreTeamLobbyHistoryPath(teamLobbyHistoryPath);
                            },
                        });
                    }
                }
            };
            this.game = new Game(
                this.pixi,
                this.audioManager,
                this.localization,
                this.config,
                this.input,
                this.inputBinds,
                this.inputBindUi,
                this.ambience,
                this.resourceManager,
                onJoin,
                onQuit,
            );
            this.loadoutDisplay = new LoadoutDisplay(
                this.pixi,
                this.audioManager,
                this.config,
                this.inputBinds,
                this.account,
            );
            this.loadoutMenu.loadoutDisplay = this.loadoutDisplay;
            this.onResize();
            Menu.setupModals(this.inputBinds, this.inputBindUi);
            this.onConfigModified();
            this.config.addModifiedListener(this.onConfigModified.bind(this));
            loadStaticDomImages();

            SDK.gameLoadComplete();
            this.scheduleInitialGameAssetWarmup();

            const replayGameId = new URLSearchParams(window.location.search).get(
                "replay",
            );
            if (replayGameId) {
                await this.startServerReplay(replayGameId);
            }
        }
    }

    private scheduleInitialGameAssetWarmup() {
        // Give the browser a chance to paint the usable menu/lobby before PIXI
        // parses and uploads the large game atlases. This still starts
        // automatically; entering a match never initiates the download.
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                setTimeout(() => {
                    if (!this.resourceManager) return;
                    if (this.teamMenu.active && this.teamMenu.arena) {
                        this.warmupArenaLobbyMapAssets();
                    } else {
                        this.warmupSelectedGameAssets();
                    }
                }, 0);
            });
        });
    }

    private warmupSelectedGameAssets() {
        if (!this.resourceManager) return;
        const mode = this.siteInfo.info.modes?.[this.getSelectedGameModeIdx()];
        this.resourceManager.loadMapAssets(mode?.mapName || "main");
    }

    onUnload() {
        this.replay?.free();
        this.teamMenu.leave();
    }

    onResize() {
        device.onResize();
        Menu.onResize();
        this.loadoutMenu.onResize();
        this.updatePrestigeArenaScale();
        this.pixi?.renderer.resize(device.screenWidth, device.screenHeight);
        if (this.game?.initialized) {
            this.game.resize();
        }
        if (this.loadoutDisplay?.initialized) {
            this.loadoutDisplay.resize();
        }
        this.refreshUi();
    }

    startPingTest() {
        const regions = this.config.get("regionSelected")
            ? [this.config.get("region")!]
            : this.pingTest.getRegionList();
        this.pingTest.start(regions);
    }

    updateNewsAlert() {
        const lastViewed = this.config.get("lastNewsTimestamp") ?? 0;
        $(".news-toggle")
            .find(".account-alert")
            .css("display", this.latestNewsTimestamp > lastViewed ? "block" : "none");
    }

    async loadNews() {
        try {
            const response = await fetch(api.resolveUrl("/api/news"), {
                cache: "no-store",
                headers: { Accept: "application/json" },
            });
            if (!response.ok) return;

            const data = (await response.json()) as Partial<NewsResponse>;
            const container = $("#news-dynamic").empty();
            const staticNewsDate = String($("#news-current").data("date") ?? "");
            let latestTimestamp = new Date(staticNewsDate).getTime() || 0;
            if (!Array.isArray(data.posts) || data.posts.length === 0) {
                this.latestNewsTimestamp = latestTimestamp;
                this.updateNewsAlert();
                return;
            }

            for (const post of data.posts) {
                if (
                    !post ||
                    typeof post.title !== "string" ||
                    typeof post.content !== "string" ||
                    typeof post.publishedAt !== "string"
                ) {
                    continue;
                }

                const publishedAt = new Date(post.publishedAt);
                const timestamp = publishedAt.getTime();
                if (!Number.isFinite(timestamp)) continue;

                latestTimestamp = Math.max(latestTimestamp, timestamp);
                const postElement = $("<div>").attr("data-date", post.publishedAt);
                const dateText =
                    typeof post.dateText === "string" && post.dateText.trim()
                        ? post.dateText
                        : publishedAt.toLocaleDateString(undefined, {
                              year: "numeric",
                              month: "long",
                              day: "numeric",
                          });
                postElement.append(
                    $("<small>").addClass("news-date").text(dateText),
                    $("<p>")
                        .addClass("news-paragraph")
                        .append($("<strong>").text(post.title)),
                );
                appendNewsDocument(postElement, post);
                container.append(postElement);
            }

            this.latestNewsTimestamp = latestTimestamp;
            this.updateNewsAlert();
        } catch {
            // Keep the static news visible when the API or database is unavailable.
        }
    }

    private loadShopMenu() {
        if (this.shopMenu) return Promise.resolve(this.shopMenu);
        if (!this.shopMenuPromise) {
            this.shopMenuPromise = import("./ui/shopMenu").then(({ ShopMenu }) => {
                const menu = new ShopMenu(this.account, this.localization);
                this.shopMenu = menu;
                return menu;
            });
        }
        return this.shopMenuPromise;
    }

    private async openShopMenu() {
        const menu = await this.loadShopMenu();
        $("#start-shop-shortcut, #open-store-button").off(".lazyShop");
        menu.modal.show(true);
    }

    private loadFriendsUi() {
        if (this.friendsUi) return Promise.resolve(this.friendsUi);
        if (!this.friendsUiPromise) {
            this.friendsUiPromise = import("./ui/friendsUi").then(({ FriendsUi }) => {
                const ui = new FriendsUi(this.account, this.profileUi, () => this.active);
                this.friendsUi = ui;
                this.startSocialEvents();
                return ui;
            });
        }
        return this.friendsUiPromise;
    }

    private async openFriendsUi() {
        if (!this.account.loggedIn) {
            this.profileUi.showLoginMenu({ modal: true });
            return;
        }
        const ui = await this.loadFriendsUi();
        $("#btn-friends").off(".lazyFriends");
        ui.show();
    }

    private loadClanUi() {
        if (this.clanUi) return Promise.resolve(this.clanUi);
        if (!this.clanUiPromise) {
            this.clanUiPromise = import("./ui/clanUi").then(({ ClanUi }) => {
                const ui = new ClanUi(this.account, this.localization, () => this.active);
                this.clanUi = ui;
                this.startSocialEvents();
                return ui;
            });
        }
        return this.clanUiPromise;
    }

    private async openClanUi() {
        if (!this.account.loggedIn) {
            this.profileUi.showLoginMenu({ modal: true });
            return;
        }
        const ui = await this.loadClanUi();
        ui.showMainModal();
    }

    startSocialEvents() {
        if (this.socialEvents || !this.account.loggedIn || !("EventSource" in window)) {
            return;
        }

        const events = new EventSource(api.resolveUrl("/api/events"), {
            withCredentials: true,
        });
        events.addEventListener("friends_changed", () => {
            if (this.friendsUi) {
                this.account.loadFriends(undefined, true);
            }
        });
        events.addEventListener("clan_messages_changed", (event) => {
            const data = this.parseSocialEvent(event);
            const clanUi = this.clanUi;
            if (
                clanUi &&
                data?.clanId &&
                clanUi.viewingClan?.id === data.clanId &&
                clanUi.clanPageModal.isVisible()
            ) {
                clanUi.loadNewClanMessages();
            }
        });
        events.addEventListener("clan_mentions_changed", (event) => {
            const data = this.parseSocialEvent(event);
            const clanUi = this.clanUi;
            if (clanUi && data?.clanId && clanUi.currentClan?.id === data.clanId) {
                clanUi.loadMentionNotifications(true);
            }
        });
        events.addEventListener("clan_join_requests_changed", (event) => {
            const data = this.parseSocialEvent(event);
            const clanUi = this.clanUi;
            if (clanUi && data?.clanId && clanUi.currentClan?.id === data.clanId) {
                clanUi.loadMyClan();
                if (
                    clanUi.viewingClan?.id === data.clanId &&
                    clanUi.clanPageModal.isVisible()
                ) {
                    clanUi.loadClanDetail(
                        data.clanId,
                        clanUi.getSelectedClanDetailSeason(),
                    );
                }
            }
        });
        events.addEventListener("clan_members_changed", (event) => {
            const data = this.parseSocialEvent(event);
            const clanUi = this.clanUi;
            if (!clanUi || !data?.clanId) return;
            if (clanUi.currentClan?.id === data.clanId) {
                clanUi.loadMyClan();
            }
            if (
                clanUi.viewingClan?.id === data.clanId &&
                clanUi.clanPageModal.isVisible()
            ) {
                clanUi.loadClanDetail(data.clanId, clanUi.getSelectedClanDetailSeason());
            }
        });
        events.onerror = () => {
            // EventSource reconnects automatically. The existing slow polling remains
            // as a fallback if the stream cannot be maintained.
        };
        this.socialEvents = events;
    }

    parseSocialEvent(event: Event) {
        try {
            return JSON.parse((event as MessageEvent).data || "{}") as {
                type?: string;
                clanId?: string;
            };
        } catch {
            return undefined;
        }
    }

    setAppActive(active: boolean) {
        if (!active) {
            const currentLoadout = this.config.get("loadout");
            if (currentLoadout?.crosshair) {
                setTimeout(() => {
                    crosshair.setGameCrosshair(currentLoadout.crosshair);
                }, 100);
            }
        }
        this.active = active;
        this.quickPlayPendingModeIdx = -1;
        this.refreshUi();

        // Certain systems, like the account, can throw errors
        // while the user is already in a game.
        // Seeing these errors when returning to the menu would be
        // confusing, so we'll hide the modal instead.
        if (active) {
            this.errorModal.hide();
        }
    }

    setPlayLockout(lock: boolean) {
        const delay = lock ? 0 : 1000;
        this.playButtons
            .stop()
            .delay(delay)
            .animate(
                {
                    opacity: lock ? 0.5 : 1,
                },
                250,
            );
        this.playLoading
            .stop()
            .delay(delay)
            .animate(
                {
                    opacity: lock ? 1 : 0,
                },
                {
                    duration: 250,
                    start: () => {
                        this.playLoading.css({
                            "pointer-events": lock ? "initial" : "none",
                        });
                    },
                },
            );
    }

    onTeamMenuJoinGame(data: FindGameMatchData) {
        // Team/private lobby joins should start immediately; delaying on account
        // requests can cause hidden-tab clients to miss the join window.
        this.joinGame(data);
    }

    onTeamMenuLeave(errTxt = "") {
        this.hidePrestigeArenaModal();
        if (errTxt && errTxt != "" && window.history) {
            window.history.replaceState("", "", "/");
        }
        this.showErrorModal(errTxt);

        this.errorMessage = errTxt;
        this.setDOMFromConfig();
        this.refreshUi();
    }

    isGoogleFullscreenAdHash(hash = window.location.hash) {
        return hash === "#goog_fullscreen_ad";
    }

    getTeamLobbyHistoryPath() {
        if (!(this.teamMenu.active && this.teamMenu.joined)) return "";
        if (!this.teamMenu.roomData.roomUrl) return "";
        return this.teamMenu.arena
            ? `/?arena${this.teamMenu.roomData.roomUrl}`
            : this.teamMenu.roomData.roomUrl;
    }

    restoreTeamLobbyHistoryPath(historyPath: string) {
        if (!historyPath || !window.history) return;

        const nextUrl = new URL(historyPath, window.location.href);
        const currentPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        const nextPath = `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`;
        if (currentPath !== nextPath) {
            window.history.replaceState("", "", historyPath);
        }
    }

    // Config
    setConfigFromDOM() {
        const playerName = helpers.sanitizeNameInput(this.nameInput.val() as string);
        this.config.set("playerName", playerName);
        discordPresence.setHome(
            (this.account.loggedIn && this.account.profile.username) || playerName,
        );
        const region = this.serverSelect.find(":selected").val();
        this.config.set("region", region as string);
        const gameModeIdx = this.getSelectedGameModeIdx();
        if (gameModeIdx >= 0) {
            this.config.set("gameModeIdx", gameModeIdx);
        }
    }

    setDOMFromConfig() {
        $("#ff-menu-event").toggle(isFreeFallTicketLive());

        if (SDK.isAnySDK && !this.config.get("playerName")) {
            SDK.getPlayerName().then((username) => {
                if (!username) return;
                this.config.set("playerName", username);
                this.nameInput.val(username);
                discordPresence.setHome(username);
            });
        }

        const playerName = this.config.get("playerName")!;
        this.nameInput.val(playerName);
        discordPresence.setHome(
            (this.account.loggedIn && this.account.profile.username) || playerName,
        );
        this.serverSelect.find("option").each((_i, ele) => {
            const spellSyncLang = SDK.isSpellSync && window.spellSync.language;
            const configRegion = this.config.get("region");
            ele.selected = spellSyncLang
                ? ele.value === spellSyncLang
                : ele.value === configRegion;
        });
        this.gameModeSelect.val(String(this.getConfiguredGameModeIdx()));
        this.syncPrestigeArenaRegions();
        this.languageSelect.val(this.localization.getLocale());
    }

    getConfiguredGameModeIdx() {
        const modes = this.siteInfo.info.modes || [];
        const configuredMode = this.config.get("gameModeIdx")!;
        if (modes[configuredMode]?.enabled) {
            return configuredMode;
        }
        const firstEnabledMode = modes.findIndex((mode) => mode.enabled);
        return firstEnabledMode >= 0 ? firstEnabledMode : 0;
    }

    getSelectedGameModeIdx() {
        const selected = Number(this.gameModeSelect.val());
        if (Number.isFinite(selected)) {
            return selected;
        }
        return this.getConfiguredGameModeIdx();
    }

    isBattleRoyaleModeIdx(gameModeIdx: number) {
        const mapName = this.siteInfo.info.modes?.[gameModeIdx]?.mapName || "";
        return mapName.startsWith("br_");
    }

    canUseCombatLoadoutCategories() {
        const arenaModeIdx =
            this.teamMenu.active && this.teamMenu.arena && this.teamMenu.joined
                ? this.teamMenu.roomData.gameModeIdx
                : -1;
        const modeIdx =
            Number.isFinite(arenaModeIdx) && arenaModeIdx >= 0
                ? arenaModeIdx
                : this.getSelectedGameModeIdx();
        return !this.isBattleRoyaleModeIdx(modeIdx);
    }

    syncPrestigeArenaRegions() {
        this.prestigeArenaRegionOpts.empty();
        this.prestigeArenaBattleRegionOpts.empty();
        $("#server-opts")
            .children("option")
            .each((_i, sourceOption) => {
                this.prestigeArenaRegionOpts.append($(sourceOption).clone());
                this.prestigeArenaBattleRegionOpts.append($(sourceOption).clone());
            });

        const configRegion = this.config.get("region");
        let foundSelected = false;
        this.prestigeArenaRegionSelect.find("option").each((_i, option) => {
            option.selected = option.value === configRegion;
            foundSelected = foundSelected || option.selected;
        });
        if (!foundSelected) {
            this.prestigeArenaRegionSelect.find("option").first().prop("selected", true);
        }

        const roomRegion = this.teamMenu.roomData.region || configRegion;
        let foundBattleSelected = false;
        this.prestigeArenaBattleRegionSelect.find("option").each((_i, option) => {
            option.selected = option.value === roomRegion;
            foundBattleSelected = foundBattleSelected || option.selected;
        });
        if (!foundBattleSelected) {
            this.prestigeArenaBattleRegionSelect
                .find("option")
                .first()
                .prop("selected", true);
        }
    }

    onConfigModified(key?: string) {
        const muteAudio = this.config.get("muteAudio")!;
        if (muteAudio != this.audioManager.mute) {
            this.muteBtns.removeClass(muteAudio ? "audio-on-icon" : "audio-off-icon");
            this.muteBtns.addClass(muteAudio ? "audio-off-icon" : "audio-on-icon");
            this.audioManager.setMute(muteAudio);
        }
        googleH5Ads.configureSound(muteAudio);

        const masterVolume = this.config.get("masterVolume")!;
        this.masterSliders.val(masterVolume * 100);
        this.audioManager.setMasterVolume(masterVolume);

        const soundVolume = this.config.get("soundVolume")!;
        this.soundSliders.val(soundVolume * 100);
        this.audioManager.setSoundVolume(soundVolume);

        const musicVolume = this.config.get("musicVolume")!;
        this.musicSliders.val(musicVolume * 100);
        this.audioManager.setMusicVolume(musicVolume);

        const controllerDeadZone = this.config.get("controllerDeadZone")!;
        this.controllerDeadZoneSliders.val(controllerDeadZone * 100);
        $(".controller-dead-zone-value").text(`${Math.round(controllerDeadZone * 100)}%`);

        const controllerAimSensitivity = this.config.get("controllerAimSensitivity")!;
        this.controllerAimSliders.val(controllerAimSensitivity * 100);
        $(".controller-aim-value").text(`${Math.round(controllerAimSensitivity * 100)}%`);

        const controllerScopedSensitivity = this.config.get(
            "controllerScopedSensitivity",
        )!;
        this.controllerScopedSliders.val(controllerScopedSensitivity * 100);
        $(".controller-scoped-value").text(
            `${Math.round(controllerScopedSensitivity * 100)}%`,
        );

        if (key === "controllerAimGuide" || key === undefined) {
            this.game?.m_touch?.setControllerAimGuide(
                this.config.get("controllerAimGuide")!,
            );
        }

        if (key == "language") {
            const language = this.config.get("language")!;
            this.localization.setLocale(language);
            this.updateLogoBasedOnLanguage(language);
        }

        if (key == "region") {
            this.config.set("regionSelected", true);
            this.startPingTest();
        }

        if (key == "highResTex" || key == "performanceMode") {
            location.reload();
        }

        if (key === "fpsCap" || key === undefined) {
            this.applyFpsCap();
        }

        if (key === "debugHUD") {
            this.game?.debugHUD?.onConfigModified();
        }

        if (key === "anonPlayerNames" || key === "showClanTags" || key === undefined) {
            if (this.game?.m_playerBarn) {
                this.game.m_playerBarn.anonPlayerNames =
                    this.config.get("anonPlayerNames")!;
                this.game.m_playerBarn.showClanTags = this.config.get("showClanTags")!;
            }
        }

        if (key === "loadout" || key === undefined) {
            const currentLoadout = this.config.get("loadout");
            if (currentLoadout?.crosshair) {
                crosshair.setGameCrosshair(currentLoadout.crosshair);
            }
        }
    }

    refreshUi() {
        this.startMenuWrapper.css("display", this.active ? "flex" : "none");
        this.gameAreaWrapper.css({
            display: this.active ? "none" : "block",
            opacity: this.active ? 0 : 1,
        });
        if (this.active) {
            $("body").removeClass("user-select-none");
            document.removeEventListener("contextmenu", this.contextListener);
        } else {
            $("body").addClass("user-select-none");
            $("#start-main").stop(true);
            document.addEventListener("contextmenu", this.contextListener);
        }

        // Hide the left section if on mobile, oriented portrait, and viewing create team
        $("#ad-block-left").css(
            "display",
            !device.isLandscape && this.teamMenu.active ? "none" : "block",
        );

        $(".ad-rail").css("display", this.active ? "block" : "none");

        // Warning
        const hasError = this.active && this.errorMessage != "";
        this.serverWarning.css({
            display: "block",
            opacity: hasError ? 1 : 0,
        });
        this.serverWarning.html(this.errorMessage);

        const updateButton = (ele: JQuery<HTMLElement>, gameModeIdx: number) => {
            ele.html(
                this.quickPlayPendingModeIdx === gameModeIdx
                    ? '<div class="ui-spinner"></div>'
                    : this.localization.translate(ele.data("l10n")),
            );
        };

        updateButton(this.playMode0Btn, this.getSelectedGameModeIdx());

        const canShowArenaButton = this.active && !!this.siteInfo.info.modes?.length;
        $("#open-arena-button").css("display", canShowArenaButton ? "block" : "none");

        this.syncPrestigeArenaRoomUi();
    }

    syncPrestigeArenaCreatePaneVisibility() {
        const showCreatePane =
            this.prestigeArenaCurrentTab !== "history" &&
            this.account.loggedIn &&
            (!this.teamMenu.active || !this.teamMenu.arena || !this.teamMenu.joined);
        this.prestigeArenaCreatePane.toggleClass("hide", !showCreatePane);
        this.prestigeArenaWrapper.toggleClass("arena-has-create-panel", showCreatePane);
        this.prestigeArenaWrapper.toggleClass(
            "arena-joined-editor",
            showCreatePane &&
                this.teamMenu.active &&
                this.teamMenu.arena &&
                this.teamMenu.joined,
        );
    }

    setPrestigeArenaTab(
        tab: "battle" | "create" | "history",
        preserveSelections = false,
    ) {
        this.prestigeArenaCurrentTab = tab === "history" ? "history" : "battle";
        this.prestigeArenaSummaryTab.addClass("hide");
        this.prestigeArenaSpectateTab.addClass("hide");
        this.prestigeArenaHistoryTab.removeClass("hide");
        this.prestigeArenaHistoryTab.toggleClass("selected", tab === "history");
        this.prestigeArenaHistoryPane.toggleClass("hide", tab !== "history");
        if (tab === "history") {
            this.prestigeArenaWrapper
                .addClass("arena-combined-shell arena-history-tab")
                .removeClass("arena-battle-tab arena-create-tab");
            this.prestigeArenaBattleTab.removeClass("selected");
            this.prestigeArenaCreateTab.addClass("hide").removeClass("selected");
            this.prestigeArenaBattlePane.addClass("hide");
            this.prestigeArenaCreatePane.addClass("hide");
            return;
        }
        this.prestigeArenaWrapper.addClass("arena-combined-shell arena-battle-tab");
        this.prestigeArenaWrapper.removeClass("arena-create-tab arena-history-tab");
        this.prestigeArenaBattleTab.addClass("selected");
        this.prestigeArenaCreateTab.addClass("hide");
        this.prestigeArenaCreateTab.removeClass("selected");
        this.prestigeArenaBattlePane.removeClass("hide");
        this.syncPrestigeArenaCreatePaneVisibility();
        if (!preserveSelections) {
            this.prestigeArenaModeSelection.css("display", "none");
            this.prestigeArenaTypeSelection.css("display", "none");
            this.prestigeArenaTeamCountSelection.css("display", "none");
            this.prestigeArenaMiniGameSelection.css("display", "none");
            this.prestigeArenaImpostorCountSelection.css("display", "none");
            this.hidePrestigeArenaBattleSelections();
        }
    }

    private async loadArenaReplayHistory() {
        this.prestigeArenaHistoryList.empty();
        if (!this.account.loggedIn) {
            this.prestigeArenaHistoryStatus
                .text("Log in to see private arena replays.")
                .removeClass("hide");
            return;
        }

        this.prestigeArenaHistoryStatus
            .text("Loading replay history...")
            .removeClass("hide");
        try {
            const response = await fetch(api.resolveUrl("/api/user/arena_replays"), {
                credentials: "include",
            });
            if (!response.ok)
                throw new Error(`Replay history returned ${response.status}`);
            const history = (await response.json()) as ArenaReplayHistoryResponse;
            if (!history.storageEnabled) {
                this.prestigeArenaHistoryStatus.text(
                    "Replay storage is not configured on this server yet.",
                );
                return;
            }
            if (!history.replays.length) {
                this.prestigeArenaHistoryStatus.text(
                    "No private arena replays yet. Finished games will appear here.",
                );
                return;
            }

            this.prestigeArenaHistoryStatus.addClass("hide");
            for (const replay of history.replays) {
                this.prestigeArenaHistoryList.append(
                    this.createArenaReplayHistoryCard(replay),
                );
            }
        } catch (error) {
            console.error(error);
            this.prestigeArenaHistoryStatus.text(
                "Could not load replay history. Try again in a moment.",
            );
        }
    }

    private createArenaReplayHistoryCard(replay: ArenaReplayHistoryEntry) {
        const card = $("<div>").addClass("arena-history-card");
        const primary = $("<div>").addClass("arena-history-primary");
        const modeName = this.modeDisplayNameByMap[replay.mapName] || replay.mapName;
        primary.append(
            $("<div>").addClass("arena-history-map").text(modeName),
            $("<div>")
                .addClass("arena-history-game-id")
                .attr("title", replay.gameId)
                .text(`Game ${replay.gameId.slice(0, 8)}`),
        );
        card.append(
            primary,
            this.createArenaReplayHistoryField("Lobby", replay.lobbyCode || "Unknown"),
            this.createArenaReplayHistoryField(
                "Date",
                new Date(replay.createdAt).toLocaleString(),
            ),
            this.createArenaReplayHistoryField(
                replay.spectator ? "Spectated" : "Played",
                `${replay.miniGame} | ${replay.region} | ${this.formatReplayDuration(replay.durationMs)} | ${replay.playerCount} players | ${Math.max(1, Math.round(replay.compressedSizeBytes / 1024))} KB`,
            ),
        );

        const actions = $("<div>").addClass("arena-history-actions");
        $("<button>")
            .addClass("btn-darken arena-history-watch")
            .attr("type", "button")
            .text("Watch")
            .on("click", () => {
                const url = new URL(window.location.href);
                url.search = "";
                url.searchParams.set("replay", replay.gameId);
                url.hash = "";
                window.open(url, "_blank", "noopener");
            })
            .appendTo(actions);
        $("<button>")
            .addClass("btn-darken arena-history-export")
            .attr("type", "button")
            .text("Export")
            .on("click", () => void this.exportArenaReplay(replay.gameId))
            .appendTo(actions);
        card.append(actions);
        return card;
    }

    private createArenaReplayHistoryField(label: string, value: string) {
        return $("<div>").append(
            $("<div>").addClass("arena-history-label").text(label),
            $("<div>").addClass("arena-history-value").text(value),
        );
    }

    private formatReplayDuration(durationMs: number) {
        const seconds = Math.max(0, Math.round(durationMs / 1000));
        return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    }

    private async exportArenaReplay(gameId: string) {
        try {
            const response = await fetch(
                api.resolveUrl(`/api/user/arena_replays/${gameId}/file`),
                { credentials: "include" },
            );
            if (!response.ok)
                throw new Error(`Replay export returned ${response.status}`);
            const url = URL.createObjectURL(await response.blob());
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = `${gameId}.surv`;
            anchor.click();
            setTimeout(() => URL.revokeObjectURL(url), 0);
        } catch (error) {
            console.error(error);
            this.showReplayError("This replay could not be downloaded.");
        }
    }

    private async importArenaReplay(file: File) {
        try {
            const buffer = new Uint8Array(
                await file.arrayBuffer(),
            ) as Uint8Array<ArrayBuffer>;
            this.startReplay(buffer, { kind: "local" });
        } catch (error) {
            console.error(error);
            this.showReplayError("That replay file is invalid or out of date.");
        }
    }

    private async startServerReplay(gameId: string) {
        try {
            const response = await fetch(
                api.resolveUrl(`/api/user/arena_replays/${gameId}/file`),
                { credentials: "include" },
            );
            if (!response.ok) throw new Error(`Replay returned ${response.status}`);
            const buffer = new Uint8Array(
                await response.arrayBuffer(),
            ) as Uint8Array<ArrayBuffer>;
            const params = new URLSearchParams(window.location.search);
            this.startReplay(buffer, {
                kind: "server",
                gameId,
                playerId: params.has("player") ? Number(params.get("player")) : undefined,
                startSecond: params.has("t") ? Number(params.get("t")) : undefined,
            });
        } catch (error) {
            console.error(error);
            this.showReplayError(
                error instanceof Error && error.message.startsWith("Replay ")
                    ? error.message
                    : "Replay not found, expired, or unavailable for this account.",
            );
        }
    }

    private startReplay(buffer: Uint8Array<ArrayBuffer>, source: ReplaySource) {
        if (!this.game) throw new Error("Game client is not ready");
        if (this.teamMenu.active) this.teamMenu.leave();
        this.hidePrestigeArenaModal();
        const replay = new Replay(buffer, this.game, source);
        try {
            replay.start();
            this.replay = replay;
            this.setAppActive(false);
            this.setPlayLockout(true);
        } catch (error) {
            replay.free();
            this.game.free();
            this.replay = undefined;
            this.setAppActive(true);
            this.setPlayLockout(false);
            throw error;
        }
    }

    private showReplayError(message: string) {
        this.errorModal.selector.find(".modal-body-text").text(message);
        this.errorModal.show(true);
    }

    canEditPrestigeArenaLiveOptions() {
        return (
            this.teamMenu.active &&
            this.teamMenu.arena &&
            this.teamMenu.joined &&
            this.teamMenu.isLeader &&
            !this.teamMenu.roomData.findingGame &&
            !this.teamMenu.players.some((player) => player.inGame)
        );
    }

    hidePrestigeArenaBattleSelections() {
        this.prestigeArenaBattleModeSelection.removeClass("is-open").css("display", "");
        this.prestigeArenaBattleTypeSelection.removeClass("is-open").css("display", "");
        this.prestigeArenaBattleTeamCountSelection
            .removeClass("is-open")
            .css("display", "");
        this.prestigeArenaBattleMiniGameSelection
            .removeClass("is-open")
            .css("display", "");
        this.prestigeArenaBattleImpostorCountSelection
            .removeClass("is-open")
            .css("display", "");
    }

    togglePrestigeArenaBattleSelection(
        selection: JQuery<HTMLElement>,
        anchor?: JQuery<HTMLElement>,
    ) {
        const visible = selection.hasClass("is-open");
        this.prestigeArenaModeSelection.css("display", "none");
        this.prestigeArenaTypeSelection.css("display", "none");
        this.prestigeArenaTeamCountSelection.css("display", "none");
        this.prestigeArenaMiniGameSelection.css("display", "none");
        this.prestigeArenaImpostorCountSelection.css("display", "none");
        this.hidePrestigeArenaBattleSelections();
        selection.css("display", "");
        if (!visible && anchor?.length) {
            const position = anchor.position();
            selection.css({
                left: `${position.left}px`,
                right: "auto",
                top: `${position.top + anchor.outerHeight()! + 6}px`,
                width: `${anchor.outerWidth()}px`,
            });
        }
        selection.toggleClass("is-open", !visible);
    }

    syncPrestigeArenaCreateOptions() {
        const canEdit =
            !this.teamMenu.active ||
            !this.teamMenu.arena ||
            !this.teamMenu.joined ||
            this.teamMenu.isLeader;
        const selectedMiniGame =
            this.teamMenu.roomData.miniGame || this.prestigeArenaSelectedMiniGame;
        const isBattleRoyale = this.isBattleRoyaleMiniGame(selectedMiniGame);
        const usesZone = privateLobbyMiniGameUsesZone(selectedMiniGame);
        $("#modal-create-window .private-option-buttons").removeClass("hide");
        this.prestigeArenaBattleOptions.removeClass("hide");
        this.prestigeArenaDisableAirstrikesBtn.toggleClass(
            "active",
            !!this.teamMenu.roomData.disableAirstrikes,
        );
        this.prestigeArenaMovingZoneBtn.toggleClass(
            "active",
            !!this.teamMenu.roomData.movingZone,
        );
        this.prestigeArenaDisablePerksBtn.toggleClass(
            "active",
            !!this.teamMenu.roomData.disablePerks,
        );
        this.prestigeArenaDisableLootingBtn.toggleClass(
            "active",
            !!this.teamMenu.roomData.disableLooting,
        );
        this.prestigeArenaBattleDisableAirstrikesBtn.toggleClass(
            "active",
            !!this.teamMenu.roomData.disableAirstrikes,
        );
        this.prestigeArenaBattleMovingZoneBtn.toggleClass(
            "active",
            !!this.teamMenu.roomData.movingZone,
        );
        this.prestigeArenaBattleDisablePerksBtn.toggleClass(
            "active",
            !!this.teamMenu.roomData.disablePerks,
        );
        this.prestigeArenaBattleDisableLootingBtn.toggleClass(
            "active",
            !!this.teamMenu.roomData.disableLooting,
        );
        const enemiesHidden = this.teamMenu.roomData.showEnemiesOnMap === false;
        this.prestigeArenaHideEnemiesBtn.toggleClass("active", enemiesHidden);
        this.prestigeArenaBattleHideEnemiesBtn.toggleClass("active", enemiesHidden);
        this.prestigeArenaDisableAirstrikesBtn.attr(
            "aria-pressed",
            String(!!this.teamMenu.roomData.disableAirstrikes),
        );
        this.prestigeArenaMovingZoneBtn.attr(
            "aria-pressed",
            String(!!this.teamMenu.roomData.movingZone),
        );
        this.prestigeArenaDisablePerksBtn.attr(
            "aria-pressed",
            String(!!this.teamMenu.roomData.disablePerks),
        );
        this.prestigeArenaDisableLootingBtn.attr(
            "aria-pressed",
            String(!!this.teamMenu.roomData.disableLooting),
        );
        this.prestigeArenaBattleDisableAirstrikesBtn.attr(
            "aria-pressed",
            String(!!this.teamMenu.roomData.disableAirstrikes),
        );
        this.prestigeArenaBattleMovingZoneBtn.attr(
            "aria-pressed",
            String(!!this.teamMenu.roomData.movingZone),
        );
        this.prestigeArenaBattleDisablePerksBtn.attr(
            "aria-pressed",
            String(!!this.teamMenu.roomData.disablePerks),
        );
        this.prestigeArenaBattleDisableLootingBtn.attr(
            "aria-pressed",
            String(!!this.teamMenu.roomData.disableLooting),
        );
        this.prestigeArenaHideEnemiesBtn.attr("aria-pressed", String(enemiesHidden));
        this.prestigeArenaBattleHideEnemiesBtn.attr(
            "aria-pressed",
            String(enemiesHidden),
        );
        this.prestigeArenaDisableAirstrikesBtn.prop(
            "disabled",
            !canEdit || isBattleRoyale,
        );
        this.prestigeArenaMovingZoneBtn.prop("disabled", !canEdit || !usesZone);
        this.prestigeArenaDisablePerksBtn.prop("disabled", !canEdit || isBattleRoyale);
        this.prestigeArenaDisableLootingBtn.prop("disabled", !canEdit || isBattleRoyale);
        this.prestigeArenaBattleDisableAirstrikesBtn.prop(
            "disabled",
            !canEdit || isBattleRoyale,
        );
        this.prestigeArenaBattleMovingZoneBtn.prop("disabled", !canEdit || !usesZone);
        this.prestigeArenaBattleDisablePerksBtn.prop(
            "disabled",
            !canEdit || isBattleRoyale,
        );
        this.prestigeArenaBattleDisableLootingBtn.prop(
            "disabled",
            !canEdit || isBattleRoyale,
        );
        this.prestigeArenaHideEnemiesBtn.prop("disabled", !canEdit);
        this.prestigeArenaBattleHideEnemiesBtn.prop("disabled", !canEdit);

        const noLoot = !!this.teamMenu.roomData.noLoot;
        this.prestigeArenaNoLootBtns
            .toggleClass("active", noLoot)
            .attr("aria-pressed", String(noLoot))
            .prop("disabled", !canEdit || isBattleRoyale);

        const knockdowns = !!this.teamMenu.roomData.knockdowns;
        this.prestigeArenaKnockdownsBtns
            .toggleClass("hide", !privateLobbyMiniGameUsesKnockdowns(selectedMiniGame))
            .toggleClass("active", knockdowns)
            .attr("aria-pressed", String(knockdowns))
            .text(knockdowns ? "Knocked: On" : "Knocked: Off")
            .prop("disabled", !canEdit);

        const zoneTeams = isZoneDeathmatchTeams(
            selectedMiniGame,
            this.teamMenu.roomData.zoneDeathmatchTeams,
        );
        this.prestigeArenaZoneTeamsBtns
            .toggleClass("hide", selectedMiniGame !== "zone_deathmatch")
            .toggleClass("active", zoneTeams)
            .attr("aria-pressed", String(zoneTeams))
            .text(zoneTeams ? "Teams: On" : "Teams: Off")
            .prop("disabled", !canEdit);
        if (
            selectedMiniGame === "zone_deathmatch" &&
            this.prestigeArenaSelectedMiniGame === "zone_deathmatch" &&
            zoneTeams !== this.prestigeArenaRenderedZoneTeams
        ) {
            this.prestigeArenaRefreshMiniGame?.();
        }

        const zoneMode = this.teamMenu.roomData.zoneMode || "classic";
        const zoneName =
            PrivateLobbyZoneModes.find((zone) => zone.id === zoneMode)?.name ?? "Classic";
        this.prestigeArenaZoneModeBtn
            .add(this.prestigeArenaBattleZoneModeBtn)
            .text(`Zone: ${zoneName}`)
            .attr("data-zone-mode", zoneMode)
            .toggleClass("active", zoneMode !== "classic")
            .attr("aria-pressed", String(zoneMode !== "classic"))
            .prop("disabled", !canEdit || !usesZone);

        const startingGuns = this.teamMenu.roomData.startingGuns;
        const gunsSet = hasStartingGuns(startingGuns);
        this.prestigeArenaStartingGunsBtn
            .add(this.prestigeArenaBattleStartingGunsBtn)
            .text(describeStartingGuns(startingGuns))
            .toggleClass("active", gunsSet)
            .attr("aria-pressed", String(gunsSet))
            .prop(
                "disabled",
                !privateLobbyMiniGameUsesStartingGuns(selectedMiniGame) ||
                    (!canEdit && !gunsSet),
            );
        this.startingGunsPicker?.refresh();

        const mapSizeAllowed = privateLobbyMiniGameUsesMapSettings(selectedMiniGame);
        const mapSettings = mapSizeAllowed
            ? this.teamMenu.roomData.mapSettings
            : undefined;
        const mapCustom = hasCustomMapSettings(mapSettings);
        this.prestigeArenaMapSettingsBtn
            .add(this.prestigeArenaBattleMapSettingsBtn)
            .text(describeMapSettings(mapSettings))
            .toggleClass("active", mapCustom)
            .attr("aria-pressed", String(mapCustom))
            .prop("disabled", !mapSizeAllowed || (!canEdit && !mapCustom));
        this.mapSettingsPicker?.refresh();
    }

    setPrestigeArenaMapSettings(settings: PrivateLobbyMapSettings) {
        if (!this.canEditPrestigeArenaOptions()) return;

        if (this.teamMenu.active && this.teamMenu.arena && this.teamMenu.isLeader) {
            this.teamMenu.setRoomProperty("mapSettings", settings);
        } else {
            this.teamMenu.roomData.mapSettings = settings;
        }
        this.syncPrestigeArenaCreateOptions();
    }

    canEditPrestigeArenaOptions() {
        return (
            !this.teamMenu.active ||
            !this.teamMenu.arena ||
            !this.teamMenu.joined ||
            this.teamMenu.isLeader
        );
    }

    setPrestigeArenaStartingGuns(guns: PrivateLobbyStartingGuns) {
        if (!this.canEditPrestigeArenaOptions()) return;

        if (this.teamMenu.active && this.teamMenu.arena && this.teamMenu.isLeader) {
            this.teamMenu.setRoomProperty("startingGuns", guns);
        } else {
            this.teamMenu.roomData.startingGuns = guns;
        }
        this.syncPrestigeArenaCreateOptions();
    }

    setPrestigeArenaZoneMode(zoneMode: PrivateLobbyZoneMode) {
        if (
            this.teamMenu.active &&
            this.teamMenu.arena &&
            this.teamMenu.joined &&
            !this.teamMenu.isLeader
        ) {
            return;
        }

        if (this.teamMenu.active && this.teamMenu.arena && this.teamMenu.isLeader) {
            this.teamMenu.setRoomProperty("zoneMode", zoneMode);
        } else {
            this.teamMenu.roomData.zoneMode = zoneMode;
        }
        this.syncPrestigeArenaCreateOptions();
    }

    setPrestigeArenaCreateOption(
        prop:
            | "disableAirstrikes"
            | "movingZone"
            | "disablePerks"
            | "disableLooting"
            | "noLoot"
            | "knockdowns"
            | "zoneDeathmatchTeams"
            | "showEnemiesOnMap",
        value: boolean,
    ) {
        if (
            this.teamMenu.active &&
            this.teamMenu.arena &&
            this.teamMenu.joined &&
            !this.teamMenu.isLeader
        ) {
            return;
        }

        if (this.teamMenu.active && this.teamMenu.arena && this.teamMenu.isLeader) {
            this.teamMenu.setRoomProperty(prop, value);
        } else {
            this.teamMenu.roomData[prop] = value;
        }
        this.syncPrestigeArenaCreateOptions();
    }

    populatePrestigeArenaModes() {
        this.prestigeArenaModeSelection.empty();
        this.prestigeArenaTypeSelection.empty();
        this.prestigeArenaTeamCountSelection.empty();
        this.prestigeArenaMiniGameSelection.empty();
        this.prestigeArenaImpostorCountSelection.empty();
        this.prestigeArenaBattleModeSelection.empty();
        this.prestigeArenaBattleTypeSelection.empty();
        this.prestigeArenaBattleTeamCountSelection.empty();
        this.prestigeArenaBattleMiniGameSelection.empty();
        this.prestigeArenaBattleImpostorCountSelection.empty();
        const modes = this.siteInfo.info.modes || [];
        const allowedPrivateDeathmatchMaps = new Set([
            "main",
            "snow",
            "cobalt",
            "perks",
            "desert",
            "valentine",
            "inferno",
            "woods",
            "contact",
            "bed_war",
            "capture_the_flag",
        ]);
        const gameModeStyles = this.siteInfo.getGameModeStyles();
        const deathmatchArenaModes = modes.filter((m) =>
            allowedPrivateDeathmatchMaps.has(m.mapName),
        );
        const battleRoyaleArenaModes = modes.filter(
            (m) => m.mapName.startsWith("br_") && [1, 2, 4].includes(m.teamMode),
        );
        if (!deathmatchArenaModes.length && !battleRoyaleArenaModes.length) {
            return;
        }

        let arenaModes = deathmatchArenaModes.length
            ? deathmatchArenaModes
            : battleRoyaleArenaModes;
        const getArenaModesForMiniGame = (miniGame: PrivateLobbyMiniGame) => {
            if (isBotDuelMiniGame(miniGame)) {
                const standard = deathmatchArenaModes.filter((m) => m.mapName === "main");
                if (standard.length) return standard;
            }
            if (this.isBattleRoyaleMiniGame(miniGame) && battleRoyaleArenaModes.length) {
                return battleRoyaleArenaModes;
            }
            return deathmatchArenaModes.length ? deathmatchArenaModes : arenaModes;
        };
        const getTeamModesForMiniGame = (miniGame: PrivateLobbyMiniGame) =>
            isBotDuelMiniGame(miniGame) ||
            isFreeForAllArena(miniGame, this.teamMenu.roomData.zoneDeathmatchTeams)
                ? [1]
                : this.isBattleRoyaleMiniGame(miniGame)
                  ? [1, 2, 4]
                  : miniGame === "capture_the_flag" ||
                      miniGame === "king_of_the_hill" ||
                      miniGame === "domination" ||
                      miniGame === "bed_war" ||
                      miniGame === "plant_the_bomb" ||
                      isZoneDeathmatchTeams(
                          miniGame,
                          this.teamMenu.roomData.zoneDeathmatchTeams,
                      )
                    ? [2, 4, 10, 15]
                    : [1, 2, 4, 10, 15];
        const mapStyleByName = new Map<
            string,
            {
                icon: string;
                buttonCss: string;
            }
        >();
        for (let i = 0; i < modes.length; i++) {
            const mapName = modes[i].mapName;
            if (mapStyleByName.has(mapName)) continue;
            const style = gameModeStyles[i];
            mapStyleByName.set(mapName, {
                icon: style?.icon || "",
                buttonCss: style?.buttonCss || "",
            });
        }
        const findModeIdx = (mapName: string, teamMode: number) =>
            modes.findIndex((m) => m.mapName === mapName && m.teamMode === teamMode);

        const applySelection = (mapName: string, teamMode: number, syncRoom = true) => {
            if (
                syncRoom &&
                this.teamMenu.active &&
                this.teamMenu.arena &&
                !this.teamMenu.isLeader
            ) {
                return;
            }
            let idx = findModeIdx(mapName, teamMode);
            if (idx < 0) {
                idx = arenaModes.findIndex((m) => m.mapName === mapName);
                if (idx >= 0) {
                    idx = modes.findIndex(
                        (m) =>
                            m.mapName === arenaModes[idx].mapName &&
                            m.teamMode === arenaModes[idx].teamMode,
                    );
                }
            }
            if (idx < 0) {
                idx = modes.findIndex(
                    (m) =>
                        m.mapName === arenaModes[0].mapName &&
                        m.teamMode === arenaModes[0].teamMode,
                );
            }
            if (idx < 0) return;

            this.prestigeArenaSelectedModeIdx = idx;
            this.prestigeArenaSelectedMap = modes[idx].mapName;
            this.prestigeArenaSelectedTeamMode = modes[idx].teamMode;

            const mapLabel = this.getModeDisplayName(this.prestigeArenaSelectedMap);
            const teamLabel = this.getArenaTeamModeDisplayName(
                this.prestigeArenaSelectedTeamMode,
                this.prestigeArenaSelectedMiniGame,
            );
            const teamIcon = this.getTeamModeIcon(this.prestigeArenaSelectedTeamMode);
            this.prestigeArenaModeLabel.text(mapLabel);
            this.prestigeArenaBattleModeLabel.text(mapLabel);
            this.prestigeArenaTypeLabel.text(teamLabel);
            this.prestigeArenaBattleTypeLabel.text(teamLabel);
            this.prestigeArenaTypeLabel.css("background-image", `url(${teamIcon})`);
            this.prestigeArenaBattleTypeLabel.css("background-image", `url(${teamIcon})`);

            const selectedStyle = mapStyleByName.get(this.prestigeArenaSelectedMap);
            this.prestigeArenaModeSelection
                .add(this.prestigeArenaBattleModeSelection)
                .find(".selection-button-mode")
                .each((_idx, el) => {
                    const selected =
                        $(el).attr("data-map-name") === this.prestigeArenaSelectedMap;
                    $(el).toggleClass("selected", selected);
                    $(el).attr("aria-pressed", String(selected));
                });
            this.prestigeArenaTypeSelection
                .add(this.prestigeArenaBattleTypeSelection)
                .find(".selection-button-type")
                .each((_idx, el) => {
                    const selected =
                        Number($(el).attr("data-team-mode")) ===
                        this.prestigeArenaSelectedTeamMode;
                    $(el).toggleClass("selected", selected);
                    $(el).attr("aria-pressed", String(selected));
                });
            this.prestigeArenaModeDropdown.removeClass((_idx, className) => {
                return this.siteInfo.getModeButtonClasses(className);
            });
            if (selectedStyle?.buttonCss) {
                this.prestigeArenaModeDropdown.addClass(selectedStyle.buttonCss);
            }
            this.prestigeArenaModeDropdown.css("background-image", "none");
            this.prestigeArenaModeLabel.css(
                "background-image",
                selectedStyle?.icon ? `url(${selectedStyle.icon})` : "none",
            );
            this.prestigeArenaBattleModeLabel.css(
                "background-image",
                selectedStyle?.icon ? `url(${selectedStyle.icon})` : "none",
            );
            this.prestigeArenaBattleModeRow.removeClass((_idx, className) => {
                return this.siteInfo.getModeButtonClasses(className);
            });
            if (selectedStyle?.buttonCss) {
                this.prestigeArenaBattleModeRow.addClass(selectedStyle.buttonCss);
            }

            if (syncRoom) {
                if (this.teamMenu.active && this.teamMenu.arena) {
                    this.teamMenu.setRoomProperty("gameModeIdx", idx);
                } else {
                    this.teamMenu.roomData.gameModeIdx = idx;
                }
            }
        };

        const applyMiniGameSelection = (
            miniGame: PrivateLobbyMiniGame,
            syncRoom = true,
        ) => {
            if (
                syncRoom &&
                this.teamMenu.active &&
                this.teamMenu.arena &&
                !this.teamMenu.isLeader
            ) {
                return;
            }
            const miniGameDef = getPrivateLobbyMiniGameDef(miniGame);
            const enteringBotDuel =
                isBotDuelMiniGame(miniGame) &&
                !isBotDuelMiniGame(this.prestigeArenaSelectedMiniGame);
            // Only reset the size on entry to Bot Duel, not when changing difficulty.
            if (syncRoom && enteringBotDuel) {
                this.teamMenu.roomData.mapSettings = { size: "tiny" };
            }
            this.prestigeArenaSelectedMiniGame = miniGame;
            this.prestigeArenaRenderedZoneTeams = isZoneDeathmatchTeams(
                miniGame,
                this.teamMenu.roomData.zoneDeathmatchTeams,
            );
            renderModeAndTypeOptions(miniGame);
            const allowedTeamModes = getTeamModesForMiniGame(miniGame);
            const nextMode =
                arenaModes.find(
                    (m) =>
                        m.mapName === this.prestigeArenaSelectedMap &&
                        m.teamMode === this.prestigeArenaSelectedTeamMode &&
                        allowedTeamModes.includes(m.teamMode),
                ) ||
                arenaModes.find(
                    (m) =>
                        m.mapName === this.prestigeArenaSelectedMap &&
                        allowedTeamModes.includes(m.teamMode),
                ) ||
                arenaModes.find((m) => allowedTeamModes.includes(m.teamMode)) ||
                arenaModes[0];
            if (nextMode) {
                applySelection(nextMode.mapName, nextMode.teamMode, syncRoom);
            }
            this.prestigeArenaMiniGameSelection
                .add(this.prestigeArenaBattleMiniGameSelection)
                .find(".selection-button-minigame")
                .each((_idx, el) => {
                    const selected =
                        $(el).attr("data-minigame") ===
                        (isBotDuelMiniGame(miniGame) ? "bot_duel_easy" : miniGame);
                    $(el).toggleClass("selected", selected);
                    $(el).attr("aria-pressed", String(selected));
                });
            this.prestigeArenaMiniGameLabel.text(miniGameDef.name);
            this.prestigeArenaMiniGameLabel.css(
                "background-image",
                `url(${miniGameDef.icon})`,
            );
            this.applyBattleMiniGameStyle(miniGame);
            if (syncRoom && this.teamMenu.active && this.teamMenu.arena) {
                this.teamMenu.setRoomProperty("miniGame", miniGame);
            } else {
                this.teamMenu.roomData.miniGame = miniGame;
            }
            this.syncPrestigeArenaCreateOptions();
            this.renderPrestigeArenaTeams();
        };

        const applyImpostorCountSelection = (count: number, syncRoom = true) => {
            if (
                syncRoom &&
                this.teamMenu.active &&
                this.teamMenu.arena &&
                !this.teamMenu.isLeader
            ) {
                return;
            }
            this.setPrestigeArenaImpostorCount(count, syncRoom);
        };

        const applyTeamCountSelection = (teamCount: number, syncRoom = true) => {
            if (
                syncRoom &&
                this.teamMenu.active &&
                this.teamMenu.arena &&
                !this.teamMenu.isLeader
            ) {
                return;
            }
            const normalizedTeamCount = this.normalizeRoomTeamCount(teamCount);
            if (syncRoom && this.teamMenu.active && this.teamMenu.arena) {
                this.teamMenu.setRoomProperty("teamCount", normalizedTeamCount);
            } else {
                this.teamMenu.roomData.teamCount = normalizedTeamCount;
            }
            this.prestigeArenaTeamCountLabel.text(
                this.getArenaTeamCountDisplayName(normalizedTeamCount),
            );
            this.prestigeArenaBattleTeamCountLabel.text(
                this.getArenaTeamCountDisplayName(normalizedTeamCount),
            );
            this.prestigeArenaTeamCountLabel.css(
                "background-image",
                `url(${this.getArenaTeamCountIcon()})`,
            );
            this.prestigeArenaBattleTeamCountLabel.css(
                "background-image",
                `url(${this.getArenaTeamCountIcon()})`,
            );
            this.prestigeArenaTeamCountSelection
                .add(this.prestigeArenaBattleTeamCountSelection)
                .find(".selection-button-team-count")
                .each((_idx, el) => {
                    const selected =
                        Number($(el).attr("data-team-count")) === normalizedTeamCount;
                    $(el).toggleClass("selected", selected);
                    $(el).attr("aria-pressed", String(selected));
                });
            applySelection(
                this.prestigeArenaSelectedMap,
                this.prestigeArenaSelectedTeamMode,
                syncRoom,
            );
            this.renderPrestigeArenaTeams();
        };

        const renderModeAndTypeOptions = (miniGame: PrivateLobbyMiniGame) => {
            arenaModes = getArenaModesForMiniGame(miniGame);
            const maps = Array.from(new Set(arenaModes.map((m) => m.mapName)));
            const teamModes = getTeamModesForMiniGame(miniGame);
            this.prestigeArenaModeSelection.empty();
            this.prestigeArenaTypeSelection.empty();
            this.prestigeArenaTeamCountSelection.empty();
            this.prestigeArenaBattleModeSelection.empty();
            this.prestigeArenaBattleTypeSelection.empty();
            this.prestigeArenaBattleTeamCountSelection.empty();

            for (let i = 0; i < maps.length; i++) {
                const mapName = maps[i];
                const mapLabel = this.getModeDisplayName(mapName);
                const style = mapStyleByName.get(mapName);
                const createButton = () => {
                    const btn = $("<div>", {
                        class: "selection-button-mode arena-mode-option",
                        "data-map-name": mapName,
                        role: "button",
                        "aria-pressed": "false",
                        text: mapLabel,
                    });
                    if (style?.buttonCss) {
                        btn.addClass(style.buttonCss);
                    }
                    if (style?.icon) {
                        btn.css("background-image", `url(${style.icon})`);
                    }
                    btn.on("click", () => {
                        applySelection(mapName, this.prestigeArenaSelectedTeamMode);
                        this.prestigeArenaModeSelection.css("display", "none");
                        this.prestigeArenaTeamCountSelection.css("display", "none");
                        this.prestigeArenaImpostorCountSelection.css("display", "none");
                        this.hidePrestigeArenaBattleSelections();
                    });
                    return btn;
                };
                this.prestigeArenaModeSelection.append(createButton());
                this.prestigeArenaBattleModeSelection.append(createButton());
            }

            for (let i = 0; i < teamModes.length; i++) {
                const teamMode = teamModes[i];
                const teamLabel = this.getArenaTeamModeDisplayName(teamMode, miniGame);
                const teamIcon = this.getTeamModeIcon(teamMode);
                const createButton = () => {
                    const btn = $("<div>", {
                        class: "selection-button-type",
                        "data-team-mode": String(teamMode),
                        role: "button",
                        "aria-pressed": "false",
                        text: teamLabel,
                    });
                    btn.css("background-image", `url(${teamIcon})`);
                    btn.on("click", () => {
                        applySelection(this.prestigeArenaSelectedMap, teamMode);
                        this.prestigeArenaTypeSelection.css("display", "none");
                        this.prestigeArenaTeamCountSelection.css("display", "none");
                        this.prestigeArenaImpostorCountSelection.css("display", "none");
                        this.hidePrestigeArenaBattleSelections();
                    });
                    return btn;
                };
                this.prestigeArenaTypeSelection.append(createButton());
                this.prestigeArenaBattleTypeSelection.append(createButton());
            }

            if (
                privateLobbyUsesTeamCount(
                    miniGame,
                    this.teamMenu.roomData.zoneDeathmatchTeams,
                )
            ) {
                for (const teamCount of getArenaTeamCountOptions(
                    miniGame,
                    this.teamMenu.roomData.zoneDeathmatchTeams,
                )) {
                    const createButton = () => {
                        const btn = $("<div>", {
                            class: `selection-button-team-count${
                                this.normalizeRoomTeamCount(
                                    this.teamMenu.roomData.teamCount ||
                                        DefaultArenaTeamCount,
                                ) === teamCount
                                    ? " selected"
                                    : ""
                            }`,
                            "data-team-count": String(teamCount),
                            role: "button",
                            "aria-pressed": String(
                                this.normalizeRoomTeamCount(
                                    this.teamMenu.roomData.teamCount ||
                                        DefaultArenaTeamCount,
                                ) === teamCount,
                            ),
                            text: this.getArenaTeamCountDisplayName(teamCount),
                        });
                        btn.on("click", () => {
                            applyTeamCountSelection(teamCount);
                            this.prestigeArenaTeamCountSelection.css("display", "none");
                            this.prestigeArenaImpostorCountSelection.css(
                                "display",
                                "none",
                            );
                            this.hidePrestigeArenaBattleSelections();
                        });
                        return btn;
                    };
                    this.prestigeArenaTeamCountSelection.append(createButton());
                    this.prestigeArenaBattleTeamCountSelection.append(createButton());
                }
            }
        };

        for (const miniGame of PrivateLobbyMiniGameIds) {
            if (isBotDuelMiniGame(miniGame) && miniGame !== "bot_duel_easy") continue;
            const miniGameDef = PrivateLobbyMiniGameDefs[miniGame];
            const createButton = () => {
                const btn = $("<div>", {
                    class: "selection-button-minigame",
                    "data-minigame": miniGame,
                    role: "button",
                    "aria-pressed": "false",
                    text: miniGameDef.name,
                });
                btn.css("background-image", `url(${miniGameDef.icon})`);
                btn.on("click", () => {
                    // Clicking the common mode entry again retains its selected difficulty.
                    const current = this.prestigeArenaSelectedMiniGame;
                    applyMiniGameSelection(
                        isBotDuelMiniGame(miniGame) && isBotDuelMiniGame(current)
                            ? current
                            : miniGame,
                    );
                    this.prestigeArenaMiniGameSelection.css("display", "none");
                    this.prestigeArenaTeamCountSelection.css("display", "none");
                    this.prestigeArenaImpostorCountSelection.css("display", "none");
                    this.hidePrestigeArenaBattleSelections();
                });
                return btn;
            };
            this.prestigeArenaMiniGameSelection.append(createButton());
            this.prestigeArenaBattleMiniGameSelection.append(createButton());
        }

        $("#create-bot-duel-difficulty, #battle-bot-duel-difficulty")
            .off("change.botDuel")
            .on("change.botDuel", (event) => {
                if (this.teamMenu.joined && !this.canEditPrestigeArenaLiveOptions())
                    return;
                if (!isBotDuelMiniGame(this.prestigeArenaSelectedMiniGame)) return;
                const difficulty = String(
                    $(event.currentTarget).val(),
                ) as PrivateLobbyMiniGame;
                if (isBotDuelMiniGame(difficulty)) applyMiniGameSelection(difficulty);
            });

        for (const count of AmongUsImpostorCounts) {
            const createButton = () => {
                const btn = $("<div>", {
                    class: "selection-button-impostors",
                    "data-impostors": String(count),
                    role: "button",
                    "aria-pressed": "false",
                    text: this.getAmongUsImpostorCountLabel(count),
                });
                btn.on("click", () => {
                    applyImpostorCountSelection(count);
                    this.prestigeArenaTeamCountSelection.css("display", "none");
                    this.prestigeArenaImpostorCountSelection.css("display", "none");
                    this.hidePrestigeArenaBattleSelections();
                });
                return btn;
            };
            this.prestigeArenaImpostorCountSelection.append(createButton());
            this.prestigeArenaBattleImpostorCountSelection.append(createButton());
        }

        const configuredMode =
            this.teamMenu.active && this.teamMenu.arena && this.teamMenu.joined
                ? this.teamMenu.roomData.gameModeIdx
                : this.config.get("gameModeIdx");
        const initialMiniGame =
            this.teamMenu.roomData.miniGame || DefaultPrivateLobbyMiniGame;
        arenaModes = getArenaModesForMiniGame(initialMiniGame);
        const configuredArenaMode =
            configuredMode !== undefined &&
            modes[configuredMode] &&
            arenaModes.some(
                (m) =>
                    m.mapName === modes[configuredMode].mapName &&
                    m.teamMode === modes[configuredMode].teamMode,
            )
                ? modes[configuredMode]
                : arenaModes[0];
        if (configuredArenaMode) {
            this.prestigeArenaSelectedMap = configuredArenaMode.mapName;
            this.prestigeArenaSelectedTeamMode = configuredArenaMode.teamMode;
        }
        this.prestigeArenaRefreshMiniGame = () => {
            const canSync =
                !this.teamMenu.active ||
                !this.teamMenu.arena ||
                !this.teamMenu.joined ||
                this.teamMenu.isLeader;
            applyMiniGameSelection(this.prestigeArenaSelectedMiniGame, canSync);
            applyTeamCountSelection(
                this.teamMenu.roomData.teamCount || DefaultArenaTeamCount,
                false,
            );
        };
        applyMiniGameSelection(initialMiniGame, false);
        applyImpostorCountSelection(
            this.teamMenu.roomData.amongUsImpostorCount ||
                this.prestigeArenaSelectedImpostorCount,
            false,
        );
        applyTeamCountSelection(
            this.teamMenu.roomData.teamCount || DefaultArenaTeamCount,
            false,
        );
        this.syncPrestigeArenaCreateOptions();
    }

    updatePrestigeJoinButtonState() {
        const codeInput = (this.prestigeArenaCodeInput.val() || "").trim();
        const parsed = this.parseInviteTarget(codeInput, true);
        this.prestigeArenaJoinBtn.toggleClass("active", parsed.roomUrl.length === 6);
    }

    applyBattleModeStyleByIdx(modeIdx: number) {
        const mode = this.siteInfo.info.modes?.[modeIdx];
        if (!mode) return;
        this.prestigeArenaBattleModeLabel.text(this.getModeDisplayName(mode.mapName));
        const miniGame =
            this.teamMenu.roomData.miniGame || this.prestigeArenaSelectedMiniGame;
        this.prestigeArenaBattleTypeLabel.text(
            this.getArenaTeamModeDisplayName(mode.teamMode, miniGame),
        );
        this.prestigeArenaBattleTeamCountLabel.text(
            this.getArenaTeamCountDisplayName(
                this.normalizeRoomTeamCount(
                    this.teamMenu.roomData.teamCount || DefaultArenaTeamCount,
                ),
            ),
        );
        this.prestigeArenaBattleTypeLabel.css(
            "background-image",
            `url(${this.getTeamModeIcon(mode.teamMode)})`,
        );

        const modeStyle = this.siteInfo.getGameModeStyles()[modeIdx];
        this.prestigeArenaBattleModeLabel.css(
            "background-image",
            modeStyle?.icon ? `url(${modeStyle.icon})` : "none",
        );
        this.prestigeArenaBattleModeRow.removeClass((_idx, className) => {
            return this.siteInfo.getModeButtonClasses(className);
        });
        if (modeStyle?.buttonCss) {
            this.prestigeArenaBattleModeRow.addClass(modeStyle.buttonCss);
        }
    }

    applyBattleMiniGameStyle(miniGame?: PrivateLobbyMiniGame) {
        const miniGameDef = getPrivateLobbyMiniGameDef(miniGame);
        this.prestigeArenaBattleMiniGameLabel.text(miniGameDef.name);
        this.prestigeArenaBattleMiniGameLabel.css(
            "background-image",
            `url(${miniGameDef.icon})`,
        );
        this.syncPrestigeArenaAmongUsOptions();
    }

    getAmongUsImpostorCountLabel(count: number) {
        return `${count} Impostor${count === 1 ? "" : "s"}`;
    }

    getPrestigeArenaStartErrorText() {
        const error = this.teamMenu.roomData.lastError;
        if (!error) return "";

        const miniGame = this.teamMenu.roomData.miniGame;
        if (
            isFreeForAllArena(miniGame, this.teamMenu.roomData.zoneDeathmatchTeams) &&
            (error === "waiting_for_players" || error === "arena_need_teams")
        ) {
            return `${getPrivateLobbyMiniGameDef(miniGame).name} needs at least 2 players to start.`;
        }
        if (
            miniGame === "among_us" &&
            (error === "waiting_for_players" || error === "arena_need_teams")
        ) {
            const impostorCount = normalizeAmongUsImpostorCount(
                this.teamMenu.roomData.amongUsImpostorCount,
            );
            const requiredPlayers = impostorCount * 2 + 1;
            const activePlayers = this.teamMenu.players.filter(
                (player) => player.team === "A" && !player.spectator,
            ).length;

            if (activePlayers < requiredPlayers) {
                const teamName = getPrivateLobbyMiniGameDef(miniGame).teamNames.A;
                return `Need ${requiredPlayers} players on ${teamName} for ${this.getAmongUsImpostorCountLabel(impostorCount)} (${activePlayers}/${requiredPlayers}).`;
            }

            return "";
        }

        if (this.teamMenu.isBattleRoyaleRoom() && error === "br_need_players") {
            const requiredPlayers = 2;
            const activePlayers = this.teamMenu.players.filter(
                (player) => !player.spectator,
            );

            if (activePlayers.length < requiredPlayers) {
                return `Need ${requiredPlayers} players to start (${activePlayers.length}/${requiredPlayers}).`;
            }

            const teamCodes = new Set<string>();
            let unassignedPlayers = 0;
            for (const player of activePlayers) {
                if (player.brTeamCode) {
                    teamCodes.add(player.brTeamCode);
                } else {
                    unassignedPlayers++;
                }
            }
            if (teamCodes.size + unassignedPlayers < 2) {
                return "Need more than one team to start.";
            }

            return "";
        }

        const errorTextByType: Record<string, string> = {
            mmr_shuffle_unavailable:
                "MMR Shuffle unavailable. Try again during Ranked Season.",
            arena_need_teams: this.localization.translate("index-arena-need-teams"),
            game_in_progress: this.localization.translate("index-game-in-progress"),
            waiting_for_players: this.localization.translate("game-waiting-for-players"),
            br_need_players: this.localization.translate("game-waiting-for-players"),
            find_game_error: this.localization.translate("index-failed-finding-game"),
            find_game_full: this.localization.translate("index-failed-finding-game"),
            find_game_invalid_protocol: this.localization.translate(
                "index-invalid-protocol",
            ),
            find_game_invalid_captcha: this.localization.translate(
                "index-invalid-captcha",
            ),
        };

        return (
            errorTextByType[error] ||
            this.localization.translate("index-failed-finding-game")
        );
    }

    setPrestigeArenaImpostorCount(count: number, syncRoom = true) {
        const impostorCount = normalizeAmongUsImpostorCount(count);
        this.prestigeArenaSelectedImpostorCount = impostorCount;
        this.prestigeArenaImpostorCountLabel.text(
            this.getAmongUsImpostorCountLabel(impostorCount),
        );
        this.prestigeArenaBattleImpostorCountLabel.text(
            this.getAmongUsImpostorCountLabel(impostorCount),
        );
        this.prestigeArenaImpostorCountSelection
            .add(this.prestigeArenaBattleImpostorCountSelection)
            .find(".selection-button-impostors")
            .each((_idx, el) => {
                const selected = Number($(el).attr("data-impostors")) === impostorCount;
                $(el).toggleClass("selected", selected);
                $(el).attr("aria-pressed", String(selected));
            });

        if (syncRoom && this.teamMenu.active && this.teamMenu.arena) {
            this.teamMenu.setRoomProperty("amongUsImpostorCount", impostorCount);
        } else {
            this.teamMenu.roomData.amongUsImpostorCount = impostorCount;
        }
        this.syncPrestigeArenaAmongUsOptions();
    }

    syncPrestigeArenaAmongUsOptions() {
        const miniGame = this.prestigeArenaSelectedMiniGame;
        const botDuel = isBotDuelMiniGame(miniGame);
        this.prestigeArenaBattlePane.toggleClass("arena-bot-duel", botDuel);
        $(".bot-duel-difficulty").toggleClass("hide", !botDuel);
        $("#create-bot-duel-difficulty, #battle-bot-duel-difficulty")
            .val(botDuel ? miniGame : "bot_duel_easy")
            .prop(
                "disabled",
                this.teamMenu.joined && !this.canEditPrestigeArenaLiveOptions(),
            );
        const isAmongUs = miniGame === "among_us";
        const isBattleRoyale = this.isBattleRoyaleMiniGame(miniGame);
        const canSelectTeamCount = privateLobbyUsesTeamCount(
            miniGame,
            this.teamMenu.roomData.zoneDeathmatchTeams,
        );
        const canSelectFirstTo = privateLobbyMiniGameUsesRounds(miniGame);
        $(".create-first-to-group, .battle-first-to").toggleClass(
            "hide",
            !canSelectFirstTo,
        );
        const gameCount =
            miniGame === "zone_deathmatch" ||
            miniGame === "color_tiles" ||
            miniGame === "deadly_trails";
        $(".create-game-first-to, .battle-game-first-to").text(
            gameCount ? "Games" : "First to",
        );
        $("#create-first-to option, #battle-first-to option").each((_, option) => {
            const value = $(option).val();
            $(option).text(
                gameCount
                    ? `${value} ${value === "1" ? "game" : "games"}`
                    : `FT ${value}`,
            );
        });
        $("#create-first-to, #battle-first-to")
            .val(String(this.teamMenu.roomData.deathmatchFirstTo || 1))
            .prop(
                "disabled",
                this.teamMenu.joined && !this.canEditPrestigeArenaLiveOptions(),
            );
        this.prestigeArenaBattlePane.toggleClass(
            "arena-deathmatch-rounds",
            canSelectFirstTo,
        );
        const impostorCount = normalizeAmongUsImpostorCount(
            this.teamMenu.roomData.amongUsImpostorCount ||
                this.prestigeArenaSelectedImpostorCount,
        );
        this.prestigeArenaSelectedImpostorCount = impostorCount;
        this.prestigeArenaImpostorCountLabel.text(
            this.getAmongUsImpostorCountLabel(impostorCount),
        );
        this.prestigeArenaBattleImpostorCountLabel.text(
            this.getAmongUsImpostorCountLabel(impostorCount),
        );
        this.prestigeArenaImpostorCountSelection
            .add(this.prestigeArenaBattleImpostorCountSelection)
            .find(".selection-button-impostors")
            .each((_idx, el) => {
                const selected = Number($(el).attr("data-impostors")) === impostorCount;
                $(el).toggleClass("selected", selected);
                $(el).attr("aria-pressed", String(selected));
            });
        this.prestigeArenaImpostorCountGroup.toggleClass("hide", !isAmongUs);
        this.prestigeArenaBattleImpostorCountRow.toggleClass("hide", !isAmongUs);
        $(".create-team-count-group").toggleClass("hide", !canSelectTeamCount);
        this.prestigeArenaBattleTeamCountRow.toggleClass("hide", !canSelectTeamCount);
        this.prestigeArenaCreatePane.toggleClass("arena-among-us", isAmongUs);
        this.prestigeArenaBattlePane.toggleClass("arena-among-us", isAmongUs);
        this.prestigeArenaCreatePane.toggleClass("arena-battle-royale", isBattleRoyale);
        this.prestigeArenaBattlePane.toggleClass("arena-battle-royale", isBattleRoyale);
        if (!isAmongUs) {
            this.prestigeArenaImpostorCountSelection.css("display", "none");
            this.prestigeArenaBattleImpostorCountSelection
                .removeClass("is-open")
                .css("display", "");
        }
        if (!canSelectTeamCount) {
            this.prestigeArenaTeamCountSelection.css("display", "none");
            this.prestigeArenaBattleTeamCountSelection
                .removeClass("is-open")
                .css("display", "");
        }
    }

    updatePrestigeArenaJoinPreview() {
        if (this.teamMenu.active && this.teamMenu.arena && this.teamMenu.joined) {
            return;
        }
        const codeInput = (this.prestigeArenaCodeInput.val() || "").trim();
        const parsedInvite = this.parseInviteTarget(codeInput, true);
        if (parsedInvite.roomUrl.length !== 6) {
            this.prestigeArenaJoinBtn.text(
                this.localization.translate("index-join-team"),
            );
            this.applyBattleModeStyleByIdx(this.prestigeArenaSelectedModeIdx);
            this.applyBattleMiniGameStyle(this.prestigeArenaSelectedMiniGame);
            this.prestigeArenaPreviewReqId++;
            return;
        }
        const reqId = ++this.prestigeArenaPreviewReqId;
        $.ajax({
            type: "GET",
            url: api.resolveUrl(
                `/api/team_preview?roomUrl=${encodeURIComponent(parsedInvite.roomUrl)}&arena=1`,
            ),
            dataType: "json",
            success: (data: {
                exists?: boolean;
                gameModeIdx?: number;
                mapName?: string;
                teamMode?: number;
                miniGame?: PrivateLobbyMiniGame;
            }) => {
                if (reqId !== this.prestigeArenaPreviewReqId) return;
                if (!data?.exists || !Number.isFinite(data.gameModeIdx)) {
                    this.prestigeArenaJoinBtn.text(
                        this.localization.translate("index-join-team"),
                    );
                    this.applyBattleModeStyleByIdx(this.prestigeArenaSelectedModeIdx);
                    this.applyBattleMiniGameStyle(this.prestigeArenaSelectedMiniGame);
                    return;
                }
                const modeIdx = data.gameModeIdx as number;
                const mode = this.siteInfo.info.modes?.[modeIdx];
                if (!mode) return;
                this.applyBattleModeStyleByIdx(modeIdx);
                const miniGameDef = getPrivateLobbyMiniGameDef(data.miniGame);
                this.applyBattleMiniGameStyle(data.miniGame);
                const joinTarget = miniGameDef.battleRoyale
                    ? "Join"
                    : parsedInvite.preferredTeam
                      ? (miniGameDef.teamNames[parsedInvite.preferredTeam] ??
                        `Team ${parsedInvite.preferredTeam}`)
                      : "Spectate";
                this.prestigeArenaJoinBtn.text(
                    `${joinTarget} ${this.getModeDisplayName(mode.mapName)} ${this.getArenaTeamModeDisplayName(mode.teamMode, data.miniGame)} ${miniGameDef.name}`,
                );
            },
            error: () => {
                if (reqId !== this.prestigeArenaPreviewReqId) return;
                this.prestigeArenaJoinBtn.text(
                    this.localization.translate("index-join-team"),
                );
                this.applyBattleModeStyleByIdx(this.prestigeArenaSelectedModeIdx);
                this.applyBattleMiniGameStyle(this.prestigeArenaSelectedMiniGame);
            },
        });
    }

    showCopyToast(left: number, top: number) {
        const toast = $("<div/>", {
            class: "copy-toast",
            html: "Copied!",
        });
        $("#start-menu-wrapper").append(toast);
        toast.css({
            left: left - parseInt(toast.css("width")) / 2,
            top,
        });
        toast.animate(
            {
                top: "-=20",
                opacity: 1,
            },
            {
                queue: false,
                duration: 300,
                complete: function () {
                    $(this).fadeOut(250, function () {
                        $(this).remove();
                    });
                },
            },
        );
    }

    setPrestigeArenaUnjoinedUi() {
        this.prestigeArenaRosterActions.addClass("hide");
        this.prestigeArenaWrapper.addClass("arena-unjoined-shell");
        this.prestigeArenaWrapper.removeClass("arena-joined-shell");
        this.syncPrestigeArenaCreatePaneVisibility();
        this.prestigeArenaBattleInputGroup.css("display", "inline-flex");
        this.prestigeArenaPlayerCounter.css("display", "none");
        this.prestigeArenaCodeRow.css("display", "none");
        this.prestigeArenaSpectatorCodeNote.addClass("hide");
        this.prestigeArenaRoomCode.text("");
        this.prestigeArenaTeamsBoard.addClass("hide");
        this.prestigeArenaBrTeamBoard.addClass("hide").empty();
        this.prestigeArenaWrapper.removeClass("arena-large-teams");
        this.prestigeArenaBattlePane.removeClass("arena-large-teams");
        this.prestigeArenaBattlePane.removeClass("arena-joined-layout");
        this.prestigeArenaTeamsBoard.removeClass(
            "arena-large-teams arena-single-team arena-battle-royale-summary",
        );
        this.prestigeArenaSpectatorsBoard.addClass("hide");
        this.prestigeArenaBattleOptions.addClass("hide");
        this.hidePrestigeArenaBattleSelections();
        this.prestigeArenaTeamAList.empty();
        this.prestigeArenaTeamBList.empty();
        this.prestigeArenaBrTeamBoard.empty();
        this.prestigeArenaSpectatorList.empty();
        this.prestigeArenaPlayerCounter.removeClass("active");
        this.prestigeArenaGameStatus.addClass("hide").removeClass("error");
        this.prestigeArenaGameStatusStarted.addClass("hide");
        this.prestigeArenaGameStatusToStart.removeClass("hide");
        this.prestigeArenaJoinBtn.text(this.localization.translate("index-join-team"));
        this.prestigeArenaPreviewReqId++;
        this.applyBattleModeStyleByIdx(this.prestigeArenaSelectedModeIdx);
        this.applyBattleMiniGameStyle(this.prestigeArenaSelectedMiniGame);
        this.syncPrestigeArenaCreateOptions();
        this.updatePrestigeJoinButtonState();
    }

    applyPrestigeArenaCodeVisibility() {
        const hidden = !!this.config.get("teamInviteHidden");
        this.prestigeArenaRoomCode
            .add(this.prestigeArenaBrTeamBoard.find(".arena-br-team-code"))
            .css("opacity", hidden ? 0 : 1);
        this.prestigeArenaHideCodeBtn
            .css(
                "background-image",
                hidden ? "url(/img/gui/hide.svg)" : "url(/img/gui/eye.svg)",
            )
            .attr("aria-label", hidden ? "Show invite code" : "Hide invite code")
            .attr("title", hidden ? "Show invite code" : "Hide invite code");
    }

    renderPrestigeArenaTeams() {
        this.prestigeArenaTeamsBoard.removeClass("arena-bot-duel-board");
        // Preserve the owner controls and their handlers when rebuilding headings.
        this.prestigeArenaRosterActions.detach();
        this.prestigeArenaTeamAList.empty();
        this.prestigeArenaTeamBList.empty();
        this.prestigeArenaBrTeamBoard.empty();
        this.prestigeArenaSpectatorList.empty();
        if (!(this.teamMenu.active && this.teamMenu.arena && this.teamMenu.joined)) {
            this.prestigeArenaTeamsBoard.addClass("hide");
            this.prestigeArenaBrTeamBoard.addClass("hide");
            this.prestigeArenaWrapper.removeClass("arena-large-teams");
            this.prestigeArenaBattlePane.removeClass("arena-large-teams");
            this.prestigeArenaTeamsBoard.removeClass(
                "arena-large-teams arena-single-team arena-battle-royale-summary arena-capture-the-flag",
            );
            this.prestigeArenaSpectatorsBoard.addClass("hide");
            return;
        }

        const mode = this.siteInfo.info.modes?.[this.teamMenu.roomData.gameModeIdx];
        const zoneTeams = isZoneDeathmatchTeams(
            this.teamMenu.roomData.miniGame,
            this.teamMenu.roomData.zoneDeathmatchTeams,
        );
        const teamSize = isBotDuelMiniGame(this.teamMenu.roomData.miniGame)
            ? 1
            : isFreeForAllArena(
                    this.teamMenu.roomData.miniGame,
                    this.teamMenu.roomData.zoneDeathmatchTeams,
                )
              ? FreeForAllLobbyCapacity
              : zoneTeams
                ? capArenaTeamSize(
                      Math.max(1, mode?.teamMode ?? 2),
                      this.normalizeRoomTeamCount(
                          this.teamMenu.roomData.teamCount || DefaultArenaTeamCount,
                      ),
                  )
                : Math.max(1, mode?.teamMode ?? 2);
        const miniGameDef = getPrivateLobbyMiniGameDef(this.teamMenu.roomData.miniGame);
        const battleRoyaleLobby = !!miniGameDef.battleRoyale;
        const singleTeam = !!miniGameDef.singleTeam && !zoneTeams;
        type ArenaLobbyPlayer = (typeof this.teamMenu.players)[number];
        const formatArenaPlayerName = (player: ArenaLobbyPlayer) => {
            const playerName = helpers.htmlEscape(player.accountSlug || player.name);
            return player.clanName
                ? `${helpers.getClanTagHtml(player.clanName, player.clanTagColor || "")} ${playerName}`
                : playerName;
        };
        const appendArenaPlayerIdentity = (
            card: JQuery<HTMLElement>,
            player?: ArenaLobbyPlayer,
            emptyLabel = "Empty",
        ) => {
            const avatar = $("<div>", {
                class: `arena-player-avatar${player ? "" : " empty"}`,
                "aria-hidden": "true",
            });
            if (player) {
                const avatarFrame = $("<div>", {
                    class: "arena-player-avatar-frame",
                });
                avatarFrame.append(
                    createLootPreview(
                        player.outfit || "outfitBase",
                        "arena-player-avatar-preview",
                        { outfitScale: 1.2, melee: player.melee || "fists" },
                    ),
                );
                avatar.append(avatarFrame);
                if (player.playerId === this.teamMenu.localPlayerId) {
                    card.addClass("is-self");
                }
            }
            card.append(avatar);
            card.append(
                $("<div>", {
                    class: "arena-player-name",
                    html: player ? formatArenaPlayerName(player) : emptyLabel,
                }),
            );
        };
        const duelProfile = getBotDuelProfile(this.teamMenu.roomData.miniGame);
        if (duelProfile) {
            // This is a display-only opponent, not a lobby member. The real
            // server team and the one-human capacity remain unchanged.
            this.prestigeArenaWrapper.removeClass("arena-large-teams");
            this.prestigeArenaBattlePane.removeClass("arena-large-teams");
            this.prestigeArenaTeamsBoard
                .removeClass(
                    "hide arena-large-teams arena-single-team arena-battle-royale-summary arena-capture-the-flag arena-many-teams",
                )
                .addClass("arena-bot-duel-board");
            this.prestigeArenaBrTeamBoard.addClass("hide");
            this.prestigeArenaSpectatorsBoard.addClass("hide");
            const board = this.prestigeArenaTeamsBoard;
            board
                .find(".arena-team-column")
                .addClass("hide")
                .add(this.prestigeArenaSpectatorsBoard)
                .removeClass("arena-drop-enabled drag-over")
                .off(".arenaAssign");
            board.find(".arena-team-a, .arena-team-b").removeClass("hide");

            const local = this.teamMenu.players.find((p) => !p.spectator);
            const renderDuelSide = (
                team: "a" | "b",
                label: string,
                status: string,
                name: string,
                outfit?: string,
                melee = "fists",
            ) => {
                const column = board.find(`.arena-team-${team}`);
                column
                    .find(".arena-team-title")
                    .empty()
                    .append(
                        $("<span>", { class: "arena-team-name", text: label }),
                        $("<span>", { class: "arena-team-count", text: status }),
                    );
                const card = $("<div>", {
                    class: `arena-duel-card${outfit ? "" : " empty"}${team === "b" && outfit ? " is-self" : ""}`,
                });
                const avatar = $("<div>", {
                    class: `arena-duel-avatar${outfit ? "" : " empty"}`,
                    "aria-hidden": "true",
                });
                if (outfit) {
                    avatar.append(
                        createLootPreview(outfit, "arena-duel-preview", {
                            outfitScale: 4,
                            melee,
                        }),
                    );
                }
                card.append(avatar);
                card.append($("<div>", { class: "arena-duel-name", text: name }));
                if (outfit) {
                    card.append(
                        $("<div>", {
                            class: "arena-duel-outfit",
                            text: OutfitDefs[outfit]?.name || "Basic Outfit",
                        }),
                    );
                }
                column.find(".arena-team-list").empty().append(card);
            };
            renderDuelSide(
                "a",
                "Bot",
                duelProfile.difficulty,
                duelProfile.name,
                duelProfile.outfit,
            );
            renderDuelSide(
                "b",
                local?.playerId === this.teamMenu.localPlayerId ? "You" : "Player",
                local ? "1/1" : "0/1",
                local?.accountSlug || local?.name || "Empty",
                local ? local.outfit || "outfitBase" : undefined,
                local?.melee || "fists",
            );
            const watchers = this.teamMenu.players.filter((p) => p.spectator);
            board.find(".arena-duel-viewers").remove();
            if (watchers.length) {
                const names = watchers.map((p) => p.name).join(", ");
                board.find(".arena-team-b .arena-duel-card").append(
                    $("<div>", {
                        class: "arena-duel-viewers",
                        text: `Watching (${watchers.length}) ${names}`,
                        title: names,
                    }),
                );
            }
            this.applyBattleModeStyleByIdx(this.teamMenu.roomData.gameModeIdx);
            this.applyBattleMiniGameStyle(this.teamMenu.roomData.miniGame);
            return;
        }
        if (battleRoyaleLobby) {
            const players = this.teamMenu.players;
            const owner = players.find((p) => p.isLeader) || players[0];
            const maxPlayers = this.teamMenu.roomData.maxPlayers || 80;
            const localPlayer = players.find(
                (p) => p.playerId === this.teamMenu.localPlayerId,
            );
            const localTeamCode = localPlayer?.brTeamCode || "";
            const teamCodeError =
                this.teamMenu.battleRoyaleTeamError === "team_full"
                    ? "Team is full"
                    : this.teamMenu.battleRoyaleTeamError === "join_not_found"
                      ? "Team not found"
                      : "";
            const teamMembers = localTeamCode
                ? players.filter((p) => p.brTeamCode === localTeamCode && !p.spectator)
                : [];
            const gameStarted =
                this.teamMenu.roomData.findingGame || players.some((p) => p.inGame);
            const ownerActionEnabled = this.teamMenu.isLeader && !gameStarted;
            const playerActionEnabled = !this.teamMenu.isLeader && gameStarted;
            const actionEnabled = ownerActionEnabled || playerActionEnabled;
            const startErrorText = this.getPrestigeArenaStartErrorText();
            const actionLabel = this.teamMenu.isLeader
                ? startErrorText ||
                  (this.teamMenu.roomData.findingGame
                      ? this.localization.translate("index-joining-game")
                      : players.some((p) => p.inGame)
                        ? this.localization.translate("index-game-in-progress")
                        : "Start Game")
                : gameStarted
                  ? "Join Game"
                  : this.localization.translate("index-waiting-for-leader");
            const teamChangingBlocked =
                this.teamMenu.roomData.findingGame ||
                players.some((p) => p.inGame) ||
                !!localPlayer?.spectator;
            let teamCodeInvite = "";
            if (localTeamCode && this.teamMenu.roomData.roomUrl) {
                const inviteUrl = new URL(window.location.href);
                inviteUrl.search = `?arena&teamCode=${encodeURIComponent(localTeamCode)}`;
                inviteUrl.hash = `#${this.teamMenu.roomData.roomUrl.substring(1)}`;
                teamCodeInvite = inviteUrl.toString();
            }
            this.prestigeArenaWrapper.removeClass("arena-large-teams");
            this.prestigeArenaBattlePane.removeClass("arena-large-teams");
            this.prestigeArenaTeamsBoard
                .removeClass("arena-large-teams arena-single-team arena-capture-the-flag")
                .addClass("arena-battle-royale-summary");
            this.prestigeArenaTeamBList.empty();
            this.prestigeArenaSpectatorList.empty();
            this.prestigeArenaTeamsBoard.find(".arena-team-column").addClass("hide");
            this.prestigeArenaTeamsBoard.find(".arena-team-a").removeClass("hide");
            const spectators = players.filter((player) => player.spectator);
            this.prestigeArenaSpectatorsBoard.toggleClass("hide", !spectators.length);
            $("#arena-spectators-title").text(`Spectators (${spectators.length})`);
            for (const spectator of spectators) {
                const row = $("<div>", {
                    class: "arena-spectator-item arena-player-card",
                });
                appendArenaPlayerIdentity(row, spectator, "Spectator");
                this.prestigeArenaSpectatorList.append(row);
            }
            this.prestigeArenaBrTeamBoard.toggleClass("hide", teamSize <= 1);
            this.setPrestigeArenaMobilePanel("spectators");

            $("#arena-team-a-title")
                .empty()
                .append($("<span>", { class: "arena-team-name", text: "Battle Royale" }))
                .append(
                    $("<span>", {
                        class: "arena-team-count",
                        text: `${players.length}/${maxPlayers}`,
                    }),
                )
                .append(this.prestigeArenaRosterActions);
            const summaryCard = $("<div>", { class: "arena-br-lobby-card" })
                .append(
                    $("<div>", { class: "arena-br-lobby-hero" })
                        .append(
                            $("<div>", {
                                class: "arena-br-lobby-mode",
                                text: mode
                                    ? this.getModeDisplayName(mode.mapName)
                                    : "Battle Royale",
                            }),
                        )
                        .append(
                            $("<div>", {
                                class: "arena-br-lobby-sub",
                                text: `${this.getArenaTeamModeDisplayName(
                                    teamSize,
                                    this.teamMenu.roomData.miniGame,
                                )} lobby`,
                            }),
                        ),
                )
                .append(
                    $("<div>", { class: "arena-br-lobby-row arena-br-lobby-owner" })
                        .append(
                            $("<span>", {
                                class: "arena-br-lobby-label",
                                text: "Owner",
                            }),
                        )
                        .append(
                            $("<span>", {
                                class: "arena-br-lobby-value",
                                html: owner ? formatArenaPlayerName(owner) : "Waiting",
                            }),
                        ),
                )
                .append(
                    $("<div>", { class: "arena-br-lobby-row arena-br-lobby-players" })
                        .append(
                            $("<span>", {
                                class: "arena-br-lobby-label",
                                text: "Players",
                            }),
                        )
                        .append(
                            $("<span>", {
                                class: "arena-br-lobby-value",
                                text: `${players.length}/${maxPlayers}`,
                            }),
                        ),
                )
                .append(
                    $("<div>", { class: "arena-br-lobby-row arena-br-lobby-type" })
                        .append(
                            $("<span>", {
                                class: "arena-br-lobby-label",
                                text: "Type",
                            }),
                        )
                        .append(
                            $("<span>", {
                                class: "arena-br-lobby-value",
                                text: this.getArenaTeamModeDisplayName(
                                    teamSize,
                                    this.teamMenu.roomData.miniGame,
                                ),
                            }),
                        ),
                )
                .append(
                    $("<button>", {
                        class: `arena-br-join-game btn-darken${actionEnabled ? " active" : ""}`,
                        type: "button",
                        text: actionLabel,
                        disabled: !actionEnabled,
                    }).on("click", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!actionEnabled) return;
                        if (this.teamMenu.isLeader) {
                            this.teamMenu.tryStartGame();
                        } else {
                            this.teamMenu.joinCurrentArenaGame();
                        }
                    }),
                );

            this.prestigeArenaTeamAList.append(summaryCard);

            if (teamSize > 1) {
                const joinInput = $("<input>", {
                    class: `arena-br-team-input${teamCodeError ? " error" : ""}`,
                    type: "text",
                    maxlength: 11,
                    placeholder: "Team code",
                    value: teamCodeError,
                    disabled: teamChangingBlocked,
                });
                const joinTeam = () => {
                    if (teamCodeError) return;
                    const rawCode = String(joinInput.val() || "").trim();
                    const parsed = this.parseInviteTarget(rawCode, true);
                    const code =
                        parsed.teamCode ||
                        rawCode.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
                    if (code.length !== 4 || teamChangingBlocked) return;
                    this.teamMenu.joinBattleRoyaleTeam(code);
                    joinInput.val("");
                };
                joinInput.on("keydown", (e) => {
                    if (e.which === 13) {
                        joinTeam();
                        return false;
                    }
                });

                const memberList = $("<div>", { class: "arena-br-team-members" });
                for (const member of teamMembers) {
                    const memberCard = $("<div>", {
                        class: "arena-br-team-member arena-player-card",
                    });
                    appendArenaPlayerIdentity(memberCard, member);
                    if (member.playerId === this.teamMenu.localPlayerId) {
                        memberCard.append(
                            $("<span>", {
                                class: "arena-br-team-member-self",
                                text: "You",
                            }),
                        );
                    }
                    memberList.append(memberCard);
                }
                while (memberList.children().length < teamSize) {
                    const emptyMember = $("<div>", {
                        class: "arena-br-team-member arena-player-card empty",
                    });
                    appendArenaPlayerIdentity(emptyMember);
                    memberList.append(emptyMember);
                }

                const copyButton = $("<button>", {
                    class: "arena-br-team-action btn-darken",
                    type: "button",
                    text: "Copy",
                    disabled: !teamCodeInvite,
                    title: teamCodeInvite || "Create a team first",
                });
                copyButton.on("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!teamCodeInvite) return;
                    helpers.copyTextToClipboard(teamCodeInvite);
                    copyButton.text("Copied");
                    setTimeout(() => copyButton.text("Copy"), 900);
                });

                const teamCard = $("<div>", {
                    class: "arena-br-lobby-card arena-br-team-card",
                }).append(
                    $("<div>", { class: "arena-br-team-head" }).append(
                        $("<span>", {
                            class: "arena-br-team-title",
                            text: "Team Code",
                        }),
                    ),
                );

                if (localTeamCode) {
                    teamCard
                        .append(
                            $("<div>", { class: "arena-br-team-code-row" })
                                .append(
                                    $("<span>", {
                                        class: "arena-br-team-code-label",
                                        text: "Code",
                                    }),
                                )
                                .append(
                                    $("<span>", {
                                        class: "arena-br-team-code",
                                        text: localTeamCode,
                                    }),
                                )
                                .append(copyButton),
                        )
                        .append(memberList)
                        .append(
                            $("<div>", { class: "arena-br-team-footer" }).append(
                                $("<span>", {
                                    class: "arena-br-team-count",
                                    text: `${teamMembers.length}/${teamSize}`,
                                }),
                            ),
                        );
                } else {
                    teamCard.append(
                        $("<div>", { class: "arena-br-team-controls" })
                            .append(joinInput)
                            .append(
                                $("<button>", {
                                    class: "arena-br-team-action btn-darken",
                                    type: "button",
                                    text: "Join",
                                    disabled: teamChangingBlocked,
                                }).on("click", (e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    joinTeam();
                                }),
                            )
                            .append(
                                $("<button>", {
                                    class: "arena-br-team-action btn-darken",
                                    type: "button",
                                    text: "Create",
                                    disabled: teamChangingBlocked,
                                }).on("click", (e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    if (teamChangingBlocked) return;
                                    this.teamMenu.createBattleRoyaleTeam();
                                }),
                            ),
                    );
                }

                this.prestigeArenaBrTeamBoard.append(teamCard);
            }
            this.prestigeArenaTeamsBoard.removeClass("hide");
            this.applyPrestigeArenaCodeVisibility();
            return;
        }
        this.prestigeArenaTeamsBoard.removeClass("arena-battle-royale-summary");
        this.prestigeArenaBrTeamBoard.addClass("hide").empty();
        const activeTeams: ArenaTeam[] = singleTeam
            ? ["A"]
            : miniGameDef.id === "pvp" || zoneTeams
              ? ArenaTeamIds.slice(
                    0,
                    this.normalizeRoomTeamCount(
                        this.teamMenu.roomData.teamCount || DefaultArenaTeamCount,
                    ),
                )
              : ["A", "B"];
        const largeTeams = teamSize >= 10;
        const largeTeamColumns = largeTeams ? 2 : 1;
        const largeTeamRows = largeTeams
            ? Math.ceil(teamSize / largeTeamColumns)
            : Math.min(teamSize, 5);
        this.prestigeArenaWrapper.toggleClass("arena-large-teams", largeTeams);
        this.prestigeArenaBattlePane.toggleClass("arena-large-teams", largeTeams);
        this.prestigeArenaTeamsBoard.toggleClass("arena-large-teams", largeTeams);
        this.prestigeArenaTeamsBoard.toggleClass("arena-single-team", singleTeam);
        this.prestigeArenaTeamsBoard.toggleClass(
            "arena-many-teams",
            activeTeams.length > 4,
        );
        this.prestigeArenaTeamsBoard.toggleClass(
            "arena-capture-the-flag",
            miniGameDef.id === "capture_the_flag" ||
                miniGameDef.id === "king_of_the_hill" ||
                miniGameDef.id === "domination" ||
                miniGameDef.id === "bed_war" ||
                miniGameDef.id === "plant_the_bomb",
        );
        this.prestigeArenaTeamsBoard.css({
            "--arena-team-board-columns": String(Math.min(activeTeams.length, 2)),
            "--arena-single-team-columns": String(Math.min(teamSize, 5)),
            "--arena-team-columns": String(largeTeamColumns),
            "--arena-team-rows": String(largeTeamRows),
        });
        this.applyBattleModeStyleByIdx(this.teamMenu.roomData.gameModeIdx);
        this.applyBattleMiniGameStyle(this.teamMenu.roomData.miniGame);
        const playersByTeam = new Map(
            activeTeams.map((team) => [
                team,
                this.teamMenu.players.filter((p) => p.team === team && !p.spectator),
            ]),
        );
        const spectators = this.teamMenu.players.filter(
            (p) =>
                p.spectator ||
                (this.teamMenu.arena && (!p.team || !activeTeams.includes(p.team))),
        );
        const canManage = this.teamMenu.isLeader;
        const teamsLocked = !!this.teamMenu.roomData.teamsLocked;
        const localArenaPlayer = this.teamMenu.players.find(
            (p) => p.playerId === this.teamMenu.localPlayerId,
        );
        const localTarget = localArenaPlayer?.spectator
            ? "spectator"
            : localArenaPlayer?.team;
        const teamChangingBlocked =
            this.teamMenu.roomData.findingGame ||
            this.teamMenu.players.some((p) => p.inGame);
        const hostCanAssign = canManage && teamsLocked && !teamChangingBlocked;
        const buildJoinButton = (target: ArenaTeam | "spectator", label: string) => {
            const selected = localTarget === target;
            const lockedForPlayer = teamsLocked && !canManage;
            const button = $("<button>", {
                class: `arena-team-join btn-darken${selected ? " selected" : ""}`,
                type: "button",
                text: lockedForPlayer ? "Locked" : selected ? "Joined" : label,
                disabled: teamChangingBlocked || selected || lockedForPlayer,
            });
            button.on("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (teamChangingBlocked || selected || lockedForPlayer) return;
                this.teamMenu.swapPlayerTeam(this.teamMenu.localPlayerId, target);
            });
            return button;
        };

        const buildLockButton = () => {
            const lockHelp = "Lock teams: owner can drag people and put them in a team";
            const button = $("<button>", {
                id: "arena-team-lock",
                class: `arena-team-lock btn-darken${teamsLocked ? " locked" : ""}`,
                type: "button",
                title: teamsLocked ? `Unlock teams. ${lockHelp}` : lockHelp,
                "aria-label": teamsLocked ? "Unlock teams" : lockHelp,
                disabled: !canManage || teamChangingBlocked,
            });
            button.on("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!canManage || teamChangingBlocked) return;
                this.teamMenu.setRoomProperty("teamsLocked", !teamsLocked);
            });
            return button;
        };

        const renderHeading = (
            titleEl: JQuery<HTMLElement>,
            title: string,
            target: ArenaTeam | "spectator",
            count: number,
            capacity?: number,
            label = "Join",
        ) => {
            titleEl.empty();
            titleEl.append($("<span>", { class: "arena-team-name", text: title }));
            titleEl.append(
                $("<span>", {
                    class: "arena-team-count",
                    text: capacity === undefined ? String(count) : `${count}/${capacity}`,
                }),
            );
            if (target === "A") {
                titleEl.append(buildLockButton());
                titleEl.append(this.prestigeArenaRosterActions);
            }
            titleEl.append(buildJoinButton(target, label));
        };

        const getTeamColumn = (team: ArenaTeam) => {
            const lowerTeam = team.toLowerCase();
            let column = this.prestigeArenaTeamsBoard.find(`.arena-team-${lowerTeam}`);
            if (!column.length) {
                column = $("<div>", {
                    class: `arena-team-column arena-team-${lowerTeam}`,
                })
                    .append(
                        $("<div>", {
                            id: `arena-team-${lowerTeam}-title`,
                            class: "arena-team-title",
                        }),
                    )
                    .append(
                        $("<div>", {
                            id: `arena-team-${lowerTeam}-list`,
                            class: "arena-team-list",
                        }),
                    );
                this.prestigeArenaTeamsBoard.append(column);
            }
            column.removeClass("hide");
            return {
                column,
                title: column.find(".arena-team-title"),
                list: column.find(".arena-team-list"),
            };
        };

        this.prestigeArenaTeamsBoard.find(".arena-team-column").addClass("hide");
        const teamColumns = new Map<
            ArenaTeam,
            {
                column: JQuery<HTMLElement>;
                title: JQuery<HTMLElement>;
                list: JQuery<HTMLElement>;
            }
        >();
        for (const team of activeTeams) {
            const elements = getTeamColumn(team);
            elements.list.empty();
            teamColumns.set(team, elements);
            const teamPlayers = playersByTeam.get(team) || [];
            renderHeading(
                elements.title,
                miniGameDef.teamNames[team] || `Team ${team}`,
                team,
                teamPlayers.length,
                teamSize,
            );
        }
        renderHeading(
            $("#arena-spectators-title"),
            "Spectators",
            "spectator",
            spectators.length,
            undefined,
            "Spectate",
        );

        const buildSlot = (
            list: JQuery<HTMLElement>,
            player: (typeof this.teamMenu.players)[number] | undefined,
            target: ArenaTeam,
        ) => {
            const slot = $("<div>", {
                class: `arena-team-slot arena-player-card${player ? "" : " empty"}`,
                "data-team-target": target,
            });
            if (!player) {
                appendArenaPlayerIdentity(slot);
                list.append(slot);
                return;
            }
            if (hostCanAssign) {
                slot.attr("draggable", "true");
                slot.attr("data-playerid", String(player.playerId));
            }
            appendArenaPlayerIdentity(slot, player);
            if (
                privateLobbyShowsMmr(
                    this.teamMenu.roomData.arena,
                    this.teamMenu.roomData.miniGame,
                    activeTeams.length,
                    teamSize,
                ) &&
                player.lobbyMmr !== undefined
            ) {
                const label =
                    player.lobbyMmr === null ? "Unranked" : `${player.lobbyMmr} MMR`;
                slot.addClass("has-lobby-mmr");
                const badge = $("<div>", {
                    class: `arena-player-mmr${player.lobbyMmr === null ? " is-unranked" : ""}`,
                    title: label,
                    "aria-label": label,
                    text: player.lobbyMmr === null ? label : String(player.lobbyMmr),
                });
                if (player.lobbyMmr !== null) {
                    badge.append(
                        $("<span>", { class: "arena-player-mmr-unit", text: " MMR" }),
                    );
                }
                slot.append(badge);
            }
            if (player.isLeader) {
                slot.append(
                    $("<div>", {
                        class: "icon icon-leader",
                        title: "Host",
                        "aria-label": "Host",
                    }),
                );
            }

            if (player.inGame) {
                slot.append(
                    $("<div>", {
                        class: "icon icon-in-game",
                    }),
                );
            }

            if (canManage && player.playerId !== this.teamMenu.localPlayerId) {
                const transferOwner = $("<div>", {
                    class: "icon icon-transfer-owner",
                    "aria-label": "Make lobby owner",
                    role: "button",
                    tabindex: 0,
                    title: "Make lobby owner",
                });
                transferOwner.on("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    this.teamMenu.transferOwnership(player.playerId);
                });
                transferOwner.on("keydown", (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation();
                        this.teamMenu.transferOwnership(player.playerId);
                    }
                });
                const kick = $("<div>", {
                    class: "icon icon-kick",
                    "aria-label": "Kick player",
                    role: "button",
                    tabindex: 0,
                });
                kick.on("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    this.teamMenu.kickPlayer(player.playerId);
                });
                kick.on("keydown", (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation();
                        this.teamMenu.kickPlayer(player.playerId);
                    }
                });
                slot.append(transferOwner);
                slot.append(kick);
            }
            list.append(slot);
        };

        for (let i = 0; i < teamSize; i++) {
            for (const team of activeTeams) {
                const teamPlayers = playersByTeam.get(team) || [];
                const list = teamColumns.get(team)?.list;
                if (list) {
                    buildSlot(list, teamPlayers[i], team);
                }
            }
        }
        this.prestigeArenaTeamsBoard.removeClass("hide");
        this.prestigeArenaSpectatorList.empty();
        if (!spectators.length) {
            const emptySpectatorSlots = largeTeams ? 5 : 1;
            for (let i = 0; i < emptySpectatorSlots; i++) {
                this.prestigeArenaSpectatorList.append(
                    $("<div>", {
                        class: "arena-spectator-item arena-player-card empty",
                    }).each((_idx, element) => {
                        appendArenaPlayerIdentity($(element));
                    }),
                );
            }
        } else {
            for (let i = 0; i < spectators.length; i++) {
                const spec = spectators[i];
                const row = $("<div>", {
                    class: "arena-spectator-item arena-player-card",
                    "data-team-target": "spectator",
                });
                if (hostCanAssign) {
                    row.attr("draggable", "true");
                    row.attr("data-playerid", String(spec.playerId));
                }
                appendArenaPlayerIdentity(row, spec, "Spectator");
                if (spec.isLeader) {
                    row.append(
                        $("<div>", {
                            class: "icon icon-leader",
                            title: "Host",
                            "aria-label": "Host",
                        }),
                    );
                }
                if (spec.inGame) {
                    row.append(
                        $("<div>", {
                            class: "icon icon-in-game",
                        }),
                    );
                }
                if (canManage && spec.playerId !== this.teamMenu.localPlayerId) {
                    const transferOwner = $("<div>", {
                        class: "icon icon-transfer-owner",
                        "aria-label": "Make lobby owner",
                        role: "button",
                        tabindex: 0,
                        title: "Make lobby owner",
                    });
                    transferOwner.on("click", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        this.teamMenu.transferOwnership(spec.playerId);
                    });
                    transferOwner.on("keydown", (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            e.stopPropagation();
                            this.teamMenu.transferOwnership(spec.playerId);
                        }
                    });
                    const kick = $("<div>", {
                        class: "icon icon-kick",
                        "aria-label": "Kick player",
                        role: "button",
                        tabindex: 0,
                    });
                    kick.on("click", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        this.teamMenu.kickPlayer(spec.playerId);
                    });
                    kick.on("keydown", (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            e.stopPropagation();
                            this.teamMenu.kickPlayer(spec.playerId);
                        }
                    });
                    row.append(transferOwner);
                    row.append(kick);
                }
                this.prestigeArenaSpectatorList.append(row);
            }
        }
        this.prestigeArenaSpectatorsBoard.toggleClass(
            "hide",
            isBotDuelMiniGame(this.teamMenu.roomData.miniGame),
        );

        const dropTargets = this.prestigeArenaTeamsBoard
            .find(".arena-team-column:not(.hide)")
            .add("#arena-spectators-board");
        dropTargets.toggleClass("arena-drop-enabled", hostCanAssign);
        dropTargets.off(".arenaAssign");
        if (hostCanAssign) {
            $(".arena-team-slot[draggable=true], .arena-spectator-item[draggable=true]")
                .off(".arenaAssign")
                .on("dragstart.arenaAssign", (e) => {
                    const playerId = $(e.currentTarget).attr("data-playerid") || "";
                    e.originalEvent?.dataTransfer?.setData("text/plain", playerId);
                    e.originalEvent?.dataTransfer?.setData(
                        "application/x-player-id",
                        playerId,
                    );
                    e.originalEvent?.dataTransfer?.setDragImage(e.currentTarget, 12, 12);
                    $(e.currentTarget).addClass("dragging");
                });
            $(
                ".arena-team-slot[draggable=true], .arena-spectator-item[draggable=true]",
            ).on("dragend.arenaAssign", (e) => {
                $(e.currentTarget).removeClass("dragging");
                dropTargets.removeClass("drag-over");
            });
            dropTargets.on("dragover.arenaAssign", (e) => {
                e.preventDefault();
                $(e.currentTarget).addClass("drag-over");
            });
            dropTargets.on("dragleave.arenaAssign", (e) => {
                $(e.currentTarget).removeClass("drag-over");
            });
            dropTargets.on("drop.arenaAssign", (e) => {
                e.preventDefault();
                dropTargets.removeClass("drag-over");
                const playerId = Number(
                    e.originalEvent?.dataTransfer?.getData("application/x-player-id") ||
                        e.originalEvent?.dataTransfer?.getData("text/plain"),
                );
                if (!Number.isFinite(playerId)) return;

                const targetEl = $(e.currentTarget);
                const teamTarget = targetEl
                    .find(".arena-team-slot")
                    .first()
                    .attr("data-team-target") as ArenaTeam | undefined;
                const target =
                    teamTarget && activeTeams.includes(teamTarget)
                        ? teamTarget
                        : "spectator";
                this.teamMenu.swapPlayerTeam(playerId, target);
            });
        }
    }

    showPrestigeArenaModal() {
        this.prestigeArenaModalRequestedOpen = true;
        this.prestigeArenaSummaryTab.addClass("hide");
        this.prestigeArenaSpectateTab.addClass("hide");
        this.prestigeArenaBattleTab.removeClass("hide");
        this.prestigeArenaHistoryTab.removeClass("hide");
        this.prestigeArenaCreateTab.addClass("hide");
        this.syncPrestigeArenaRegions();
        this.setPrestigeArenaTab("battle");
        this.populatePrestigeArenaModes();
        this.prestigeArenaCodeInput.val("");
        this.prestigeArenaCreateBtn.text(
            this.localization.translate("prestige-create-battle"),
        );
        this.setPrestigeArenaUnjoinedUi();
        this.setPrestigeArenaModalVisible(true);
    }

    hidePrestigeArenaModal() {
        this.prestigeArenaModalRequestedOpen = false;
        this.setPrestigeArenaMobilePanel("spectators");
        this.prestigeArenaModeSelection.css("display", "none");
        this.prestigeArenaTypeSelection.css("display", "none");
        this.prestigeArenaTeamCountSelection.css("display", "none");
        this.prestigeArenaMiniGameSelection.css("display", "none");
        this.prestigeArenaImpostorCountSelection.css("display", "none");
        this.hidePrestigeArenaBattleSelections();
        this.setPrestigeArenaModalVisible(false);
    }

    setPrestigeArenaMobilePanel(panel: "spectators" | "chat") {
        const chatActive = panel === "chat";
        this.prestigeArenaModal.toggleClass("arena-mobile-chat-active", chatActive);
        this.prestigeArenaModal.toggleClass(
            "arena-mobile-spectators-active",
            !chatActive,
        );
        $("#arena-mobile-chat-tab").toggleClass("selected", chatActive);
        $("#arena-mobile-spectators-tab").toggleClass("selected", !chatActive);
    }

    setPrestigeArenaModalVisible(visible: boolean) {
        this.prestigeArenaModal.toggleClass("is-open", visible);
        this.prestigeArenaModal.css({
            display: visible ? "block" : "none",
            "pointer-events": visible ? "auto" : "none",
        });
        this.prestigeArenaWrapper.css({
            display: visible ? "block" : "none",
            "pointer-events": visible ? "auto" : "none",
        });
        if (visible) requestAnimationFrame(() => this.updatePrestigeArenaScale());
    }

    updatePrestigeArenaScale() {
        const wrapper = this.prestigeArenaWrapper.get(0);
        if (!wrapper) return;

        const isBotDuel =
            wrapper.classList.contains("arena-joined-shell") &&
            this.prestigeArenaBattlePane.hasClass("arena-bot-duel");
        if (!isBotDuel && window.innerWidth > 1080 && window.innerHeight > 860) {
            wrapper.style.removeProperty("--arena-modal-scale");
            return;
        }

        const isJoined = wrapper.classList.contains("arena-joined-shell");
        const isBattleRoyale =
            this.prestigeArenaBattlePane.hasClass("arena-battle-royale");
        const naturalWidth = isJoined ? (isBattleRoyale ? 1210 : 1680) : 1040;
        const naturalHeight = isJoined
            ? isBotDuel
                ? 920
                : isBattleRoyale
                  ? 570
                  : 840
            : 475;
        const availableWidth = Math.max(1, window.innerWidth - 8);
        const availableHeight = Math.max(1, window.innerHeight - 24);
        const scale = Math.min(
            1,
            isBotDuel && window.innerWidth > 1080 ? 1 : availableWidth / naturalWidth,
            availableHeight / naturalHeight,
        );

        wrapper.style.setProperty("--arena-modal-scale", String(scale));
    }

    syncPrestigeArenaRoomUi() {
        if (!(this.teamMenu.active && this.teamMenu.arena)) {
            this.prestigeArenaBattlePane.removeClass("arena-joined-layout");
            this.prestigeArenaWrapper.removeClass("arena-joined-shell");
            this.prestigeArenaWrapper.removeClass("arena-unjoined-shell");
            this.prestigeArenaWrapper.removeClass("arena-large-teams");
            this.prestigeArenaBattlePane.removeClass("arena-large-teams");
            this.prestigeArenaTeamsBoard.removeClass(
                "arena-large-teams arena-single-team arena-battle-royale-summary",
            );
            this.lastArenaPreloadedMapName = "";
            this.prestigeArenaModalRequestedOpen = false;
            this.setPrestigeArenaModalVisible(false);
            return;
        }

        if (!this.prestigeArenaModalRequestedOpen) {
            this.setPrestigeArenaModalVisible(false);
            return;
        }

        this.setPrestigeArenaModalVisible(true);
        this.prestigeArenaSummaryTab.addClass("hide");
        this.prestigeArenaSpectateTab.addClass("hide");

        if (!this.teamMenu.joined) {
            this.prestigeArenaBattlePane.removeClass("arena-joined-layout");
            this.prestigeArenaWrapper.removeClass("arena-joined-shell");
            this.prestigeArenaWrapper.addClass("arena-unjoined-shell");
            this.prestigeArenaWrapper.removeClass("arena-large-teams");
            this.prestigeArenaBattlePane.removeClass("arena-large-teams");
            this.prestigeArenaTeamsBoard.removeClass(
                "arena-large-teams arena-single-team arena-battle-royale-summary",
            );
            this.prestigeArenaBattleTab.removeClass("hide");
            this.prestigeArenaCreateTab.addClass("hide");
            if (this.teamMenu.create) {
                if (this.prestigeArenaCurrentTab !== "history") {
                    this.setPrestigeArenaTab("battle");
                }
                this.prestigeArenaCreateBtn.text(
                    this.localization.translate("index-creating-team"),
                );
            } else {
                if (this.prestigeArenaCurrentTab !== "history") {
                    this.setPrestigeArenaTab("battle");
                }
                this.prestigeArenaCreateBtn.text(
                    this.localization.translate("prestige-create-battle"),
                );
            }
            this.setPrestigeArenaUnjoinedUi();
            this.lastArenaPreloadedMapName = "";
            return;
        }

        const code = this.teamMenu.roomData.roomUrl?.replace("#", "") ?? "";
        if (code.length) {
            this.prestigeArenaCodeInput.val(code);
        }
        this.prestigeArenaRoomCode.text(code);
        this.applyPrestigeArenaCodeVisibility();
        this.prestigeArenaSelectedMiniGame =
            this.teamMenu.roomData.miniGame || DefaultPrivateLobbyMiniGame;
        this.prestigeArenaSelectedImpostorCount = normalizeAmongUsImpostorCount(
            this.teamMenu.roomData.amongUsImpostorCount,
        );
        this.prestigeArenaMiniGameLabel.text(
            getPrivateLobbyMiniGameDef(this.prestigeArenaSelectedMiniGame).name,
        );
        this.prestigeArenaMiniGameLabel.css(
            "background-image",
            "url(/img/gui/emote.svg)",
        );
        this.applyBattleMiniGameStyle(this.prestigeArenaSelectedMiniGame);
        this.syncPrestigeArenaAmongUsOptions();
        this.prestigeArenaCodeRow.css("display", code.length ? "flex" : "none");
        this.prestigeArenaSpectatorCodeNote.toggleClass("hide", !code.length);
        this.prestigeArenaWrapper.addClass("arena-joined-shell");
        this.prestigeArenaWrapper.removeClass("arena-unjoined-shell");
        this.prestigeArenaBattlePane.addClass("arena-joined-layout");
        this.syncPrestigeArenaCreatePaneVisibility();
        this.prestigeArenaBattleInputGroup.css("display", "none");
        this.prestigeArenaPlayerCounter.css("display", "flex");
        this.prestigeArenaBattleOptions.toggleClass(
            "hide",
            this.isBattleRoyaleMiniGame(this.teamMenu.roomData.miniGame),
        );
        if (
            this.teamMenu.isLeader &&
            !this.prestigeArenaBattleModeSelection.children().length
        ) {
            this.populatePrestigeArenaModes();
        }
        const mode = this.siteInfo.info.modes?.[this.teamMenu.roomData.gameModeIdx];
        if (mode) {
            this.applyBattleModeStyleByIdx(this.teamMenu.roomData.gameModeIdx);
        }
        this.warmupArenaLobbyMapAssets();
        this.renderPrestigeArenaTeams();
        this.syncPrestigeArenaRegions();
        this.prestigeArenaBattleRegionSelect.prop(
            "disabled",
            !this.canEditPrestigeArenaLiveOptions(),
        );
        const joinedCount = this.teamMenu.players.length;
        const maxPlayers = this.teamMenu.roomData.maxPlayers || 80;
        this.prestigeArenaPlayerCount.text(String(joinedCount));
        this.prestigeArenaPlayerMax.text(String(maxPlayers));
        this.prestigeArenaPlayerCounter.toggleClass("active", joinedCount > 0);
        const hasInGamePlayers = this.teamMenu.players.some((player) => player.inGame);
        const started = this.teamMenu.roomData.findingGame || hasInGamePlayers;
        this.prestigeArenaRosterActions.toggleClass("hide", !this.teamMenu.isLeader);
        this.prestigeArenaRosterActions.find("button").prop("disabled", started);
        const mmrShuffleAvailable =
            this.teamMenu.roomData.mmrShuffleAvailable === true &&
            privateLobbyAllowsMmrShuffle(
                this.teamMenu.roomData.arena,
                this.teamMenu.roomData.miniGame,
                this.teamMenu.roomData.teamCount,
                mode?.teamMode ?? 0,
            );
        $("#battle-mmr-shuffle")
            .toggleClass("hide", !mmrShuffleAvailable)
            .prop("disabled", started || joinedCount < 2);
        const startErrorText = this.getPrestigeArenaStartErrorText();
        if (hasInGamePlayers && !this.teamMenu.roomData.findingGame) {
            this.prestigeArenaGameStatusStarted.text(
                `${this.localization.translate("game-waiting-for-players")}...`,
            );
        } else {
            this.prestigeArenaGameStatusStarted.text(
                this.localization.translate("game-status-started"),
            );
        }
        this.prestigeArenaGameStatusToStart.text(
            startErrorText || this.localization.translate("index-ready-to-start"),
        );
        this.prestigeArenaGameStatus.toggleClass("error", !!startErrorText);
        this.prestigeArenaGameStatusStarted.toggleClass(
            "hide",
            !!startErrorText || !started,
        );
        this.prestigeArenaGameStatusToStart.toggleClass(
            "hide",
            !startErrorText && started,
        );
        this.prestigeArenaGameStatus.toggleClass("hide", false);

        this.prestigeArenaCreateBtn.text(
            this.localization.translate("prestige-create-battle"),
        );
        this.prestigeArenaBattleTab.removeClass("hide");
        this.prestigeArenaCreateTab.addClass("hide");
        if (this.prestigeArenaCurrentTab !== "history") {
            this.setPrestigeArenaTab("battle", true);
        }
        this.syncPrestigeArenaCreateOptions();
        const localArenaPlayer = this.teamMenu.players.find(
            (p) => p.playerId === this.teamMenu.localPlayerId,
        );
        const localIsSpectator = !!localArenaPlayer?.spectator;
        const battleRoyaleLobby = this.isBattleRoyaleMiniGame(
            this.teamMenu.roomData.miniGame,
        );
        if (this.teamMenu.isLeader) {
            const label = this.teamMenu.roomData.findingGame
                ? this.localization.translate("index-joining-game")
                : hasInGamePlayers
                  ? this.localization.translate("index-game-in-progress")
                  : this.localization.translate("index-play");
            this.prestigeArenaJoinBtn.text(label);
            this.prestigeArenaJoinBtn.toggleClass("active", !started);
        } else if (
            localIsSpectator &&
            hasInGamePlayers &&
            isBotDuelMiniGame(this.teamMenu.roomData.miniGame)
        ) {
            this.prestigeArenaJoinBtn.text("Spectate").addClass("active");
        } else if (battleRoyaleLobby && started) {
            this.prestigeArenaJoinBtn.text("Join Game");
            this.prestigeArenaJoinBtn.addClass("active");
        } else {
            this.prestigeArenaJoinBtn.text(
                localIsSpectator
                    ? this.localization.translate("index-arena-spectator")
                    : this.localization.translate("index-waiting-for-leader"),
            );
            this.prestigeArenaJoinBtn.removeClass("active");
        }
    }

    waitOnAccount(cb: () => void) {
        if (this.account.requestsInFlight == 0) {
            cb();
        } else {
            // Wait some maximum amount of time for pending account requests
            const timeout = setTimeout(() => {
                runOnce();
                errorLogManager.storeGeneric("account", "wait_timeout");
            }, 2500);
            const runOnce = () => {
                cb();
                clearTimeout(timeout);
                this.account.removeEventListener("requestsComplete", runOnce);
            };
            this.account.addEventListener("requestsComplete", runOnce);
        }
    }

    parseInviteTarget(rawUrlOrCode: string, fallbackArena = false) {
        let source = (rawUrlOrCode || "").trim();
        let arena = fallbackArena;
        let roomUrl = "";
        let preferredTeam: ArenaTeam | undefined;
        let spectator: boolean | undefined;
        let teamCode: string | undefined;

        if (!source) {
            return { roomUrl, arena, preferredTeam, spectator, teamCode };
        }

        const tryParseCode = (rawCode: string) => {
            let code = rawCode.trim();
            const lowered = code.toLowerCase();
            if (lowered.startsWith("arena:") || lowered.startsWith("a:")) {
                code = code.slice(code.indexOf(":") + 1);
                arena = true;
            } else if (lowered.startsWith("arena-") || lowered.startsWith("a-")) {
                code = code.slice(code.indexOf("-") + 1);
                arena = true;
            }
            code = code.replace(/^#/, "").trim();
            const combinedCode = code.match(/^([a-zA-Z0-9]{6})[-_:]([a-zA-Z0-9]{4})$/);
            if (combinedCode) {
                arena = true;
                spectator = false;
                teamCode = combinedCode[2].toUpperCase();
                code = combinedCode[1];
            }
            const suffixIdx = code.indexOf("?");
            if (suffixIdx >= 0) {
                const suffix = code
                    .slice(suffixIdx + 1)
                    .trim()
                    .toUpperCase();
                code = code.slice(0, suffixIdx).trim();
                const teamMatch = suffix.match(/^(?:T|TEAM|BR)=?([A-Z0-9]{4})$/);
                if (teamMatch) {
                    teamCode = teamMatch[1];
                    arena = true;
                    spectator = false;
                } else if (suffix === "S" || suffix === "SPEC") {
                    spectator = true;
                } else if (
                    ArenaTeamIds.some(
                        (team) => suffix === team || suffix === `TEAM_${team}`,
                    )
                ) {
                    preferredTeam = suffix[suffix.length - 1] as ArenaTeam;
                    spectator = false;
                }
            }
            return code;
        };

        if (/^https?:\/\//i.test(source) || source.includes("#")) {
            try {
                const url = /^https?:\/\//i.test(source)
                    ? new URL(source)
                    : new URL(source, window.location.href);
                const paramCode =
                    url.searchParams.get("roomID") ||
                    url.searchParams.get("lobbycode") ||
                    url.searchParams.get("code") ||
                    "";
                const hashCode = url.hash ? url.hash.slice(1) : "";
                source = paramCode || hashCode;
                const arenaParam = (url.searchParams.get("arena") || "").toLowerCase();
                const teamParam =
                    url.searchParams.get("teamCode") || url.searchParams.get("team");
                if (teamParam) {
                    teamCode = teamParam.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
                    arena = true;
                    spectator = false;
                }
                if (
                    arenaParam === "1" ||
                    arenaParam === "true" ||
                    arenaParam === "arena"
                ) {
                    arena = true;
                }
            } catch {
                // fall through to plain-code parsing
            }
        }

        roomUrl = tryParseCode(source);
        if (!arena && roomUrl.length === 6) {
            // Arena room codes are six chars; team codes are shorter.
            arena = true;
        }
        if (arena && spectator === undefined && !preferredTeam) {
            // Plain arena code joins as spectator by default.
            spectator = true;
        }
        if (teamCode) {
            spectator = false;
        }

        return { roomUrl, arena, preferredTeam, spectator, teamCode };
    }

    private async waitForInitialInviteUi() {
        const deadline = Date.now() + 1500;
        while (this.teamMenu.active && !this.teamMenu.joined && Date.now() < deadline) {
            await new Promise<void>((resolve) => setTimeout(resolve, 16));
        }

        // Allow the browser to paint the connecting/joined lobby before the heavier
        // menu and renderer initialization continues.
        await new Promise<void>((resolve) => {
            requestAnimationFrame(() => setTimeout(resolve, 0));
        });
    }

    tryJoinTeam(
        create: boolean,
        url?: string,
        arena = false,
        joinPrefs?: {
            preferredTeam?: ArenaTeam;
            spectator?: boolean;
            teamCode?: string;
        },
        syncConfigFromDom = true,
    ) {
        if (this.active && this.quickPlayPendingModeIdx === -1) {
            if (create && arena) {
                if (!this.account.loggedIn) {
                    this.profileUi.showLoginMenu({ modal: true });
                    return;
                }
                // Arena create must always create a fresh arena room, never infer from URL/hash.
                if (this.teamMenu.active && !this.teamMenu.joined) {
                    this.teamMenu.leave();
                }
                this.prestigeArenaModalRequestedOpen = true;
                const arenaModeIdx = this.prestigeArenaSelectedModeIdx;
                const createRegion = this.prestigeArenaRegionSelect
                    .find(":selected")
                    .val();
                this.setConfigFromDOM();
                if (Number.isFinite(arenaModeIdx) && arenaModeIdx >= 0) {
                    this.config.set("gameModeIdx", arenaModeIdx);
                }
                if (createRegion) {
                    this.config.set("region", createRegion as string);
                }
                this.teamMenu.connect(true, "", true, { spectator: true });
                this.teamMenu.roomData.miniGame = this.prestigeArenaSelectedMiniGame;
                this.teamMenu.roomData.teamCount =
                    this.teamMenu.roomData.teamCount || DefaultArenaTeamCount;
                this.teamMenu.roomData.amongUsImpostorCount =
                    this.prestigeArenaSelectedImpostorCount;
                this.refreshUi();
                return;
            }

            // Join team if the url contains a team address
            const usingPageInvite = !url;
            let roomUrlRaw = url || window.location.hash.slice(1);
            const urlArenaParam = (
                helpers.getParameterByName("arena") || ""
            ).toLowerCase();
            let targetArena =
                arena ||
                urlArenaParam === "1" ||
                urlArenaParam === "true" ||
                urlArenaParam === "arena";

            const sdkRoom = SDK.getRoomInviteParam();
            if (sdkRoom) {
                roomUrlRaw = sdkRoom;
                create = false;
            }

            const parsed = this.parseInviteTarget(roomUrlRaw, targetArena);
            if (usingPageInvite && !sdkRoom && !parsed.teamCode) {
                const pageTeamCode =
                    helpers.getParameterByName("teamCode") ||
                    helpers.getParameterByName("team");
                if (pageTeamCode) {
                    parsed.teamCode = pageTeamCode
                        .replace(/[^a-zA-Z0-9]/g, "")
                        .toUpperCase();
                    parsed.spectator = false;
                }
            }
            const roomUrl = parsed.roomUrl;
            targetArena = parsed.arena;
            const effectiveJoinPrefs = joinPrefs || {
                preferredTeam: parsed.preferredTeam,
                spectator: parsed.spectator,
                teamCode: parsed.teamCode,
            };

            if (create || roomUrl != "") {
                // The main menu and squad menus have separate
                // DOM elements for input, such as player name and
                // selected region. We will stash the menu values
                // into the config so the team menu can read them.
                this.prestigeArenaModalRequestedOpen = targetArena;
                if (syncConfigFromDom) {
                    this.setConfigFromDOM();
                }
                this.teamMenu.connect(create, roomUrl, targetArena, effectiveJoinPrefs);
                this.refreshUi();
            }
        }
    }

    warmupArenaLobbyMapAssets() {
        if (!(this.teamMenu.active && this.teamMenu.arena && this.teamMenu.joined))
            return;
        if (!this.resourceManager) return;
        const mode = this.siteInfo.info.modes?.[this.teamMenu.roomData.gameModeIdx];
        const mapName = mode?.mapName;
        if (!mapName) return;
        if (mapName === this.lastArenaPreloadedMapName) return;
        this.lastArenaPreloadedMapName = mapName;
        this.resourceManager.loadMapAssets(mapName);
    }

    tryQuickStartGame(gameModeIdx: number) {
        if (this.quickPlayPendingModeIdx === -1) {
            // Update UI to display a spinner on the play button
            this.errorMessage = "";
            this.quickPlayPendingModeIdx = gameModeIdx;
            this.setConfigFromDOM();
            this.refreshUi();

            // Wait some amount of time if we've recently attempted to
            // find a game to prevent spamming the server
            let delay = 0;
            if (this.findGameAttempts > 0 && Date.now() - this.findGameTime < 30000) {
                delay = Math.min(this.findGameAttempts * 2.5 * 1000, 7500);
            } else {
                this.findGameAttempts = 0;
            }
            this.findGameTime = Date.now();
            this.findGameAttempts++;

            const version = GameConfig.protocolVersion;
            let region = this.config.get("region")!;
            const paramRegion = helpers.getParameterByName("region");
            if (paramRegion !== undefined && paramRegion.length > 0) {
                region = paramRegion;
            }
            let zones = this.pingTest.getZones(region);
            const paramZone = helpers.getParameterByName("zone");
            if (paramZone !== undefined && paramZone.length > 0) {
                zones = [paramZone];
            }

            const matchArgs: FindGameBody = {
                version,
                region,
                zones,
                playerCount: 1,
                autoFill: true,
                gameModeIdx,
            };

            const tryQuickStartGameImpl = () => {
                this.waitOnAccount(() => {
                    this.findGame(matchArgs, (err, matchData, ban) => {
                        if (err) {
                            this.onJoinGameError(err);
                            return;
                        }
                        if (ban) {
                            this.showIpBanModal(ban);
                            return;
                        }
                        this.joinGame(matchData!);
                    });
                });
            };

            if (delay == 0) {
                // We can improve findGame responsiveness by ~30 ms by skipping
                // the 0ms setTimeout
                tryQuickStartGameImpl();
            } else {
                setTimeout(() => {
                    tryQuickStartGameImpl();
                }, delay);
            }
        }
    }

    findGame(
        matchArgs: FindGameBody,
        cb: (
            err?: FindGameError | null,
            matchData?: FindGameMatchData,
            ban?: FindGameResponse & { banned: true },
        ) => void,
    ) {
        const findGameImpl = (iter: number, maxAttempts: number, token: string) => {
            if (iter >= maxAttempts) {
                cb("full");
                return;
            }
            const retry = () => {
                setTimeout(() => {
                    helpers.verifyTurnstile(
                        this.siteInfo.info.captchaEnabled && !this.account.loggedIn,
                        (token) => {
                            findGameImpl(iter + 1, maxAttempts, token);
                        },
                    );
                }, 500);
            };
            matchArgs.turnstileToken = token;

            $.ajax({
                type: "POST",
                url: api.resolveUrl("/api/find_game"),
                data: JSON.stringify(matchArgs),
                contentType: "application/json; charset=utf-8",
                timeout: 10 * 1000,
                xhrFields: {
                    withCredentials: proxy.anyLoginSupported(),
                },
                success: (data: FindGameResponse) => {
                    if (data.error === "invalid_captcha") {
                        // captch may have failed because the enabled state has changed since site info was loaded
                        // so force it to true
                        this.siteInfo.info.captchaEnabled = true;
                        retry();
                        return;
                    }

                    if (data.error && data.error != "full") {
                        cb(data.error);
                        return;
                    }

                    if (data.banned) {
                        cb(null, undefined, data as FindGameResponse & { banned: true });
                        return;
                    }

                    const matchData = data.res ? data.res[0] : null;
                    if (matchData?.hosts && matchData.addrs) {
                        cb(null, matchData);
                    } else {
                        retry();
                    }
                },
                error: function (_e) {
                    retry();
                },
            });
        };
        helpers.verifyTurnstile(
            this.siteInfo.info.captchaEnabled && !this.account.loggedIn,
            (token) => {
                findGameImpl(0, 2, token);
            },
        );
    }

    joinGame(matchData: FindGameMatchData) {
        if (isNativeMobile() && !matchData.useHttps) {
            this.onJoinGameError("join_game_failed");
            return;
        }
        window.scrollTo(0, 0);
        document.documentElement.scrollLeft = 0;
        document.body.scrollLeft = 0;
        $("#start-menu-wrapper").scrollLeft(0);

        if (!this.game) {
            setTimeout(() => {
                this.joinGame(matchData);
            }, 250);
            return;
        }

        // Team/private-lobby joins can arrive while a previous Game instance is
        // still flagged as initialized/connected. In that case tryJoinGame()
        // would silently no-op and leave the menu spinner stuck forever.
        if (this.game.initialized || this.game.connected || this.game.connecting) {
            this.game.free();
        }

        antiCheat.setMatch({
            gameId: matchData.gameId,
            region:
                (this.teamMenu.active && this.teamMenu.roomData.region) ||
                this.config.get("region"),
            playerName: this.config.get("playerName"),
        });

        const hosts = matchData.hosts || [];
        const urls: string[] = [];
        for (let i = 0; i < hosts.length; i++) {
            urls.push(
                `ws${matchData.useHttps ? "s" : ""}://${hosts[i]}/play?gameId=${
                    matchData.gameId
                }`,
            );
        }
        const joinGameImpl = (urls: string[], matchData: FindGameMatchData) => {
            const url = urls.shift();
            if (!url) {
                this.onJoinGameError("join_game_failed");
                return;
            }
            const onFailure = function () {
                joinGameImpl(urls, matchData);
            };
            this.game!.tryJoinGame(
                url,
                matchData.data,
                this.account.questPriv,
                onFailure,
                !this.canUseCombatLoadoutCategories(),
            );
        };
        joinGameImpl(urls, matchData);
    }

    onJoinGameError(err: FindGameError) {
        const isPrivateLobbyJoinFailure =
            (err === "join_game_failed" || err === "rate_limited") &&
            this.teamMenu.active &&
            this.teamMenu.joined;
        if (isPrivateLobbyJoinFailure) {
            this.teamMenu.onGameComplete();
            this.setAppActive(true);
            this.setPlayLockout(false);
            this.quickPlayPendingModeIdx = -1;
            this.restoreTeamLobbyHistoryPath(this.getTeamLobbyHistoryPath());
            if (!this.lobbyReturnAdShowing) {
                this.showErrorModal(err);
            }
            this.refreshUi();
            return;
        }

        const errMap: Partial<Record<FindGameError, string>> = {
            full: this.localization.translate("index-failed-finding-game"),
            invalid_protocol: this.localization.translate("index-invalid-protocol"),
            invalid_captcha: this.localization.translate("index-invalid-captcha"),
            join_game_failed: this.localization.translate("index-failed-joining-game"),
            rate_limited: this.localization.translate("index-rate-limited"),
        };
        if (err == "invalid_protocol") {
            this.showInvalidProtocolModal();
        }

        // Forcefully set captcha to enabled if we fail the captcha
        // This can happen if it was disabled when the page loaded which would meant it was sending an empty token
        // And we only fetch the state when the page loads...
        if (err === "invalid_captcha") {
            this.siteInfo.info.captchaEnabled = true;
        }
        this.showErrorModal(err);

        this.errorMessage = errMap[err] || errMap.full!;
        this.quickPlayPendingModeIdx = -1;
        this.teamMenu.leave("join_game_failed");
        this.refreshUi();
    }

    showInvalidProtocolModal() {
        this.refreshModal.show(true);
    }

    showIpBanModal(ban: FindGameResponse & { banned: true }) {
        $("#modal-ip-banned-reason").text(`Reason: ${ban.reason}`);

        let expiration = "Duration: indefinite";
        if (!ban.permanent) {
            const expiresIn = new Date(ban.expiresIn);
            const timeLeft = expiresIn.getTime() - Date.now();

            const daysLeft = Math.round(timeLeft / (1000 * 60 * 60 * 24));
            const hoursLeft = Math.round(timeLeft / (1000 * 60 * 60));

            if (daysLeft > 1) {
                expiration = `Expires in: ${daysLeft} days`;
            } else if (hoursLeft > 1) {
                expiration = `Expires in: ${hoursLeft} hours`;
            } else {
                expiration = `Expires in: less than an hour`;
            }
        }

        $("#modal-ip-banned-expiration").text(expiration);

        this.ipBanModal.show(true);

        this.quickPlayPendingModeIdx = -1;
        this.teamMenu.leave("banned");
        this.refreshUi();
    }

    showErrorModal(err: string) {
        const typeText: Record<string, string> = {
            // TODO: translate those?
            behind_proxy: this.localization.translate("index-behind-proxy"),
            ip_banned: this.localization.translate("index-ip-banned"),
        };

        const text = typeText[err];

        if (text) {
            this.errorModal.selector.find(".modal-body-text").html(text);
            this.errorModal.show();
        }
    }

    showSoftwareRenderingWarning() {
        this.errorModal.selector
            .find(".modal-body-text")
            .html(
                "Your browser is not using your graphics card, so the game will run at low FPS.<br><br>" +
                    "<b>Chrome / Edge / Opera:</b> Settings &rarr; System &rarr; turn on <i>Use graphics acceleration when available</i>.<br>" +
                    "<b>Firefox:</b> Settings &rarr; General &rarr; Performance &rarr; turn on <i>Use hardware acceleration when available</i>.<br><br>" +
                    "Then fully restart your browser.",
            );
        this.errorModal.show(true);
    }

    getFpsCap() {
        const cap = Number(this.config.get("fpsCap")) || 0;
        return cap > 0 ? cap : 0;
    }

    applyFpsCap() {
        const cap = this.getFpsCap();
        this.frameLimiter.capMs = cap > 0 ? 1000 / cap : 0;
    }

    onTick() {
        const ticker = this.pixi!.ticker;
        const now = ticker.lastTime + ticker.elapsedMS;
        const limiter = this.frameLimiter;

        if (ticker.elapsedMS >= 3) {
            limiter.windowMinMs = Math.min(limiter.windowMinMs, ticker.elapsedMS);
        }
        if (++limiter.windowTicks >= 60) {
            if (limiter.windowMinMs < 100) {
                limiter.vsyncMs = limiter.windowMinMs;
            }
            limiter.windowMinMs = Number.POSITIVE_INFINITY;
            limiter.windowTicks = 0;
        }

        if (limiter.lastFrameTime >= 0) {
            const sinceLastFrame = now - limiter.lastFrameTime;
            if (
                limiter.capMs > 0 &&
                sinceLastFrame >= 0 &&
                sinceLastFrame < limiter.capMs - limiter.vsyncMs * 0.5
            ) {
                return;
            }
            limiter.frameMs = sinceLastFrame > 0 ? sinceLastFrame : ticker.elapsedMS;
        } else {
            limiter.frameMs = 1000 / 60;
        }
        limiter.lastFrameTime = now;

        this.update();
        this.pixi!.render();
    }

    setRenderResolution(res: number) {
        const renderer = this.pixi?.renderer;
        if (!renderer) return;
        renderer.resolution = res;
        renderer.resize(device.screenWidth, device.screenHeight);
        if (this.game?.initialized) {
            this.game.resize();
        }
    }

    resetAutoResSamples() {
        this.autoRes.frameMsSum = 0;
        this.autoRes.frameCount = 0;
    }

    updateAutoResolution(frameMs: number, dt: number) {
        const renderer = this.pixi?.renderer;
        const state = this.autoRes;
        if (!renderer || state.disabled || frameMs > 250) return;

        state.frameMsSum += frameMs;
        state.frameCount++;

        if (state.evalTime > 0) {
            state.evalTime -= dt;
            if (state.evalTime <= 0) {
                const afterMs = state.frameMsSum / state.frameCount;
                if (afterMs > state.evalBeforeMs * 0.85) {
                    this.setRenderResolution(state.evalPrevRes);
                    state.disabled = true;
                }
                this.resetAutoResSamples();
            }
            return;
        }

        const fpsCap = this.getFpsCap();
        const lowFrameMs = Math.max(1000 / 40, fpsCap > 0 ? 1150 / fpsCap : 0);
        if (frameMs > lowFrameMs) {
            state.lowFpsTime += dt;
        } else {
            state.lowFpsTime = Math.max(0, state.lowFpsTime - dt * 2);
            if (state.lowFpsTime === 0) {
                this.resetAutoResSamples();
            }
        }
        if (state.lowFpsTime < 5) return;

        state.lowFpsTime = 0;
        const nextRes = [1, 0.75, 0.6].find((res) => res < renderer.resolution - 0.01);
        if (nextRes === undefined) {
            state.disabled = true;
            return;
        }
        state.evalPrevRes = renderer.resolution;
        state.evalBeforeMs = state.frameMsSum / state.frameCount;
        state.evalTime = 4;
        this.resetAutoResSamples();
        this.setRenderResolution(nextRes);
    }

    update() {
        const dt = math.clamp(this.frameLimiter.frameMs / 1000, 0.001, 1 / 8);
        this.pingTest.update(dt);
        if (!this.checkedPingTest && this.pingTest.isComplete()) {
            if (!this.config.get("regionSelected")) {
                const region = this.pingTest.getRegion();

                if (region) {
                    this.config.set("region", region);
                    this.setDOMFromConfig();
                }
            }
            this.checkedPingTest = true;
        }
        gameMod.update();
        this.resourceManager!.update(dt);
        this.audioManager.update(dt);
        this.ambience.update(dt, this.audioManager, !this.active);

        if (this.input) {
            const scopedAim =
                this.game?.m_activePlayer?.m_localData.m_scope &&
                this.game.m_activePlayer.m_localData.m_scope != "1xscope";
            this.input.updateGamepad(dt, {
                deadZone: this.config.get("controllerDeadZone")!,
                aimSensitivity:
                    this.config.get("controllerAimSensitivity")! *
                    (scopedAim ? this.config.get("controllerScopedSensitivity")! : 1),
            });
        }

        // Game update
        if (this.game?.initialized && (this.game.m_playing || this.replay)) {
            if (this.active) {
                this.setAppActive(false);
                this.setPlayLockout(true);
            }
            if (this.replay) {
                this.replay.update(dt);
            } else {
                this.game.update(dt);
            }
            this.updateAutoResolution(this.frameLimiter.frameMs, dt);
        }

        // LoadoutDisplay update
        if (this.active && this.loadoutDisplay && this.game && !this.game.initialized) {
            if (this.loadoutMenu.active) {
                if (!this.loadoutDisplay.initialized) {
                    this.loadoutDisplay.init();
                }
                this.loadoutDisplay.show();
                this.loadoutDisplay.update(dt, this.hasFocus);
            } else {
                this.loadoutDisplay.hide();
            }
        }
        if (!this.active && this.loadoutMenu.active) {
            this.loadoutMenu.hide();
        }
        if (this.active) {
            this.pass?.update(dt);
        }
        this.input!.flush();
    }
}

await prepareNativeClient();
antiCheat.start();
const App = new Application();
antiCheat.setMatch({ region: App.config.get("region") });
if (isNativeMobile()) {
    void import("./native").then(({ attachNativeApp }) =>
        attachNativeApp(
            () => {
                if (App.game?.initialized) {
                    App.game.m_uiManager.toggleEscMenu();
                    return true;
                }
                return !!App.game?.connecting;
            },
            () => window.location.reload(),
        ),
    );
}

function onPageLoad() {
    App.domContentLoaded = true;
    App.tryLoad();
}

document.addEventListener("DOMContentLoaded", onPageLoad);
if (document.readyState !== "loading") onPageLoad();
window.addEventListener("load", onPageLoad);
window.addEventListener("unload", (_e) => {
    App.onUnload();
});
if (window.location.hash == "#_=_") {
    window.location.hash = "";
    history.pushState("", document.title, window.location.pathname);
}
window.addEventListener("resize", () => {
    App.onResize();
});
window.addEventListener("orientationchange", () => {
    App.onResize();
});
window.addEventListener("hashchange", () => {
    if (App.isGoogleFullscreenAdHash()) return;
    App.tryJoinTeam(false);
});
window.addEventListener("beforeunload", (e) => {
    if (App.game?.warnPageReload()) {
        // In new browsers, dialogText is overridden by a generic string
        const dialogText = "Do you want to reload the game?";
        e.returnValue = dialogText;
        return dialogText;
    }
});
window.addEventListener("focus", () => {
    App.hasFocus = true;
});
window.addEventListener("blur", () => {
    App.hasFocus = false;
});

const reportedErrors: string[] = [];
window.onerror = function (msg, url, lineNo, columnNo, error) {
    msg = msg || "undefined_error_msg";
    const stacktrace = error ? error.stack : "";

    // don't report useless errors lol
    if (!url && !lineNo && !columnNo) return;

    const errObj = {
        msg,
        id: App.sessionId,
        url,
        line: lineNo,
        column: columnNo,
        stacktrace,
        browser: navigator.userAgent,
        protocol: GameConfig.protocolVersion,
        clientGitVersion: GIT_VERSION,
        serverGitVersion: App.siteInfo.info.gitRevision,
    };
    const errStr = JSON.stringify(errObj);

    // Don't report the same error multiple times
    if (!reportedErrors.includes(errStr)) {
        reportedErrors.push(errStr);
        errorLogManager.logWindowOnError(errObj);
    }
};

navigator.serviceWorker?.getRegistrations().then((registrations) => {
    for (const registration of registrations) {
        registration.unregister();
    }
});
