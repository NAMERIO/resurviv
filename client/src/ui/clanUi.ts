import $ from "jquery";
import { GameObjectDefs } from "../../../shared/defs/gameObjectDefs";
import type { EmoteDef } from "../../../shared/defs/gameObjects/emoteDefs";
import { UnlockDefs } from "../../../shared/defs/gameObjects/unlockDefs";
import {
    type CancelClanJoinRequestResponse,
    ClanConstants,
    type ClanDetail,
    type ClanFont,
    type ClanInfo,
    type ClanJoinRequest,
    type ClanLeaderboardEntry,
    type ClanLeaderboardResponse,
    type ClanLeaderboardType,
    type ClanMember,
    type ClanMemberRole,
    type ClanMessage,
    type ClanRegion,
    type CreateClanResponse,
    type DeleteClanMessageResponse,
    type EditClanMessageResponse,
    type GetClanMessagesResponse,
    type GetMyClanResponse,
    type JoinClanResponse,
    type ListClansResponse,
    type RequestJoinClanResponse,
    type ResolveKlipyGifResponse,
    type RespondClanJoinRequestResponse,
    type SearchKlipyGifsResponse,
    type SendClanMessageResponse,
    type SetClanMemberRoleResponse,
    type UpdateClanResponse,
} from "../../../shared/types/clan";
import {
    ALL_GAME_MODE_STATUS,
    GameModeStatus,
    type GameModeStatus as GameModeStatusType,
} from "../../../shared/types/stats";
import {
    canKickClanMember,
    canManageClan,
    canSetClanMemberRole,
    type EffectiveClanRole,
} from "../../../shared/utils/clanPermissions";
import type { Account } from "../account";
import { api } from "../api";
import { getVersionedImageUrl } from "../assetUrls";
import type { Localization } from "./localization";
import { MenuModal } from "./menuModal";

const clanRegionLabels = new Map<ClanRegion, string>();

function getClanRegionLabel(region: ClanRegion) {
    return clanRegionLabels.get(region) || region.toUpperCase();
}

const clanFontFamilies: Record<ClanFont, string> = {
    default: "'Roboto Condensed', Arial, sans-serif",
    bungee: "'Clan Bungee', sans-serif",
    orbitron: "'Clan Orbitron', sans-serif",
    bebas: "'Clan Bebas Neue', sans-serif",
    pixel: "'Clan Press Start', monospace",
    serif: "'Roboto Condensed', Arial, sans-serif",
    mono: "'Roboto Condensed', Arial, sans-serif",
    rounded: "'Roboto Condensed', Arial, sans-serif",
    cursive: "'Roboto Condensed', Arial, sans-serif",
};

function applyClanNameStyle(element: JQuery<HTMLElement>, clan: ClanInfo) {
    const [start, end] = getClanTagColors(clan.tagColor);
    const hasGradient = start !== end;
    return element.css({
        color: hasGradient ? "transparent" : start,
        "background-image": hasGradient
            ? `linear-gradient(90deg, ${start}, ${end}, ${start})`
            : "none",
        "background-size": hasGradient ? "200% 100%" : "",
        animation: hasGradient ? "clan-gradient-shift 9s linear infinite" : "",
        "background-clip": hasGradient ? "text" : "border-box",
        "-webkit-background-clip": hasGradient ? "text" : "border-box",
        "-webkit-text-fill-color": hasGradient ? "transparent" : start,
        "text-shadow": hasGradient ? "none" : "",
        display: hasGradient ? "inline-block" : "",
        "font-family": clanFontFamilies[clan.font] || "",
        "font-weight": clan.bold ? "bold" : "normal",
    });
}

function createClanRegionBadge(region: ClanRegion) {
    return $("<span/>", {
        class: "clan-region-badge",
        text: `• ${getClanRegionLabel(region)}`,
        title: `Region: ${getClanRegionLabel(region)}`,
    });
}

function clanRequest<T>(
    url: string,
    data: Record<string, unknown> | null,
    callback: (err: any, res?: T) => void,
) {
    const opts: JQueryAjaxSettings = {
        url: api.resolveUrl(url),
        type: data ? "POST" : "GET",
        timeout: 10 * 1000,
        xhrFields: {
            withCredentials: true,
        },
        headers: {
            "X-Requested-With": "XMLHttpRequest",
        },
    };
    if (data) {
        opts.contentType = "application/json; charset=utf-8";
        opts.data = JSON.stringify(data);
    }
    return $.ajax(opts)
        .done((res) => callback(null, res))
        .fail((err) => callback(err));
}

function getClanIconUrl(iconType: string): string {
    const def = GameObjectDefs[iconType] as EmoteDef | undefined;
    if (def && def.type === "emote" && def.texture) {
        return getVersionedImageUrl(`img/emotes/${def.texture.slice(0, -4)}.svg`);
    }
    return "img/gui/player-gui.svg";
}

function formatActivityCountdown(ms: number): string {
    const minutes = Math.floor(Math.max(0, ms) / 60000);
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor(minutes / 60) % 24;
    if (days) return `${days}d ${hours}h ${minutes % 60}m`;
    if (hours) return `${hours}h ${minutes % 60}m`;
    return ms > 0 && minutes === 0 ? "<1m" : `${minutes}m`;
}

function formatTimeRemaining(ms: number): string {
    const hours = Math.floor(ms / (1000 * 60 * 60));
    const minutes = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60));
    if (hours > 0) {
        return `${hours}h ${minutes}m`;
    }
    return `${minutes}m`;
}

function formatCgp(value: number): string {
    return value.toLocaleString(undefined, {
        minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
        maximumFractionDigits: 2,
    });
}

function formatChatTime(timestamp: number): string {
    const date = new Date(timestamp);
    const now = new Date();
    const sameDay = date.toDateString() === now.toDateString();
    return sameDay
        ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
        : date.toLocaleDateString([], { month: "short", day: "numeric" });
}

type ClanChatGifPreview = Extract<ResolveKlipyGifResponse, { success: true }>["gif"];
type ClanChatGifPickerItem = Extract<
    SearchKlipyGifsResponse,
    { success: true }
>["gifs"][number];
const blankGifSrc =
    "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";

function findKlipyUrl(message: string): string | null {
    const match = message.match(/https?:\/\/(?:[a-z0-9-]+\.)?klipy\.com\/\S+/i);
    if (!match) return null;

    try {
        const url = new URL(match[0]);
        const hostname = url.hostname.toLowerCase();
        if (hostname !== "klipy.com" && !hostname.endsWith(".klipy.com")) {
            return null;
        }
        return url.toString();
    } catch {
        return null;
    }
}

function isOnlyKlipyUrl(message: string) {
    return /^https?:\/\/(?:[a-z0-9-]+\.)?klipy\.com\/\S+$/i.test(message.trim());
}

function normalizeColorInputValue(color?: string | null) {
    const value = (color || "").trim();
    if (/^#[0-9a-fA-F]{6}$/.test(value)) {
        return value;
    }
    if (/^#[0-9a-fA-F]{3}$/.test(value)) {
        return `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`;
    }
    return "#ffffff";
}

function normalizeMentionValue(value: string) {
    return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function getEffectiveClanRole(member: ClanMember): EffectiveClanRole {
    return member.isOwner ? "owner" : member.role;
}

function getClanRoleTitle(role: EffectiveClanRole) {
    switch (role) {
        case "owner":
            return "Owner: can manage clan settings, roles, requests, members, and messages.";
        case "admin":
            return "Admin: can customize the clan and manage requests, members, roles, and messages. Cannot appoint admins, transfer ownership, or delete the clan.";
        case "mod":
            return "Mod: can delete clan messages.";
        default:
            return "Member";
    }
}

function getClanRoleRank(role: EffectiveClanRole) {
    switch (role) {
        case "owner":
            return 3;
        case "admin":
            return 2;
        case "mod":
            return 1;
        default:
            return 0;
    }
}

export class ClanUi {
    mainModal: MenuModal;
    iconModal: MenuModal;
    clanPageModal: MenuModal;
    leaderboardModal: MenuModal;

    currentClan: ClanDetail | null = null;
    viewingClan: ClanDetail | null = null;
    clanPageTab: "details" | "settings" | "requests" = "details";
    publicGames = 0;
    private warning = new MenuModal($("#modal-clan-warning"));
    private lastWarning = "";
    private activityTimer?: number;
    private boardRequest = 0;
    cooldownUntil: number | null = null;
    availableIcons: string[] = [];
    selectedIcon: string = "emote_surviv";
    isEditingIcon: boolean = false;
    clanMessages: ClanMessage[] = [];
    clanMessagesHasMore = false;
    clanMessagesLoading = false;
    clanMessagesPolling = false;
    clanMessagesPollTimer: ReturnType<typeof setTimeout> | null = null;
    clanMessageLongPressTimer: ReturnType<typeof setTimeout> | null = null;
    clanMentionPollTimer: ReturnType<typeof setTimeout> | null = null;
    clanMentionPolling = false;
    mentionSuggestionsMenu: JQuery<HTMLElement> | null = null;
    unreadMentionCount = 0;
    replyingToMessage: ClanMessage | null = null;
    editingMessage: ClanMessage | null = null;
    messageActionsMenu: JQuery<HTMLElement> | null = null;
    gifPreviewCache = new Map<string, ClanChatGifPreview | null>();
    gifPreviewPending = new Set<string>();
    gifPickerSearchTimer: ReturnType<typeof setTimeout> | null = null;
    gifPickerSection = "";
    gifPickerLoading = false;
    gifImageObserver: IntersectionObserver | null = null;
    observedGifImages = new Set<HTMLImageElement>();
    gifStillFrameCache = new Map<string, string | null>();
    viewingClanId: string | null = null;
    clansLocked = false;
    clanSearchTimer: ReturnType<typeof setTimeout> | null = null;
    clanListRequest: JQuery.jqXHR | null = null;
    clanListRequestId = 0;

    constructor(
        public account: Account,
        public localization: Localization,
        private readonly isHomeScreenActive: () => boolean = () => true,
    ) {
        this.mainModal = new MenuModal($("#modal-clan-main"));
        this.iconModal = new MenuModal($("#modal-clan-icons"));
        this.clanPageModal = new MenuModal($("#modal-clan-page"));
        this.leaderboardModal = new MenuModal($("#modal-clan-leaderboard"));
        this.clanPageModal.onHide(() => {
            this.stopClanMessagePolling();
        });
        this.mainModal.onHide(() => this.cancelClanSearch());

        this.populateClanRegionSelects();
        this.initUi();
        this.updateFontSelectStyle("#clan-create-font-select");
        this.loadAvailableIcons();
        this.renderSeasonSelects();
        this.account.addEventListener("login", () => {
            this.loadMyClan();
        });
        if (this.account.loggedIn) {
            this.loadMyClan();
        }
    }

    populateClanRegionSelects() {
        const createSelect = $("#clan-create-region-select").empty();
        const settingsSelect = $("#clan-region-select").empty();
        const filterSelect = $("#clan-region-filter")
            .empty()
            .append($("<option/>", { value: "", text: "All Regions" }));

        for (const [region, data] of Object.entries(GAME_REGIONS)) {
            const translated = this.localization.translate(data.l10n);
            const label = translated || region.toUpperCase();
            clanRegionLabels.set(region, label);
            for (const select of [createSelect, settingsSelect, filterSelect]) {
                select.append($("<option/>", { value: region, text: label }));
            }
        }
    }

    initUi() {
        $("#btn-clan-create-submit").on("click", () => {
            this.createClan();
        });

        $("#clan-create-name-input").on("keypress", (e) => {
            if (e.key === "Enter") {
                this.createClan();
            }
        });
        $("#clan-create-discord-input").on("keypress", (e) => {
            if (e.key === "Enter") {
                this.createClan();
            }
        });
        $("#btn-clan-icon-edit").on("click", () => {
            this.isEditingIcon = false;
            this.showIconSelector();
        });
        $("#btn-clan-icon-reset").on("click", () => {
            this.selectIcon("emote_surviv");
        });
        $(".btn-clan-icons-close").on("click", () => {
            this.iconModal.hide();
        });
        $("#btn-clan-icon-confirm").on("click", () => {
            if (this.isEditingIcon && this.viewingClan) {
                this.updateClan({ icon: this.selectedIcon });
            }
            this.iconModal.hide();
        });
        $("#clan-icon-selector").on("click", ".clan-icon-option", (e) => {
            const icon = $(e.currentTarget).data("icon") as string;
            this.selectIcon(icon);
        });
        $("#btn-clan-edit-icon").on("click", () => {
            if (this.viewingClan) {
                this.isEditingIcon = true;
                this.selectedIcon = this.viewingClan.icon;
                this.showIconSelector();
            }
        });
        $("#btn-clan-save-name").on("click", () => {
            this.saveClanNameSetting();
        });
        $("#clan-tag-color-input, #clan-tag-color-input-2").on("change", () => {
            this.updateClan({
                tagColor: makeClanTagColor(
                    "#clan-tag-color-input",
                    "#clan-tag-color-input-2",
                    "clan-color-mode",
                ),
            });
        });
        $('input[name="clan-color-mode"]').on("change", () => {
            const isGradient =
                $('input[name="clan-color-mode"]:checked').val() === "gradient";
            $("#clan-tag-color-input-2").toggle(isGradient);
            this.updateSettingsNameInputStyle();
            if (!isGradient) {
                this.updateClan({
                    tagColor: makeClanTagColor(
                        "#clan-tag-color-input",
                        "#clan-tag-color-input-2",
                        "clan-color-mode",
                    ),
                });
            }
        });
        $('input[name="clan-create-color-mode"]').on("change", () => {
            $("#clan-create-tag-color-input-2").toggle(
                $('input[name="clan-create-color-mode"]:checked').val() === "gradient",
            );
        });
        $("#clan-font-select").on("change", () => {
            this.updateFontSelectStyle("#clan-font-select");
            this.updateClan({ font: $("#clan-font-select").val() as ClanFont });
        });
        $("#clan-create-font-select").on("change", () => {
            this.updateFontSelectStyle("#clan-create-font-select");
        });
        $("#clan-bold-toggle").on("change", () => {
            this.updateClan({ bold: $("#clan-bold-toggle").prop("checked") });
        });
        $("#clan-region-select").on("change", () => {
            this.updateClan({ region: $("#clan-region-select").val() as ClanRegion });
        });
        $("#btn-clan-save-discord").on("click", () => {
            this.saveClanDiscordSetting();
        });
        $("#clan-edit-discord-input").on("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                this.saveClanDiscordSetting();
            }
        });
        $("#clan-lock-toggle").on("change", () => {
            this.updateClan({ isLocked: $("#clan-lock-toggle").prop("checked") });
        });
        $("#clan-edit-name-input").on("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                this.saveClanNameSetting();
            }
        });
        $("#btn-clan-leave").on("click", () => {
            if (confirm("Are you sure you want to leave this clan?")) {
                this.leaveClan();
            }
        });
        $("#btn-clan-delete").on("click", () => {
            if (
                confirm(
                    "Are you sure you want to delete this clan? This action cannot be undone.",
                )
            ) {
                this.deleteClan();
            }
        });
        $("#btn-clan-my-clan").on("click", () => {
            if (this.currentClan) {
                this.mainModal.hide();
                this.showClanPage(this.currentClan.id);
            }
        });
        $("#btn-clan-view-details").on("click", () => {
            if (this.currentClan) {
                this.mainModal.hide();
                this.showClanPage(this.currentClan.id);
            }
        });
        $("#btn-clan-leave-main").on("click", () => {
            if (confirm("Are you sure you want to leave this clan?")) {
                this.leaveClan();
            }
        });
        $("#btn-clan-delete-main").on("click", () => {
            if (
                confirm(
                    "Are you sure you want to delete this clan? This action cannot be undone.",
                )
            ) {
                this.deleteClan();
            }
        });
        $("#btn-clan-leaderboard").on("click", () => {
            this.mainModal.hide();
            this.showLeaderboard();
        });
        $("#btn-clan-back-to-hub, #btn-leaderboard-back").on("click", () => {
            this.clanPageModal.hide();
            this.leaderboardModal.hide();
            this.showMainModal();
        });
        $("#btn-clan-search").on("click", () => {
            this.loadClanList(1);
        });

        $("#clan-search-input").on("input", () => this.scheduleClanSearch());
        $("#clan-search-input").on("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                this.loadClanList(1);
            }
        });
        $(
            "#clan-edit-name-input, #clan-font-select, #clan-tag-color-input, #clan-tag-color-input-2, #clan-bold-toggle",
        ).on("input change", () => this.updateSettingsNameInputStyle());
        $("#clan-region-filter").on("change", () => {
            this.loadClanList(1);
        });
        $("#clan-leaderboard-type").on("change", () => {
            this.updateLeaderboardModeVisibility();
            this.loadLeaderboard(this.getSelectedLeaderboardType());
        });
        $("#clan-leaderboard-game-mode").on("change", () => {
            this.loadLeaderboard(this.getSelectedLeaderboardType());
        });
        $("#clan-leaderboard-season").on("change", () => {
            this.loadLeaderboard("competitive");
        });
        $("#clan-detail-season").on("change", () => {
            if (this.viewingClanId) {
                this.loadClanDetail(
                    this.viewingClanId,
                    this.getSelectedClanDetailSeason(),
                );
            }
        });
        $("#btn-clan-page-details-tab").on("click", () => {
            this.setClanPageTab("details");
        });
        $("#btn-clan-page-settings-tab").on("click", () => {
            this.setClanPageTab("settings");
        });
        $("#btn-clan-page-requests-tab").on("click", () => {
            this.setClanPageTab("requests");
        });
        $("#btn-clan-chat-send").on("click", () => {
            this.sendClanMessage();
        });
        $("#btn-clan-chat-gif").on("click", (e) => {
            e.stopPropagation();
            this.toggleGifPicker();
        });
        $("#clan-chat-gif-picker").on("click", (e) => {
            e.stopPropagation();
        });
        $("#clan-chat-gif-search").on("input", () => {
            this.scheduleGifPickerSearch();
        });
        $("#clan-chat-gif-search").on("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                this.loadGifPickerResults();
            }
        });
        $("#clan-chat-gif-sections").on("click", ".clan-chat-gif-section", (e) => {
            const section = ($(e.currentTarget).data("section") as string) || "";
            this.gifPickerSection = section;
            $("#clan-chat-gif-search").val("");
            $(".clan-chat-gif-section").removeClass("active");
            $(e.currentTarget).addClass("active");
            this.loadGifPickerResults();
        });
        $("#clan-chat-gif-grid").on("click", ".clan-chat-gif-item", (e) => {
            const sourceUrl = $(e.currentTarget).data("source-url") as string;
            if (sourceUrl) {
                this.sendGifMessage(sourceUrl);
            }
        });
        $("#clan-chat-input").on("keydown", (e) => {
            if (this.mentionSuggestionsMenu?.is(":visible")) {
                if (e.key === "Enter" || e.key === "Tab") {
                    e.preventDefault();
                    this.applyMentionSuggestion(
                        this.mentionSuggestionsMenu
                            .find(".clan-mention-suggestion")
                            .first()
                            .data("mention") as string,
                    );
                    return;
                }
                if (e.key === "Escape") {
                    this.hideMentionSuggestions();
                    return;
                }
            }
            if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                this.sendClanMessage();
            }
        });
        $("#clan-chat-input").on("input", () => {
            this.updateClanChatCounter();
            this.updateMentionSuggestions();
        });
        $("#btn-clan-chat-compose-clear").on("click", () => {
            this.clearClanChatComposeContext();
        });
        $(document).on("click", () => {
            this.hideMessageActionsMenu();
            this.hideGifPicker();
            this.hideMentionSuggestions();
        });
        $("#clan-chat-messages").on("scroll", () => {
            const container = $("#clan-chat-messages");
            if (container.scrollTop()! <= 16) {
                if (this.clanMessagesHasMore && !this.clanMessagesLoading) {
                    this.loadClanMessages(true);
                } else if (this.clanMessages.length > 0 && !this.clanMessagesHasMore) {
                    $("#clan-chat-status").text("No older messages.");
                }
            }
        });
        $(".modal-clans-close.close").on("click", (e) => {
            const modal = $(e.currentTarget).closest(".modal");
            if (modal.attr("id") === "modal-clan-main") {
                this.mainModal.hide();
            } else if (modal.attr("id") === "modal-clan-page") {
                this.clanPageModal.hide();
            } else if (modal.attr("id") === "modal-clan-leaderboard") {
                this.leaderboardModal.hide();
            }
        });
    }

    loadAvailableIcons() {
        const items = this.account.items || [];
        const defaultUnlocks = UnlockDefs.unlock_default.unlocks;
        this.availableIcons = [];
        for (const type of defaultUnlocks) {
            const def = GameObjectDefs[type] as EmoteDef | undefined;
            if (def && def.type === "emote") {
                this.availableIcons.push(type);
            }
        }
        for (const item of items) {
            const def = GameObjectDefs[item.type] as EmoteDef | undefined;
            if (def && def.type === "emote" && !this.availableIcons.includes(item.type)) {
                this.availableIcons.push(item.type);
            }
        }
    }

    selectIcon(icon: string) {
        this.selectedIcon = icon;
        $(".clan-icon-option").removeClass("selected");
        $(`.clan-icon-option[data-icon="${icon}"]`).addClass("selected");
        $("#clan-create-icon-preview").css(
            "background-image",
            `url(${getClanIconUrl(icon)})`,
        );
    }

    showMainModal() {
        this.loadMyClan();
        this.loadAvailableIcons();
        this.resetDefaults();
        this.loadClanList(1);
        this.mainModal.show(true);
    }

    showIconSelector() {
        const iconContainer = $("#clan-icon-selector");
        iconContainer.empty();
        for (const icon of this.availableIcons) {
            const iconUrl = getClanIconUrl(icon);
            const div = $("<div/>", {
                class: `clan-icon-option${icon === this.selectedIcon ? " selected" : ""}`,
                "data-icon": icon,
            }).css("background-image", `url(${iconUrl})`);
            iconContainer.append(div);
        }
        this.iconModal.show(true);
    }

    resetDefaults() {
        this.selectedIcon = "emote_surviv";
        $("#clan-create-name-input").val("");
        $("#clan-create-tag-color-input").val("#ffffff");
        $("#clan-create-tag-color-input-2").val("#ffffff");
        $('input[name="clan-create-color-mode"][value="solid"]').prop("checked", true);
        $("#clan-create-tag-color-input-2").hide();
        $("#clan-create-icon-preview").css(
            "background-image",
            `url(${getClanIconUrl(this.selectedIcon)})`,
        );
        $("#clan-create-warning").hide();
    }

    showClanPage(clanId: string, season: number = ClanConstants.CurrentSeason) {
        this.viewingClanId = clanId;
        this.clanPageTab = "details";
        this.resetClanMessages();
        $("#clan-chat-section").hide();
        $("#clan-detail-season").val(String(season));
        this.setClanPageTab("details");
        this.loadClanDetail(clanId, season);
        this.mainModal.hide();
        this.clanPageModal.show(true);
    }

    setClanPageTab(tab: "details" | "settings" | "requests") {
        this.clanPageTab = tab;
        $("#btn-clan-page-details-tab").toggleClass("active", tab === "details");
        $("#btn-clan-page-settings-tab").toggleClass("active", tab === "settings");
        $("#btn-clan-page-requests-tab").toggleClass("active", tab === "requests");
        $("#clan-war-column").toggle(tab === "details");
        $("#clan-page-detail").toggle(tab === "details");
        $("#clan-settings-section").toggle(tab === "settings");
        $("#clan-requests-section").toggle(tab === "requests");
        const showChat =
            tab === "details" &&
            !!this.viewingClan &&
            this.canUseClanChat(this.viewingClan);
        $("#clan-chat-section").toggle(showChat);
        this.clanPageModal.selector
            .attr("data-clan-tab", tab)
            .toggleClass("clan-page-has-chat", showChat);
    }

    showLeaderboard() {
        this.renderSeasonSelects();
        $("#clan-leaderboard-type").val("cgp");
        $("#clan-leaderboard-game-mode").val(ALL_GAME_MODE_STATUS);
        $("#clan-leaderboard-season").val(String(ClanConstants.CurrentSeason));
        this.updateLeaderboardModeVisibility();
        this.loadLeaderboard("competitive");
        this.leaderboardModal.show(true);
        this.requestLeaderboardAd();
    }

    requestLeaderboardAd() {
        const ads = $(
            "#clan-leaderboard-ad .adsbygoogle, #clan-leaderboard-ad-secondary .adsbygoogle",
        ).filter((_, element) => !$(element).data("ad-loaded"));
        if (!ads.length) return;

        window.setTimeout(() => {
            try {
                const adsWindow = window as unknown as {
                    adsbygoogle?: Array<Record<string, never>>;
                };
                adsWindow.adsbygoogle = adsWindow.adsbygoogle || [];
                ads.each((_, element) => {
                    adsWindow.adsbygoogle!.push({});
                    $(element).data("ad-loaded", true);
                });
            } catch (err) {
                console.warn("Failed to request clan leaderboard ad", err);
            }
        }, 0);
    }

    renderSeasonSelects() {
        const fillSelect = (select: JQuery<HTMLElement>) => {
            select.empty();
            for (let season = ClanConstants.CurrentSeason; season >= 1; season--) {
                select.append(
                    $("<option/>", {
                        value: String(season),
                        text:
                            season === ClanConstants.CurrentSeason
                                ? `Season ${season} (Current)`
                                : `Season ${season}`,
                    }),
                );
            }
        };
        fillSelect($("#clan-leaderboard-season"));
        fillSelect($("#clan-detail-season"));
    }

    updateLeaderboardModeVisibility() {
        $("#clan-leaderboard-game-mode").toggle(
            !["cgp", "competitive"].includes(this.getSelectedLeaderboardType()),
        );
    }

    getSelectedLeaderboardType(): ClanLeaderboardType {
        const value = $("#clan-leaderboard-type").val();
        return value === "competitive" || value === "kills" || value === "wins"
            ? value
            : "cgp";
    }

    getSelectedLeaderboardGameMode(): GameModeStatusType | typeof ALL_GAME_MODE_STATUS {
        const value = $("#clan-leaderboard-game-mode").val();
        if (value === ALL_GAME_MODE_STATUS) {
            return ALL_GAME_MODE_STATUS;
        }
        return value === GameModeStatus.BattleRoyale
            ? GameModeStatus.BattleRoyale
            : GameModeStatus.Deathmatch;
    }

    getSelectedLeaderboardSeason() {
        const season = Number($("#clan-leaderboard-season").val());
        return Number.isInteger(season) && season >= 1
            ? season
            : ClanConstants.CurrentSeason;
    }

    getSelectedClanDetailSeason() {
        const season = Number($("#clan-detail-season").val());
        return Number.isInteger(season) && season >= 1
            ? season
            : ClanConstants.CurrentSeason;
    }

    showError(message: string) {
        alert(message);
    }

    loadMyClan() {
        clanRequest<GetMyClanResponse>("/api/clan/my_clan", {}, (err, res) => {
            if (err || !res?.success) {
                console.error("Failed to load clan data");
                this.stopMentionPolling();
                return;
            }

            this.publicGames = res.games ?? 100;
            this.currentClan = res.clan;
            const notice = res.clan?.activity?.notice;
            if (notice && this.lastWarning !== notice.id && !this.warning.isVisible()) {
                this.lastWarning = notice.id;
                const reason =
                    notice.label === "Pending deletion"
                        ? "Recover your clan within 78 active hours for 750 GP. Check Clan Activity for time remaining."
                        : notice.label === "Leaderboard suspended"
                          ? "CGP earning is paused. Reinstate your clan for 500 GP."
                          : notice.label === "Inactivity warning"
                            ? "Your clan missed the weekly 50 CGP minimum. A second consecutive miss suspends the clan."
                            : "Review your recent clan logs.";
                $("#clan-warning-message").text(
                    `${res.clan?.name} • ${notice.label}. ${reason}`,
                );
                this.warning.onHide(() => {
                    clanRequest("/api/clan/notice", { id: notice.id }, () => {});
                });
                this.warning.show(true);
            }
            this.cooldownUntil = res.cooldownUntil;
            if (this.currentClan) {
                this.startMentionPolling();
            } else {
                this.unreadMentionCount = 0;
                this.stopMentionPolling();
            }

            this.updateMainCard();
            this.updateMentionBadges();
        });
    }

    updateMainCard() {
        if (this.currentClan) {
            $("#clan-create-card").hide();
            $("#clan-my-card").show();
            $("#btn-clan-create-submit").hide();
            $("#btn-clan-my-clan").removeClass("disabled").css("opacity", "1");
            $("#clan-my-icon").css(
                "background-image",
                `url(${getClanIconUrl(this.currentClan.icon)})`,
            );
            $("#clan-my-name").text(this.currentClan.name);
            applyClanNameStyle($("#clan-my-name"), this.currentClan);
            $("#clan-my-members").text(
                `${this.currentClan.memberCount} / ${this.currentClan.maxMembers} Members`,
            );
            $("#clan-my-cgp").text(formatCgp(this.currentClan.totalCgp));
            $("#clan-my-war-cgp").text(
                `+${formatCgp(this.currentClan.clanWarCgp)} CGP from clan wars`,
            );
            $("#clan-my-kills").text(this.currentClan.totalKills.toLocaleString());
            $("#clan-my-wins").text(this.currentClan.totalWins.toLocaleString());
            const isOwner = this.currentClan.members?.some(
                (m) => m.slug === this.account.profile?.slug && m.isOwner,
            );

            if (isOwner) {
                $("#btn-clan-leave-main").hide();
                $("#btn-clan-delete-main").show();
            } else {
                $("#btn-clan-leave-main").show();
                $("#btn-clan-delete-main").hide();
            }
        } else {
            $("#clan-create-card").show();
            $("#clan-my-card").hide();
            $("#btn-clan-create-submit").show();
            $("#btn-clan-my-clan").addClass("disabled").css("opacity", "0.5");
        }
        this.updateCreateClanLockState();
        if (!this.clansLocked && this.cooldownUntil && this.cooldownUntil > Date.now()) {
            const remaining = formatTimeRemaining(this.cooldownUntil - Date.now());
            $("#clan-create-warning").text(`You can join a clan in ${remaining}`).show();
        }
    }

    updateCreateClanLockState() {
        const blocked =
            this.publicGames < 100 ||
            !!(this.cooldownUntil && this.cooldownUntil > Date.now());
        $("#btn-clan-create-submit")
            .css("pointer-events", blocked ? "none" : "")
            .css("opacity", blocked ? "0.5" : "");
        $("#btn-clan-create-submit")
            .toggleClass("clan-btn-disabled", this.clansLocked)
            .attr("title", this.clansLocked ? "Clan creation is locked right now." : "");
        if (this.clansLocked && !this.currentClan) {
            $("#clan-create-warning").text("Clan creation is locked.").show();
        } else if (!this.currentClan) {
            $("#clan-create-warning")
                .text(`${this.publicGames}/100 public games completed to create a clan`)
                .toggle(this.publicGames < 100);
        }
    }

    createClan() {
        if (this.publicGames < 100)
            return this.showError(`${this.publicGames}/100 public games completed`);
        const name = ($("#clan-create-name-input").val() as string).trim();
        const tagColor = makeClanTagColor(
            "#clan-create-tag-color-input",
            "#clan-create-tag-color-input-2",
            "clan-create-color-mode",
        );
        const region = $("#clan-create-region-select").val() as ClanRegion;
        const font = $("#clan-create-font-select").val() as ClanFont;
        const bold = $("#clan-create-bold-toggle").prop("checked");
        const discordInviteUrl = (
            ($("#clan-create-discord-input").val() as string) || ""
        ).trim();

        if (this.currentClan) {
            $("#clan-create-warning")
                .text("You must leave your current clan first.")
                .show();
            return;
        }

        if (this.clansLocked) {
            $("#clan-create-warning").text("Clan creation is locked.").show();
            return;
        }

        if (this.cooldownUntil && this.cooldownUntil > Date.now()) {
            $("#clan-create-warning")
                .text(
                    `You must wait ${formatTimeRemaining(this.cooldownUntil - Date.now())} before creating a clan.`,
                )
                .show();
            return;
        }

        if (name.length < ClanConstants.NameMinLen) {
            $("#clan-create-warning")
                .text(
                    `Clan name must be at least ${ClanConstants.NameMinLen} characters.`,
                )
                .show();
            return;
        }

        if (name.length > ClanConstants.NameMaxLen) {
            $("#clan-create-warning")
                .text(`Clan name must be at most ${ClanConstants.NameMaxLen} characters.`)
                .show();
            return;
        }

        clanRequest<CreateClanResponse>(
            "/api/clan/create",
            {
                name,
                icon: this.selectedIcon,
                tagColor,
                region,
                font,
                bold,
                discordInviteUrl,
            },
            (err, res) => {
                if (err) {
                    $("#clan-create-warning")
                        .text("Server error. Please try again.")
                        .show();
                    return;
                }

                if (!res?.success) {
                    const errorMessages: Record<string, string> = {
                        games_required: "More public games are required.",

                        name_taken: "This clan name is already taken.",
                        invalid_name: "Invalid clan name.",
                        invalid_discord_url:
                            "Discord invite must be a discord.gg or discord.com/invite link.",
                        invalid_region: "Select a valid game region.",
                        already_in_clan: "You are already in a clan.",
                        clan_joins_locked: "Clan creation is locked.",
                        cooldown_active: "Wait 72 hours after leaving a clan.",
                        server_error: "Server error. Please try again.",
                    };
                    $("#clan-create-warning")
                        .text(errorMessages[res?.error || "server_error"])
                        .show();
                    return;
                }

                this.mainModal.hide();
                this.loadMyClan();
                if (res.clan) {
                    this.showClanPage(res.clan.id);
                }
            },
        );
    }

    cancelClanSearch() {
        if (this.clanSearchTimer !== null) {
            clearTimeout(this.clanSearchTimer);
            this.clanSearchTimer = null;
        }
        this.clanListRequestId++;
        this.clanListRequest?.abort();
        this.clanListRequest = null;
        $("#clan-list-container").attr("aria-busy", "false");
        $("#clan-search-status").text("");
    }

    scheduleClanSearch() {
        this.cancelClanSearch();
        $("#clan-list-container").attr("aria-busy", "true");
        $("#clan-search-status").text("Searching clans...");
        this.clanSearchTimer = setTimeout(() => {
            this.clanSearchTimer = null;
            this.loadClanList(1);
        }, 300);
    }

    loadClanList(page: number) {
        this.cancelClanSearch();
        const requestId = this.clanListRequestId;
        const search = (($("#clan-search-input").val() as string) || "").trim();
        const region = ($("#clan-region-filter").val() as ClanRegion | "") || undefined;
        $("#clan-list-container").attr("aria-busy", "true");
        $("#clan-search-status").text(search ? "Searching clans..." : "Loading clans...");

        this.clanListRequest = clanRequest<ListClansResponse>(
            "/api/clan/list",
            {
                page,
                limit: 20,
                search: search || undefined,
                region,
            },
            (err, res) => {
                if (requestId !== this.clanListRequestId) return;
                this.clanListRequest = null;
                $("#clan-list-container").attr("aria-busy", "false");
                if (err || !res) {
                    $("#clan-search-status").text("Couldn't load clans. Try again.");
                    $("#clan-list-container").empty();
                    return;
                }

                this.clansLocked = res.clansLocked;
                this.updateClanJoinLockNotice();
                this.updateCreateClanLockState();
                this.renderClanList(res.clans, res.page, res.totalPages);
                $("#clan-search-status").text(
                    `${res.totalCount} ${search ? "matching " : ""}clan${res.totalCount === 1 ? "" : "s"}`,
                );
            },
        );
    }

    updateClanJoinLockNotice() {
        $("#clan-join-lock-notice").toggle(this.clansLocked);
    }

    renderClanList(clans: ClanInfo[], page: number, totalPages: number) {
        const container = $("#clan-list-container");
        container.empty();

        if (clans.length === 0) {
            container.append(
                $("<div/>", {
                    class: "clan-list-empty",
                    text: "No clans found.",
                }),
            );
            return;
        }

        container.append(
            $("<div/>", { class: "clan-list-header-row" }).append(
                $("<div/>"),
                $("<div/>", { text: "Clan" }),
                $("<div/>"),
            ),
        );

        for (const clan of clans) {
            const isFull = clan.memberCount >= clan.maxMembers;
            const item = $("<div/>", {
                class: "clan-list-item",
            });

            item.append(
                $("<div/>", {
                    class: "clan-list-icon",
                }).css("background-image", `url(${getClanIconUrl(clan.icon)})`),
            );

            item.append(
                $("<div/>", {
                    class: "clan-list-info",
                }).append(
                    $("<div/>", { class: "clan-list-name-row" }).append(
                        applyClanNameStyle(
                            $("<div/>", {
                                class: "clan-list-name",
                                text: clan.name,
                                title: clan.name,
                            }),
                            clan,
                        ),
                        createClanRegionBadge(clan.region),
                    ),
                    $("<div/>", {
                        class: "clan-list-members",
                        text: `${clan.memberCount}/${clan.maxMembers} members`,
                    }),
                ),
            );

            item.append(
                $("<div/>", { class: "clan-list-stats" }).append(
                    $("<div/>", { class: "clan-list-stat clan-list-stat-main" }).append(
                        $("<span/>", { text: "CGP" }),
                        $("<strong/>", { text: formatCgp(clan.totalCgp) }),
                    ),
                    $("<div/>", { class: "clan-list-stat" }).append(
                        $("<span/>", { text: "Kills" }),
                        $("<strong/>", { text: clan.totalKills.toLocaleString() }),
                    ),
                    $("<div/>", { class: "clan-list-stat" }).append(
                        $("<span/>", { text: "Wins" }),
                        $("<strong/>", { text: clan.totalWins.toLocaleString() }),
                    ),
                ),
            );

            if (this.currentClan?.id === clan.id) {
                item.append(
                    $("<div/>", {
                        class: "clan-list-status clan-list-status-joined",
                        text: "JOINED",
                    }),
                );
            } else if (isFull) {
                item.append(
                    $("<div/>", {
                        class: "clan-list-status",
                        text: "FULL",
                    }),
                );
            } else if (!this.currentClan) {
                const isJoinLocked =
                    (this.clansLocked ||
                        this.publicGames < 50 ||
                        !!(this.cooldownUntil && this.cooldownUntil > Date.now())) &&
                    !clan.requestPending;
                const joinBtn = $("<div/>", {
                    class: `clan-btn ${
                        clan.requestPending
                            ? "clan-btn-grey"
                            : isJoinLocked
                              ? "clan-btn-grey clan-btn-disabled"
                              : "clan-btn-teal"
                    } clan-btn-small`,
                    title: isJoinLocked
                        ? this.publicGames < 50
                            ? `${this.publicGames}/50 public games completed`
                            : "Clan joining is currently locked."
                        : undefined,
                    text: clan.requestPending
                        ? "Cancel"
                        : clan.isLocked
                          ? "Request"
                          : "Join",
                }).on("click", (e) => {
                    e.stopPropagation();
                    if (isJoinLocked) return;
                    if (clan.requestPending) {
                        this.cancelJoinRequest(clan.id);
                    } else if (clan.isLocked) {
                        this.requestJoinClan(clan.id);
                    } else {
                        this.joinClan(clan.id);
                    }
                });
                item.append(joinBtn);
            }

            item.on("click", () => {
                this.showClanPage(clan.id);
            });

            container.append(item);
        }

        if (totalPages > 1) {
            const pagination = $("<div/>", { class: "clan-pagination" });
            if (page > 1) {
                pagination.append(
                    $("<div/>", {
                        class: "clan-btn clan-btn-grey clan-btn-small",
                        text: "Previous",
                    }).on("click", () => this.loadClanList(page - 1)),
                );
            }
            pagination.append(
                $("<span/>", {
                    class: "clan-pagination-info",
                    text: `Page ${page} of ${totalPages}`,
                }),
            );
            if (page < totalPages) {
                pagination.append(
                    $("<div/>", {
                        class: "clan-btn clan-btn-grey clan-btn-small",
                        text: "Next",
                    }).on("click", () => this.loadClanList(page + 1)),
                );
            }
            container.append(pagination);
        }
    }

    joinClan(clanId: string) {
        if (this.publicGames < 50)
            return this.showError(`${this.publicGames}/50 public games completed`);
        if (this.currentClan) {
            this.showError("You must leave your current clan first.");
            return;
        }

        if (this.cooldownUntil && this.cooldownUntil > Date.now()) {
            this.showError(
                `You must wait ${formatTimeRemaining(this.cooldownUntil - Date.now())} before joining a clan.`,
            );
            return;
        }

        clanRequest<JoinClanResponse>("/api/clan/join", { clanId }, (err, res) => {
            if (err) {
                this.showError("Server error. Please try again.");
                return;
            }

            if (!res?.success) {
                const errorMessages: Record<string, string> = {
                    games_required: "More public games are required.",

                    clan_not_found: "Clan not found.",
                    clan_full: "This clan is full.",
                    clan_locked: "This clan is locked. Send a request to join.",
                    clan_joins_locked:
                        "All clans are locked. You can leave your clan, but you cannot join back until they are unlocked.",
                    already_in_clan: "You are already in a clan.",
                    cooldown_active: "You must wait before joining a new clan.",
                    server_error: "Server error. Please try again.",
                };
                this.showError(errorMessages[res?.error || "server_error"]);
                return;
            }

            this.mainModal.hide();
            this.clanPageModal.hide();
            this.loadMyClan();
            this.showClanPage(clanId);
        });
    }

    requestJoinClan(clanId: string) {
        if (this.publicGames < 50)
            return this.showError(`${this.publicGames}/50 public games completed`);
        if (this.currentClan) {
            this.showError("You must leave your current clan first.");
            return;
        }

        if (this.cooldownUntil && this.cooldownUntil > Date.now()) {
            this.showError(
                `You must wait ${formatTimeRemaining(this.cooldownUntil - Date.now())} before joining a clan.`,
            );
            return;
        }

        clanRequest<RequestJoinClanResponse>(
            "/api/clan/request_join",
            { clanId },
            (err, res) => {
                if (err) {
                    this.showError("Server error. Please try again.");
                    return;
                }

                if (!res?.success) {
                    const errorMessages: Record<string, string> = {
                        games_required: "More public games are required.",

                        clan_not_found: "Clan not found.",
                        clan_full: "This clan is full.",
                        clan_joins_locked:
                            "All clans are locked. You can leave your clan, but you cannot join back until they are unlocked.",
                        already_in_clan: "You are already in a clan.",
                        already_requested: "You already requested to join this clan.",
                        cooldown_active: "You must wait before joining a new clan.",
                        server_error: "Server error. Please try again.",
                    };
                    this.showError(errorMessages[res?.error || "server_error"]);
                    return;
                }

                this.loadClanList(1);
                if (this.viewingClanId === clanId) {
                    this.loadClanDetail(clanId, this.getSelectedClanDetailSeason());
                }
            },
        );
    }

    cancelJoinRequest(clanId: string) {
        clanRequest<CancelClanJoinRequestResponse>(
            "/api/clan/cancel_request",
            { clanId },
            (err, res) => {
                if (err || !res) {
                    this.showError("Server error. Please try again.");
                    return;
                }

                if (!res.success) {
                    const errorMessages: Record<string, string> = {
                        games_required: "More public games are required.",

                        request_not_found: "This request no longer exists.",
                        server_error: "Server error. Please try again.",
                    };
                    this.showError(errorMessages[res.error || "server_error"]);
                    return;
                }

                this.loadClanList(1);
                if (this.viewingClanId === clanId) {
                    this.loadClanDetail(clanId, this.getSelectedClanDetailSeason());
                }
            },
        );
    }

    respondToJoinRequest(requestId: string, action: "accept" | "decline") {
        clanRequest<RespondClanJoinRequestResponse>(
            "/api/clan/respond_request",
            { requestId, action },
            (err, res) => {
                if (err || !res) {
                    this.showError("Server error. Please try again.");
                    return;
                }

                if (!res.success) {
                    const errorMessages: Record<string, string> = {
                        games_required: "More public games are required.",

                        not_allowed: "Only the clan owner or admins can manage requests.",
                        request_not_found: "This request no longer exists.",
                        clan_full: "This clan is full.",
                        already_in_clan: "This player is already in a clan.",
                        server_error: "Server error. Please try again.",
                    };
                    this.showError(errorMessages[res.error || "server_error"]);
                    return;
                }

                this.loadMyClan();
                if (this.viewingClanId) {
                    this.loadClanDetail(
                        this.viewingClanId,
                        this.getSelectedClanDetailSeason(),
                    );
                }
            },
        );
    }

    loadClanDetail(clanId: string, season: number = ClanConstants.CurrentSeason) {
        clanRequest<{ success: boolean; clan?: ClanDetail }>(
            "/api/clan/get",
            { clanId, season },
            (err, res) => {
                if (err || !res?.success || !res.clan) {
                    this.showError("Failed to load clan details.");
                    return;
                }

                this.viewingClan = res.clan;
                $("#clan-detail-season").val(String(res.clan.season));
                this.renderClanDetail(res.clan);
                this.renderClanRequests(res.clan);
                this.resetClanMessages();
                if (this.canUseClanChat(res.clan)) {
                    this.loadClanMessages(false);
                    this.startClanMessagePolling();
                } else {
                    this.stopClanMessagePolling();
                }
                this.setClanPageTab(this.clanPageTab);
            },
        );
    }

    isCurrentUserClanMember(clan: ClanDetail) {
        return (
            !!this.account.profile?.slug &&
            clan.members.some((m) => m.slug === this.account.profile.slug)
        );
    }

    canUseClanChat(clan: ClanDetail) {
        return (
            this.isCurrentUserClanMember(clan) ||
            (!!this.currentClan && this.currentClan.id === clan.id)
        );
    }

    getCurrentUserId() {
        if (!this.account.profile?.slug) return null;
        const clan =
            this.viewingClan &&
            this.currentClan &&
            this.viewingClan.id === this.currentClan.id
                ? this.currentClan
                : this.viewingClan || this.currentClan;
        if (!clan) return null;
        return (
            clan.members.find((member) => member.slug === this.account.profile.slug)
                ?.odUserId || null
        );
    }

    getMentionSeenStorageKey(clanId: string) {
        const userKey = this.account.profile?.slug || "guest";
        return `clanMentionSeen:v2:${userKey}:${clanId}`;
    }

    getMentionSeenAt(clanId: string) {
        return Number(localStorage.getItem(this.getMentionSeenStorageKey(clanId)) || 0);
    }

    setMentionSeenAt(clanId: string, timestamp: number) {
        localStorage.setItem(this.getMentionSeenStorageKey(clanId), String(timestamp));
    }

    startMentionPolling() {
        this.stopMentionPolling();
        this.loadMentionNotifications();
        this.scheduleMentionPoll();
    }

    scheduleMentionPoll() {
        if (this.clanMentionPollTimer) {
            clearTimeout(this.clanMentionPollTimer);
        }
        this.clanMentionPollTimer = setTimeout(() => {
            this.loadMentionNotifications();
        }, 60000);
    }

    stopMentionPolling() {
        if (this.clanMentionPollTimer) {
            clearTimeout(this.clanMentionPollTimer);
            this.clanMentionPollTimer = null;
        }
        this.clanMentionPolling = false;
    }

    loadMentionNotifications(force = false) {
        if (
            !this.currentClan ||
            this.clanPageModal.isVisible() ||
            this.clanMentionPolling ||
            (!force && !this.isHomeScreenActive())
        ) {
            if (this.clanMentionPollTimer) {
                this.scheduleMentionPoll();
            }
            return;
        }

        const clanId = this.currentClan.id;
        const after = this.getMentionSeenAt(clanId) || undefined;
        const markExistingSeen = !after;
        this.clanMentionPolling = true;
        clanRequest<GetClanMessagesResponse>(
            "/api/clan/messages",
            { clanId, limit: 40, after },
            (err, res) => {
                this.clanMentionPolling = false;
                if (this.clanMentionPollTimer) {
                    this.scheduleMentionPoll();
                }
                if (
                    err ||
                    !res?.success ||
                    !this.currentClan ||
                    this.currentClan.id !== clanId
                ) {
                    return;
                }
                this.updateUnreadMentionsFromMessages(res.messages, markExistingSeen);
            },
        );
    }

    updateUnreadMentionsFromMessages(messages: ClanMessage[], markSeen: boolean) {
        const clan = this.currentClan || this.viewingClan;
        if (!clan) return;

        const seenAt = this.getMentionSeenAt(clan.id);
        const currentUserId = this.getCurrentUserId();
        const mentionCount = messages.filter(
            (message) =>
                message.createdAt > seenAt &&
                message.senderId !== currentUserId &&
                this.isMessageMentioningCurrentUser(message),
        ).length;

        this.unreadMentionCount = markSeen ? 0 : this.unreadMentionCount + mentionCount;
        if (markSeen && messages.length === 0 && !seenAt) {
            this.setMentionSeenAt(clan.id, 1);
        } else if (messages.length > 0) {
            this.setMentionSeenAt(clan.id, Math.max(...messages.map((m) => m.createdAt)));
        }
        this.updateMentionBadges();
    }

    updateMentionBadges() {
        const count = this.unreadMentionCount;
        const label = count > 99 ? "99+" : String(count);
        for (const target of [$("#btn-clans"), $("#btn-clan-my-clan")]) {
            let badge = target.find(".clan-mention-badge");
            if (!badge.length) {
                badge = $("<span/>", { class: "clan-mention-badge" });
                target.append(badge);
            }
            badge.text(label).toggle(count > 0);
        }
    }

    isMessageMentioningCurrentUser(message: ClanMessage) {
        if (message.type !== "user" || !this.account.profile?.slug) return false;
        const clan =
            this.viewingClan &&
            this.currentClan &&
            this.viewingClan.id === this.currentClan.id
                ? this.currentClan
                : this.viewingClan || this.currentClan;
        const currentMember = clan?.members.find(
            (member) => member.slug === this.account.profile.slug,
        );
        if (!currentMember) return false;

        const mentions = this.getMessageMentions(message.message);
        return mentions.some((mention) =>
            this.isMentionForMember(mention, currentMember),
        );
    }

    isMentionForMember(mention: string, member: ClanMember) {
        const normalizedMention = normalizeMentionValue(mention);
        return (
            normalizedMention === normalizeMentionValue(member.username) ||
            normalizedMention === normalizeMentionValue(member.slug)
        );
    }

    getMessageMentions(message: string) {
        const matches = message.match(/@[\w.-]+/g) || [];
        return matches.map((mention) => mention.slice(1));
    }

    getCurrentClanMember(clan: ClanDetail | null = this.viewingClan) {
        if (!clan || !this.account.profile?.slug) return null;
        const candidates = [clan, this.currentClan]
            .filter(
                (candidate): candidate is ClanDetail =>
                    !!candidate && candidate.id === clan.id,
            )
            .map(
                (candidate) =>
                    candidate.members.find(
                        (member) => member.slug === this.account.profile!.slug,
                    ) || null,
            )
            .filter((member): member is ClanMember => !!member);

        return candidates.reduce<ClanMember | null>((best, member) => {
            if (!best) return member;
            return getClanRoleRank(getEffectiveClanRole(member)) >
                getClanRoleRank(getEffectiveClanRole(best))
                ? member
                : best;
        }, null);
    }

    canDeleteClanMessage(message: ClanMessage) {
        if (this.isOwnClanMessage(message)) return true;
        const currentMember = this.getCurrentClanMember();
        if (!currentMember) return false;
        const role = getEffectiveClanRole(currentMember);
        return role === "owner" || role === "admin" || role === "mod";
    }

    getMessageSenderMember(message: ClanMessage) {
        const clans = [this.viewingClan, this.currentClan].filter(
            (clan): clan is ClanDetail => !!clan && clan.id === message.clanId,
        );
        for (const clan of clans) {
            const member = clan.members.find(
                (candidate) => candidate.odUserId === message.senderId,
            );
            if (member) return member;
        }
        return null;
    }

    renderClanRoleBadge(role: EffectiveClanRole) {
        if (role === "member") return $();
        const label = role === "owner" ? "Owner" : role === "admin" ? "Admin" : "Mod";
        return $("<span/>", {
            class: `clan-role-badge clan-role-badge-${role}`,
            text: label,
            title: getClanRoleTitle(role),
            "aria-label": label,
        });
    }

    renderClanBotBadge() {
        return $("<span/>", {
            class: "clan-role-badge clan-role-badge-bot",
            text: "BOT",
            title: "Automated clan system message.",
            "aria-label": "BOT",
        });
    }

    renderClanDetail(clan: ClanDetail) {
        $("#clan-detail-icon").css(
            "background-image",
            `url(${getClanIconUrl(clan.icon)})`,
        );
        $("#btn-clan-edit-icon").css(
            "background-image",
            `url(${getClanIconUrl(clan.icon)})`,
        );
        $("#clan-detail-season-label").text(
            clan.isCurrentSeason ? "Current Season" : `Season ${clan.season} History`,
        );
        $("#clan-detail-name").text(clan.name);
        applyClanNameStyle($("#clan-detail-name"), clan);
        $("#clan-detail-members-count").text(
            `${clan.memberCount} / ${clan.maxMembers} Members`,
        );
        $("#clan-members-count").text(`${clan.memberCount} / ${clan.maxMembers}`);
        const owner = clan.members?.find((m) => m.isOwner)?.username || "Unknown";
        $("#clan-detail-owner").text(`Owner: ${owner}`);
        $("#clan-detail-region").text(`Region: ${getClanRegionLabel(clan.region)}`);
        const createdDate = new Date(clan.createdAt).toLocaleDateString();
        $("#clan-detail-created").text(`Created: ${createdDate}`);
        $("#clan-detail-lock-status").text(clan.isLocked ? "Locked" : "Open");
        const currentMember = this.getCurrentClanMember(clan);
        const currentRole = currentMember
            ? getEffectiveClanRole(currentMember)
            : "member";
        const isOwner = clan.isCurrentSeason && currentRole === "owner";
        const canManage = clan.isCurrentSeason && canManageClan(currentRole);
        if (clan.discordInviteUrl) {
            $("#clan-detail-discord-row").css("display", "flex");
        } else {
            $("#clan-detail-discord-row").hide();
        }
        if (clan.discordInviteUrl) {
            $("#clan-detail-discord-link")
                .attr("href", clan.discordInviteUrl)
                .css("display", "flex");
        } else {
            $("#clan-detail-discord-link").hide().attr("href", "#");
        }
        $("#clan-edit-name-input").val(clan.name);
        $("#clan-font-select").val(clan.font);
        this.updateFontSelectStyle("#clan-font-select");
        $("#clan-bold-toggle").prop("checked", clan.bold);
        $("#clan-region-select").val(clan.region);
        this.updateSettingsNameInputStyle();
        $("#clan-edit-discord-input").val(clan.discordInviteUrl || "");
        $("#clan-lock-toggle").prop("checked", clan.isLocked);
        $("#clan-detail-cgp").text(formatCgp(clan.totalCgp));
        $("#clan-detail-war-cgp").text(`+${formatCgp(clan.clanWarCgp)} from clan wars`);
        $("#clan-detail-kills").text(clan.totalKills.toLocaleString());
        $("#clan-detail-wins").text(clan.totalWins.toLocaleString());
        $("#clan-detail-wars").text(clan.clanWarsPlayed.toLocaleString());
        $("#clan-detail-kill-placement").text("N/A");
        $("#clan-detail-win-placement").text("N/A");
        this.renderActivity(clan);
        this.renderClanWarHistory(clan);
        const membersContainer = $("#clan-members-list");
        membersContainer.empty();

        const isMember = !!currentMember;
        if (canManage) {
            $("#btn-clan-edit-icon").show();
            $("#clan-tag-color-input").show();
            const [start, end] = getClanTagColors(clan.tagColor);
            const hasGradient = clan.tagColor.includes(",");
            $("#clan-tag-color-input").val(start);
            $("#clan-tag-color-input-2").val(end).toggle(hasGradient);
            $(
                `input[name="clan-color-mode"][value="${
                    hasGradient ? "gradient" : "solid"
                }"]`,
            ).prop("checked", true);
            $("#clan-lock-control").show();
            $("#btn-clan-page-settings-tab").show();
        } else {
            $("#btn-clan-edit-icon").hide();
            $("#clan-tag-color-input").hide();
            $("#clan-tag-color-input-2").hide();
            $("#clan-lock-control").hide();
            $("#btn-clan-page-settings-tab").hide();
            if (this.clanPageTab === "settings") {
                this.clanPageTab = "details";
            }
        }
        $("#btn-clan-page-requests-tab").toggle(canManage);
        if (!canManage && this.clanPageTab === "requests") {
            this.clanPageTab = "details";
        }
        if (!clan.isCurrentSeason && clan.members.length === 0) {
            membersContainer.append(
                $("<div/>", {
                    class: "clan-members-empty",
                    text: `This clan has no history for Season ${clan.season}.`,
                }),
            );
        }

        for (const member of clan.members) {
            const item = $("<div/>", { class: "clan-member-item" });
            const memberRole = getEffectiveClanRole(member);

            const iconDiv = $("<div/>", {
                class: "clan-member-icon",
            }).css("background-image", `url(${getClanIconUrl(member.playerIcon)})`);

            if (member.isOwner) {
                iconDiv.append(
                    $("<div/>", {
                        class: "clan-member-crown",
                        title: getClanRoleTitle("owner"),
                    }),
                );
            } else if (memberRole === "admin" || memberRole === "mod") {
                iconDiv.append(this.renderClanRoleBadge(memberRole));
            }

            item.append(iconDiv);

            item.append(
                $("<div/>", {
                    class: "clan-member-info",
                }).append(
                    $("<div/>", {
                        class: `clan-member-name ${memberRole}`,
                    }).append(
                        $("<span/>", { text: member.username }),
                        this.renderClanRoleBadge(memberRole),
                    ),
                    $("<div/>", {
                        class: "clan-member-stats",
                        text: `Kills: ${member.statsAfterJoin.kills} | Wins: ${member.statsAfterJoin.wins} | CGP: ${formatCgp(member.statsAfterJoin.cgp ?? 0)}`,
                    }),
                ),
            );
            if (
                clan.isCurrentSeason &&
                currentMember &&
                member.odUserId !== currentMember.odUserId &&
                !member.isOwner
            ) {
                const controls = $("<div/>", { class: "clan-member-controls" });

                if (isOwner) {
                    controls.append(
                        $("<div/>", {
                            class: "clan-btn-small clan-btn-transfer",
                            text: "Transfer",
                            title: "Transfer ownership",
                        }).on("click", (e) => {
                            e.stopPropagation();
                            if (confirm(`Transfer ownership to ${member.username}?`)) {
                                this.transferOwnership(member.odUserId);
                            }
                        }),
                    );
                }

                const roleButtons: Array<{ role: ClanMemberRole; text: string }> = [
                    { role: "admin", text: "Admin" },
                    { role: "mod", text: "Mod" },
                    { role: "member", text: "Member" },
                ];

                for (const roleButton of roleButtons) {
                    if (
                        member.role === roleButton.role ||
                        !canSetClanMemberRole(currentRole, memberRole, roleButton.role)
                    ) {
                        continue;
                    }
                    controls.append(
                        $("<div/>", {
                            class: "clan-btn-small clan-btn-role",
                            text: roleButton.text,
                            title: `Set role to ${roleButton.text}`,
                        }).on("click", (e) => {
                            e.stopPropagation();
                            this.setMemberRole(member.odUserId, roleButton.role);
                        }),
                    );
                }

                if (canKickClanMember(currentRole, memberRole)) {
                    controls.append(
                        $("<div/>", {
                            class: "clan-btn-small clan-btn-kick",
                            text: "Kick",
                        }).on("click", (e) => {
                            e.stopPropagation();
                            if (confirm(`Kick ${member.username} from the clan?`)) {
                                this.kickMember(member.odUserId);
                            }
                        }),
                    );
                }

                if (controls.children().length > 0) {
                    item.append(controls);
                }
            }

            membersContainer.append(item);
        }
        if (clan.isCurrentSeason && isMember && !isOwner) {
            $("#clan-member-actions").show();
            $("#btn-clan-leave").show();
        } else {
            $("#clan-member-actions").hide();
            $("#btn-clan-leave").hide();
        }
        $("#btn-clan-delete").toggle(clan.isCurrentSeason && isOwner);
    }

    private showClanPayment(clan: ClanDetail, cost: number) {
        const dialog = document.querySelector<HTMLDialogElement>("#clan-payment");
        if (!dialog || dialog.open) return;
        const cancel = dialog.querySelector<HTMLButtonElement>(".fee-cancel")!;
        const close = dialog.querySelector<HTMLButtonElement>(".fee-close")!;
        const pay = dialog.querySelector<HTMLButtonElement>(".fee-pay")!;
        const message = dialog.querySelector<HTMLElement>("#clan-payment-message")!;
        const recovery = cost === 750;
        dialog.querySelector("h2")!.textContent = recovery
            ? "Recover clan"
            : "Reinstate clan";
        message.textContent = recovery
            ? `Spend 750 GP from your personal balance to save ${clan.name} from deletion and restore its leaderboard listing?`
            : `Spend 500 GP from your personal balance to return ${clan.name} to the leaderboard?`;
        pay.textContent = recovery ? "Yes, recover." : "Yes, reinstate.";
        cancel.textContent = "No, cancel.";
        pay.hidden = false;
        let pending = false;
        const setPending = (busy: boolean) => {
            pending = busy;
            pay.disabled = cancel.disabled = close.disabled = busy;
        };
        setPending(false);
        cancel.onclick = close.onclick = () => {
            if (!pending) dialog.close();
        };
        dialog.oncancel = (event) => {
            if (pending) event.preventDefault();
        };
        pay.onclick = () => {
            if (pending || !dialog.open || pay.hidden) return;
            setPending(true);
            pay.textContent = "Processing…";
            clanRequest<{ message: string }>(
                "/api/clan/restore",
                { clanId: clan.id, cost },
                (err, res) => {
                    setPending(false);
                    pay.hidden = true;
                    pay.onclick = null;
                    if (err || res?.message !== "Restored") {
                        message.textContent =
                            res?.message ??
                            "Could not confirm the payment. Check your balance and clan status.";
                        cancel.textContent = "Close";
                        cancel.focus();
                    } else {
                        dialog.close();
                    }
                    this.account.loadProfile();
                    this.loadMyClan();
                    if (
                        this.viewingClan?.id === clan.id &&
                        this.clanPageModal.isVisible()
                    )
                        this.loadClanDetail(clan.id);
                },
            );
        };
        dialog.showModal();
        cancel.focus();
    }

    renderActivity(clan: ClanDetail) {
        window.clearInterval(this.activityTimer);
        const a = clan.activity;
        const box = $("#clan-activity").empty().prop("hidden", !a);
        if (!a) return;
        const cost = a.deadline ? 750 : a.strikes >= 2 ? 500 : 0;
        const label = a.deadline
            ? "Pending deletion"
            : a.strikes >= 2
              ? "Suspended"
              : a.strikes
                ? "Warning"
                : a.grace
                  ? "Grace period"
                  : "Active";
        box.append(
            $("<div/>", { class: "clan-activity-heading" }).append(
                $("<strong/>", { text: "CLAN ACTIVITY" }),
                $("<strong/>")
                    .text(label)
                    .css(
                        "color",
                        a.deadline ? "#ff8079" : a.strikes ? "#ffcb62" : "#93dc88",
                    ),
            ),
        );
        for (const [title, score, limit] of [
            ["Weekly", a.weekly, 50],
            ["Last 30 days", a.monthly, 100],
        ] as const) {
            box.append(
                $("<div/>").text(`${title} · ${formatCgp(score)}/${limit} CGP`),
                $("<progress/>").attr({
                    max: limit,
                    value: Math.min(limit, score),
                    "aria-label": title,
                }),
            );
        }
        if (a.bank) box.append($("<div/>").text(`Carryover +${formatCgp(a.bank)} CGP`));
        const timer = $("<div/>", { class: "clan-activity-clock" }).appendTo(box);
        const end = Date.now() + (a.deadline || a.grace || a.reset);
        const tick = () => {
            const remaining = a.paused
                ? a.deadline || a.grace || a.reset
                : Math.max(0, end - Date.now());
            timer.text(
                `${a.paused ? "Paused · " : ""}${a.deadline ? "Deletion" : a.grace ? "Grace ends" : "Weekly reset"} in ${formatActivityCountdown(remaining)}`,
            );
            if (!remaining || !this.clanPageModal.isVisible())
                window.clearInterval(this.activityTimer);
        };
        tick();
        if (!a.paused) this.activityTimer = window.setInterval(tick, 1000);
        if (cost) {
            const action = cost === 750 ? "Recover clan" : "Reinstate clan";
            const btn = $("<button/>", {
                class: "clan-btn clan-btn-teal clan-btn-small",
                text: `${action} · ${cost} GP`,
            }).on("click", () => this.showClanPayment(clan, cost));
            box.append(btn);
        }
    }

    renderClanWarHistory(clan: ClanDetail) {
        const container = $("#clan-war-history-list");
        container.empty();

        if (!clan.clanWarHistory.length && !clan.logs?.length) {
            container.append(
                $("<div/>", {
                    class: "clan-war-empty",
                    text: "No clan activity recorded.",
                }),
            );
            return;
        }

        for (const war of [...clan.clanWarHistory, ...(clan.logs ?? [])].sort(
            (a, b) => b.createdAt - a.createdAt,
        )) {
            const createdAt = new Date(war.createdAt);
            const opponent =
                ("opponentClanName" in war && war.opponentClanName) || "Clan War";
            const date = createdAt.toLocaleDateString(undefined, {
                month: "numeric",
                day: "numeric",
                year: "numeric",
            });
            const time = createdAt.toLocaleTimeString(undefined, {
                hour: "numeric",
                minute: "2-digit",
            });
            if ("label" in war) {
                const resolved = war.resolved || /recovered|restored/i.test(war.label);
                container.append(
                    $("<div/>", { class: "clan-event" })
                        .css(
                            "border-left-color",
                            resolved
                                ? "#91cf67"
                                : war.label === "Pending deletion"
                                  ? "#f56c67"
                                  : "#ffbf52",
                        )
                        .append(
                            $("<strong/>").text(war.label),
                            $("<span/>").text(war.resolved ? "Resolved" : ""),
                            $("<time/>", {
                                class: "clan-war-date",
                                datetime: createdAt.toISOString(),
                                title: createdAt.toLocaleString(),
                                text: `${date} · ${time}`,
                            }),
                        ),
                );
                continue;
            }
            const awardedCgp = Number(war.cgpAwarded) || 0;
            const cgpLabel = `${awardedCgp > 0 ? "+" : ""}${formatCgp(awardedCgp)} CGP`;

            container.append(
                $("<div/>", { class: `clan-war-item ${war.result}` }).append(
                    $("<div/>", {
                        class: "clan-war-matchup",
                        title: `${clan.name} vs ${opponent}`,
                    }).append(
                        $("<strong/>", { class: "clan-war-team home", text: clan.name }),
                        $("<span/>", { class: "clan-war-versus", text: "vs" }),
                        $("<strong/>", { class: "clan-war-team away", text: opponent }),
                    ),
                    $("<div/>", {
                        class: `clan-war-result ${war.result}`,
                        text: war.result.toUpperCase(),
                    }),
                    $("<div/>", {
                        class: "clan-war-cgp",
                        text: cgpLabel,
                    }),
                    $("<time/>", {
                        class: "clan-war-date",
                        datetime: createdAt.toISOString(),
                        title: createdAt.toLocaleString(),
                        text: `${date} · ${time}`,
                    }),
                ),
            );
        }
    }

    renderClanRequests(clan: ClanDetail) {
        const requests = clan.joinRequests || [];
        $("#clan-requests-count").text(`${requests.length} pending`);
        const container = $("#clan-requests-list");
        container.empty();

        if (requests.length === 0) {
            container.append(
                $("<div/>", {
                    class: "clan-members-empty",
                    text: "No pending join requests.",
                }),
            );
            return;
        }

        for (const request of requests) {
            container.append(this.createClanRequestItem(request));
        }
    }

    createClanRequestItem(request: ClanJoinRequest) {
        const requestedDate = new Date(request.requestedAt).toLocaleDateString();
        const item = $("<div/>", { class: "clan-member-item clan-request-item" });

        item.append(
            $("<div/>", {
                class: "clan-member-icon",
            }).css("background-image", `url(${getClanIconUrl(request.playerIcon)})`),
        );

        item.append(
            $("<div/>", { class: "clan-member-info" }).append(
                $("<div/>", {
                    class: "clan-member-name",
                    text: request.username,
                }),
                $("<div/>", {
                    class: "clan-member-stats",
                    text: `Requested ${requestedDate}`,
                }),
            ),
        );

        const controls = $("<div/>", { class: "clan-member-controls" });
        controls.append(
            $("<div/>", {
                class: "clan-btn-small clan-btn-transfer",
                text: "Accept",
            }).on("click", (e) => {
                e.stopPropagation();
                this.respondToJoinRequest(request.id, "accept");
            }),
        );
        controls.append(
            $("<div/>", {
                class: "clan-btn-small clan-btn-kick",
                text: "Decline",
            }).on("click", (e) => {
                e.stopPropagation();
                this.respondToJoinRequest(request.id, "decline");
            }),
        );
        item.append(controls);

        return item;
    }

    resetClanMessages() {
        this.clanMessages = [];
        this.clanMessagesHasMore = false;
        this.clanMessagesLoading = false;
        this.clanMessagesPolling = false;
        this.replyingToMessage = null;
        this.editingMessage = null;
        $("#clan-chat-messages").empty();
        $("#clan-chat-input").val("");
        $("#clan-chat-status").text("");
        this.hideMessageActionsMenu();
        this.hideMentionSuggestions();
        this.renderClanChatComposeContext();
        this.updateClanChatCounter();
    }

    loadClanMessages(loadOlder: boolean) {
        if (!this.viewingClan || this.clanMessagesLoading) return;
        if (loadOlder && this.clanMessages.length === 0) return;

        const container = $("#clan-chat-messages");
        const oldScrollHeight = container.prop("scrollHeight") || 0;
        const before = loadOlder ? this.clanMessages[0]?.createdAt : undefined;
        const clanId = this.viewingClan.id;

        this.clanMessagesLoading = true;
        $("#clan-chat-status").text(loadOlder ? "Loading older messages..." : "");
        clanRequest<GetClanMessagesResponse>(
            "/api/clan/messages",
            {
                clanId,
                limit: 30,
                before,
            },
            (err, res) => {
                this.clanMessagesLoading = false;
                if (!this.viewingClan || this.viewingClan.id !== clanId) {
                    return;
                }
                if (err || !res?.success) {
                    $("#clan-chat-status").text("Failed to load chat.");
                    return;
                }

                this.clanMessagesHasMore = res.hasMore;
                if (loadOlder) {
                    this.clanMessages = [...res.messages, ...this.clanMessages];
                } else {
                    this.clanMessages = res.messages;
                }
                this.renderClanMessages();
                if (!loadOlder) {
                    this.updateUnreadMentionsFromMessages(this.clanMessages, true);
                }

                if (loadOlder) {
                    const newScrollHeight = container.prop("scrollHeight") || 0;
                    container.scrollTop(newScrollHeight - oldScrollHeight);
                    $("#clan-chat-status").text(
                        this.clanMessagesHasMore ? "" : "No older messages.",
                    );
                } else {
                    container.scrollTop(container.prop("scrollHeight") || 0);
                    $("#clan-chat-status").text(
                        this.clanMessages.length === 0 ? "No messages yet." : "",
                    );
                }
            },
        );
    }

    startClanMessagePolling() {
        this.stopClanMessagePolling();
        this.scheduleClanMessagePoll();
    }

    scheduleClanMessagePoll() {
        if (this.clanMessagesPollTimer) {
            clearTimeout(this.clanMessagesPollTimer);
        }
        this.clanMessagesPollTimer = setTimeout(() => {
            this.loadNewClanMessages();
        }, 4000);
    }

    stopClanMessagePolling() {
        if (this.clanMessagesPollTimer) {
            clearTimeout(this.clanMessagesPollTimer);
            this.clanMessagesPollTimer = null;
        }
        this.clanMessagesPolling = false;
    }

    clearClanMessageLongPress() {
        if (this.clanMessageLongPressTimer) {
            clearTimeout(this.clanMessageLongPressTimer);
            this.clanMessageLongPressTimer = null;
        }
    }

    loadNewClanMessages() {
        if (
            !this.viewingClan ||
            !this.clanPageModal.isVisible() ||
            this.clanMessagesPolling
        ) {
            if (this.clanMessagesPollTimer) {
                this.scheduleClanMessagePoll();
            }
            return;
        }

        const container = $("#clan-chat-messages");
        const clanId = this.viewingClan.id;
        const scrollBottom =
            (container.prop("scrollHeight") || 0) -
            (container.scrollTop() || 0) -
            container.outerHeight()!;
        const shouldStickToBottom = scrollBottom < 80;

        this.clanMessagesPolling = true;
        clanRequest<GetClanMessagesResponse>(
            "/api/clan/messages",
            {
                clanId,
                limit: 40,
            },
            (err, res) => {
                this.clanMessagesPolling = false;
                if (this.clanMessagesPollTimer) {
                    this.scheduleClanMessagePoll();
                }
                if (!this.viewingClan || this.viewingClan.id !== clanId) {
                    return;
                }
                if (err || !res?.success) {
                    return;
                }

                const messageRenderKey = this.getClanMessagesRenderKey();
                this.syncRecentClanMessages(res.messages);
                this.mergeClanMessages(res.messages);
                if (messageRenderKey === this.getClanMessagesRenderKey()) {
                    this.updateUnreadMentionsFromMessages(this.clanMessages, true);
                    $("#clan-chat-status").text("");
                    return;
                }

                this.renderClanMessages();
                this.updateUnreadMentionsFromMessages(this.clanMessages, true);
                if (shouldStickToBottom) {
                    container.scrollTop(container.prop("scrollHeight") || 0);
                }
                $("#clan-chat-status").text("");
            },
        );
    }

    getClanMessagesRenderKey() {
        return this.clanMessages
            .map((message) =>
                [
                    message.id,
                    message.message,
                    message.editedAt ?? "",
                    message.replyTo?.id ?? "",
                ].join(":"),
            )
            .join("|");
    }

    syncRecentClanMessages(messages: ClanMessage[]) {
        if (messages.length === 0) return;
        const oldestRecentMessage = messages[0];
        const recentMessageIds = new Set(messages.map((message) => message.id));
        this.clanMessages = this.clanMessages.filter(
            (message) =>
                message.createdAt < oldestRecentMessage.createdAt ||
                recentMessageIds.has(message.id),
        );
    }

    mergeClanMessages(messages: ClanMessage[]) {
        const messagesById = new Map(
            this.clanMessages.map((message) => [message.id, message]),
        );
        for (const message of messages) {
            if (messagesById.has(message.id)) {
                Object.assign(messagesById.get(message.id)!, message);
            } else {
                this.clanMessages.push(message);
            }
        }
        this.clanMessages.sort((a, b) => a.createdAt - b.createdAt);
        if (this.clanMessages.length > 100) {
            this.clanMessages = this.clanMessages.slice(-100);
        }
    }

    updateClanChatCounter() {
        const message = ($("#clan-chat-input").val() as string) || "";
        const remaining = Math.max(0, ClanConstants.MessageMaxLen - message.length);
        $("#clan-chat-counter")
            .text(`${remaining} left`)
            .toggleClass("low", remaining <= 20)
            .toggleClass("empty", remaining === 0);
    }

    renderClanChatComposeContext() {
        const context = $("#clan-chat-compose-context");
        if (this.editingMessage) {
            $("#clan-chat-compose-label").text("Editing message");
            $("#clan-chat-compose-text").text(this.editingMessage.message);
            $("#btn-clan-chat-send").text("Save");
            context.show();
            return;
        }
        if (this.replyingToMessage) {
            $("#clan-chat-compose-label").text(
                `Replying to ${this.replyingToMessage.username}`,
            );
            $("#clan-chat-compose-text").text(this.replyingToMessage.message);
            $("#btn-clan-chat-send").text("Send");
            context.show();
            return;
        }
        $("#btn-clan-chat-send").text("Send");
        context.hide();
    }

    clearClanChatComposeContext() {
        this.replyingToMessage = null;
        this.editingMessage = null;
        $("#clan-chat-input").val("");
        this.renderClanChatComposeContext();
        this.updateClanChatCounter();
    }

    toggleGifPicker() {
        if ($("#clan-chat-gif-picker").is(":visible")) {
            this.hideGifPicker();
            return;
        }
        this.showGifPicker();
    }

    showGifPicker() {
        if (!this.viewingClan) return;
        $("#clan-chat-gif-picker").show();
        $("#btn-clan-chat-gif").addClass("active");
        $("#clan-chat-gif-search").focus();
        if ($("#clan-chat-gif-grid").children().length === 0) {
            this.loadGifPickerResults();
        }
    }

    hideGifPicker() {
        $("#clan-chat-gif-picker").hide();
        $("#btn-clan-chat-gif").removeClass("active");
        this.unloadGifImages($("#clan-chat-gif-grid")[0]);
    }

    scheduleGifPickerSearch() {
        if (this.gifPickerSearchTimer) {
            clearTimeout(this.gifPickerSearchTimer);
        }
        this.gifPickerSearchTimer = setTimeout(() => {
            this.loadGifPickerResults();
        }, 250);
    }

    loadGifPickerResults() {
        if (!this.viewingClan || this.gifPickerLoading) return;

        const query = (($("#clan-chat-gif-search").val() as string) || "").trim();
        const grid = $("#clan-chat-gif-grid");
        const adMaxWidth = Math.max(50, Math.round(grid.outerWidth() || 401));
        this.gifPickerLoading = true;
        $("#clan-chat-gif-status").text("Loading GIFs...");

        clanRequest<SearchKlipyGifsResponse>(
            "/api/clan/search_klipy_gifs",
            {
                clanId: this.viewingClan.id,
                query: query || undefined,
                section: query ? undefined : this.gifPickerSection || undefined,
                limit: 24,
                adMaxWidth,
                adMaxHeight: 250,
            },
            (err, res) => {
                this.gifPickerLoading = false;
                if (err || !res?.success) {
                    $("#clan-chat-gif-grid").empty();
                    $("#clan-chat-gif-status").text(
                        res?.success === false && res.error === "not_configured"
                            ? "Klipy API key is not configured."
                            : "GIFs could not be loaded.",
                    );
                    return;
                }

                this.renderGifPickerResults(res.gifs);
            },
        );
    }

    renderGifPickerResults(gifs: ClanChatGifPickerItem[]) {
        const grid = $("#clan-chat-gif-grid");
        this.unobserveGifImages(grid[0]);
        grid.empty();

        for (const [index, gif] of gifs.entries()) {
            if (gif.type === "ad") {
                grid.append(this.renderGifPickerAd(gif));
                continue;
            }

            grid.append(
                $("<button/>", {
                    class: "clan-chat-gif-item",
                    type: "button",
                    title: gif.title,
                })
                    .data("source-url", gif.url)
                    .append(
                        this.createLazyGifImage({
                            class: "clan-chat-gif-thumb",
                            src: gif.url,
                            alt: gif.title,
                            eager: index < 4,
                        }),
                    ),
            );
        }

        $("#clan-chat-gif-status").text(gifs.length === 0 ? "No GIFs found." : "");
    }

    renderGifPickerAd(ad: Extract<ClanChatGifPickerItem, { type: "ad" }>) {
        const item = $("<div/>", {
            class: "clan-chat-gif-item clan-chat-gif-ad",
            title: ad.title,
        });

        const label = $("<span/>", {
            class: "clan-chat-gif-ad-label",
            text: "Ad",
        });

        if (ad.html || ad.iframeUrl) {
            item.append(
                $("<iframe/>", {
                    class: "clan-chat-gif-ad-frame",
                    title: ad.title,
                    loading: "lazy",
                    sandbox:
                        "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox",
                    referrerpolicy: "no-referrer-when-downgrade",
                    src: ad.iframeUrl || undefined,
                    srcdoc: ad.html || undefined,
                }),
                label,
            );
            return item;
        }

        if (ad.imageUrl) {
            const image = $("<img/>", {
                class: "clan-chat-gif-ad-image",
                src: ad.imageUrl,
                alt: ad.title,
                loading: "lazy",
            });

            if (ad.clickUrl) {
                item.append(
                    $("<a/>", {
                        class: "clan-chat-gif-ad-link",
                        href: ad.clickUrl,
                        target: "_blank",
                        rel: "noopener noreferrer",
                        title: ad.title,
                    }).append(image),
                    label,
                );
                return item;
            }

            item.append(image, label);
            return item;
        }

        return item.append(
            $("<div/>", {
                class: "clan-chat-gif-ad-empty",
                text: "Advertisement",
            }),
            label,
        );
    }

    createLazyGifImage(options: {
        class: string;
        src: string;
        alt: string;
        eager?: boolean;
    }) {
        const image = $("<img/>", {
            class: `${options.class} clan-chat-lazy-gif`,
            src: options.eager ? this.resolveImageSrc(options.src) : blankGifSrc,
            alt: options.alt,
            loading: options.eager ? "eager" : "lazy",
            crossOrigin: "anonymous",
        }).on("load", (e) => {
            this.cacheGifStillFrame(e.currentTarget as HTMLImageElement);
        });
        image.data("gif-src", this.resolveImageSrc(options.src));
        if (!options.eager) {
            this.observeGifImage(image[0] as HTMLImageElement);
        }
        return image;
    }

    resolveImageSrc(src: string) {
        try {
            return new URL(src, window.location.href).toString();
        } catch {
            return src;
        }
    }

    cacheGifStillFrame(image: HTMLImageElement) {
        const gifSrc = $(image).data("gif-src") as string | undefined;
        if (!gifSrc || image.src !== gifSrc || this.gifStillFrameCache.has(gifSrc)) {
            return;
        }

        const stillFrame = this.captureGifStillFrame(image);
        this.gifStillFrameCache.set(gifSrc, stillFrame);
    }

    captureGifStillFrame(image: HTMLImageElement) {
        if (!image.complete || !image.naturalWidth || !image.naturalHeight) {
            return null;
        }

        try {
            const maxStillFrameWidth = 480;
            const scale = Math.min(1, maxStillFrameWidth / image.naturalWidth);
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));

            const context = canvas.getContext("2d");
            if (!context) return null;

            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            return canvas.toDataURL("image/png");
        } catch {
            return null;
        }
    }

    pauseGifImage(image: HTMLImageElement) {
        const gifSrc = $(image).data("gif-src") as string | undefined;
        if (!gifSrc || image.src !== gifSrc) return;

        const cachedStillFrame = this.gifStillFrameCache.get(gifSrc);
        if (cachedStillFrame) {
            image.src = cachedStillFrame;
            return;
        }

        const stillFrame = this.captureGifStillFrame(image);
        this.gifStillFrameCache.set(gifSrc, stillFrame);
        if (stillFrame) {
            image.src = stillFrame;
        }
    }

    getGifImageObserver() {
        if (!("IntersectionObserver" in window)) return null;
        if (!this.gifImageObserver) {
            this.gifImageObserver = new IntersectionObserver(
                (entries) => {
                    for (const entry of entries) {
                        const image = entry.target as HTMLImageElement;
                        const gifSrc = $(image).data("gif-src") as string | undefined;
                        if (!gifSrc) continue;

                        if (entry.isIntersecting) {
                            if (image.src !== gifSrc) {
                                image.src = gifSrc;
                            }
                        } else {
                            this.pauseGifImage(image);
                        }
                    }
                },
                { root: null, rootMargin: "80px 0px", threshold: 0 },
            );
        }
        return this.gifImageObserver;
    }

    observeGifImage(image: HTMLImageElement) {
        const observer = this.getGifImageObserver();
        if (!observer) {
            const gifSrc = $(image).data("gif-src") as string | undefined;
            if (gifSrc) image.src = gifSrc;
            return;
        }

        this.observedGifImages.add(image);
        observer.observe(image);
    }

    unobserveGifImages(root?: HTMLElement) {
        if (!this.gifImageObserver) return;

        for (const image of Array.from(this.observedGifImages)) {
            if (root && !root.contains(image)) continue;
            this.gifImageObserver.unobserve(image);
            this.observedGifImages.delete(image);
        }
    }

    unloadGifImages(root?: HTMLElement) {
        for (const image of Array.from(this.observedGifImages)) {
            if (root && !root.contains(image)) continue;
            this.pauseGifImage(image);
        }
    }

    sendGifMessage(sourceUrl: string) {
        if (this.editingMessage) {
            $("#clan-chat-status").text("Finish editing before sending a GIF.");
            return;
        }
        if (sourceUrl.length > ClanConstants.MessageMaxLen) {
            $("#clan-chat-status").text("That GIF link is too long to send.");
            return;
        }
        $("#clan-chat-input").val(sourceUrl);
        this.updateClanChatCounter();
        this.hideGifPicker();
        this.sendClanMessage();
    }

    findClanMessage(messageId: string) {
        return this.clanMessages.find((message) => message.id === messageId) || null;
    }

    getCurrentUserClanMemberId() {
        if (!this.viewingClan || !this.account.profile?.slug) return null;
        return (
            this.viewingClan.members.find(
                (member) => member.slug === this.account.profile!.slug,
            )?.odUserId || null
        );
    }

    isOwnClanMessage(message: ClanMessage) {
        if (message.type !== "user") return false;
        const currentUserId = this.getCurrentUserClanMemberId();
        return !!currentUserId && message.senderId === currentUserId;
    }

    renderGifPreview(message: ClanMessage) {
        if (!this.viewingClan) return $();

        const gifUrl = findKlipyUrl(message.message);
        if (!gifUrl) return $();

        const preview = $("<a/>", {
            class: "clan-chat-gif-preview loading",
            href: gifUrl,
            target: "_blank",
            rel: "noopener noreferrer",
            title: "Open GIF",
        }).append(
            $("<div/>", {
                class: "clan-chat-gif-placeholder",
                text: "Loading GIF...",
            }),
        );

        const cachedGif = this.gifPreviewCache.get(gifUrl);
        if (cachedGif === null) return $();
        if (cachedGif) {
            return this.fillGifPreview(preview, cachedGif);
        }
        if (this.gifPreviewPending.has(gifUrl)) {
            return preview;
        }

        this.gifPreviewPending.add(gifUrl);
        clanRequest<ResolveKlipyGifResponse>(
            "/api/clan/resolve_klipy_gif",
            {
                clanId: this.viewingClan.id,
                url: gifUrl,
            },
            (err, res) => {
                this.gifPreviewPending.delete(gifUrl);
                if (err || !res?.success) {
                    this.gifPreviewCache.set(gifUrl, null);
                    preview
                        .removeClass("loading")
                        .empty()
                        .append(
                            $("<div/>", {
                                class: "clan-chat-gif-placeholder",
                                text: "Open GIF",
                            }),
                        );
                    return;
                }

                this.gifPreviewCache.set(gifUrl, res.gif);
                this.fillGifPreview(preview, res.gif);
            },
        );

        return preview;
    }

    fillGifPreview(preview: JQuery<HTMLElement>, gif: ClanChatGifPreview) {
        preview.removeClass("loading");
        preview.empty().append(
            this.createLazyGifImage({
                class: "clan-chat-gif-image",
                src: gif.url,
                alt: gif.title,
            }),
            $("<span/>", {
                class: "clan-chat-gif-attribution",
                text: "Powered by Klipy",
            }),
        );
        return preview;
    }

    getActiveMentionQuery() {
        const input = $("#clan-chat-input")[0] as HTMLInputElement | undefined;
        if (!input) return null;

        const cursor = input.selectionStart ?? input.value.length;
        const beforeCursor = input.value.slice(0, cursor);
        const match = beforeCursor.match(/(^|\s)@([\w.-]*)$/);
        if (!match) return null;

        const start = beforeCursor.length - match[2].length - 1;
        return {
            query: match[2],
            start,
            end: cursor,
        };
    }

    updateMentionSuggestions() {
        if (!this.viewingClan) {
            this.hideMentionSuggestions();
            return;
        }

        const activeMention = this.getActiveMentionQuery();
        if (!activeMention) {
            this.hideMentionSuggestions();
            return;
        }

        const normalizedQuery = normalizeMentionValue(activeMention.query);
        const suggestions = this.viewingClan.members
            .filter((member) => {
                if (!normalizedQuery) return true;
                return (
                    normalizeMentionValue(member.username).startsWith(normalizedQuery) ||
                    normalizeMentionValue(member.slug).startsWith(normalizedQuery)
                );
            })
            .slice(0, 6);

        if (suggestions.length === 0) {
            this.hideMentionSuggestions();
            return;
        }

        const menu =
            this.mentionSuggestionsMenu ||
            $("<div/>", { class: "clan-mention-suggestions" }).on("click", (e) => {
                e.stopPropagation();
            });
        menu.empty();

        for (const member of suggestions) {
            menu.append(
                $("<button/>", {
                    class: "clan-mention-suggestion",
                    type: "button",
                    title: `Mention ${member.username}`,
                })
                    .data("mention", member.slug)
                    .append(
                        $("<div/>", { class: "clan-mention-suggestion-icon" }).css(
                            "background-image",
                            `url(${getClanIconUrl(member.playerIcon)})`,
                        ),
                        $("<div/>", { class: "clan-mention-suggestion-name" }).text(
                            member.username,
                        ),
                    )
                    .on("click", () => {
                        this.applyMentionSuggestion(member.slug);
                    }),
            );
        }

        if (!this.mentionSuggestionsMenu) {
            this.mentionSuggestionsMenu = menu;
            $("body").append(menu);
        }

        const input = $("#clan-chat-input");
        const offset = input.offset();
        if (!offset) return;

        menu.show();
        const menuHeight = menu.outerHeight() || 0;
        menu.css({
            left: offset.left,
            top: offset.top - menuHeight - 6,
            width: input.outerWidth() || 260,
        });
    }

    applyMentionSuggestion(username: string | undefined) {
        if (!username) return;

        const activeMention = this.getActiveMentionQuery();
        const input = $("#clan-chat-input")[0] as HTMLInputElement | undefined;
        if (!activeMention || !input) return;

        const replacement = `@${username} `;
        const nextValue =
            input.value.slice(0, activeMention.start) +
            replacement +
            input.value.slice(activeMention.end);
        const nextCursor = activeMention.start + replacement.length;

        input.value = nextValue;
        input.focus();
        input.setSelectionRange(nextCursor, nextCursor);
        this.hideMentionSuggestions();
        this.updateClanChatCounter();
    }

    hideMentionSuggestions() {
        this.mentionSuggestionsMenu?.hide();
    }

    renderMessageText(message: ClanMessage) {
        const text = $("<div/>", { class: "clan-chat-text" });
        const mentionRegex = /@[\w.-]+/g;
        let lastIndex = 0;
        let match: RegExpExecArray | null;

        while ((match = mentionRegex.exec(message.message))) {
            if (match.index > lastIndex) {
                text.append(
                    document.createTextNode(
                        message.message.slice(lastIndex, match.index),
                    ),
                );
            }

            const mentionName = match[0].slice(1);
            const mentionedMember = this.viewingClan?.members.find((member) =>
                this.isMentionForMember(mentionName, member),
            );
            const isCurrentUserMention =
                !!mentionedMember && mentionedMember.slug === this.account.profile?.slug;

            text.append(
                $("<span/>", {
                    class: `clan-chat-mention${isCurrentUserMention ? " current-user" : ""}`,
                    text: match[0],
                    title: mentionedMember ? mentionedMember.username : undefined,
                }),
            );
            lastIndex = match.index + match[0].length;
        }

        if (lastIndex < message.message.length) {
            text.append(document.createTextNode(message.message.slice(lastIndex)));
        }

        return text;
    }

    renderClanMessages() {
        const container = $("#clan-chat-messages");
        this.unobserveGifImages(container[0]);
        container.empty();

        for (const message of this.clanMessages) {
            const isOwnMessage = this.isOwnClanMessage(message);
            const isMentioningCurrentUser = this.isMessageMentioningCurrentUser(message);
            const item = $("<div/>", {
                class: `clan-chat-message${isOwnMessage ? " own" : ""}${
                    message.type !== "user" ? " server" : ""
                }${isMentioningCurrentUser ? " mentioned-current-user" : ""}`,
                "data-message-id": message.id,
            })
                .on("contextmenu", (e) => {
                    e.preventDefault();
                    this.showMessageActionsMenu(message, e.pageX, e.pageY);
                })
                .on("touchstart", (e) => {
                    this.clearClanMessageLongPress();
                    const touch = e.originalEvent?.touches[0];
                    if (!touch) return;
                    this.clanMessageLongPressTimer = setTimeout(() => {
                        this.showMessageActionsMenu(message, touch.pageX, touch.pageY);
                    }, 500);
                })
                .on("touchmove touchend touchcancel", () => {
                    this.clearClanMessageLongPress();
                });

            item.append(
                $("<div/>", {
                    class: "clan-chat-avatar",
                }).css("background-image", `url(${getClanIconUrl(message.playerIcon)})`),
            );

            const onlyKlipyUrl = isOnlyKlipyUrl(message.message);
            const senderMember = this.getMessageSenderMember(message);
            const senderRole = senderMember
                ? getEffectiveClanRole(senderMember)
                : "member";
            const bubble = $("<div/>", { class: "clan-chat-bubble" }).append(
                $("<button/>", {
                    class: "clan-chat-actions-btn",
                    text: "...",
                    title: "Message actions",
                    type: "button",
                }).on("click", (e) => {
                    e.stopPropagation();
                    this.showMessageActionsMenu(message, e.pageX, e.pageY);
                }),
                message.replyTo
                    ? $("<div/>", { class: "clan-chat-reply-preview" }).append(
                          $("<div/>", {
                              class: "clan-chat-reply-author",
                              text: message.replyTo.username,
                          }),
                          $("<div/>", {
                              class: "clan-chat-reply-text",
                              text: message.replyTo.message,
                          }),
                      )
                    : $(),
                $("<div/>", { class: "clan-chat-meta" }).append(
                    $("<span/>", {
                        class: "clan-chat-author",
                        text: message.username,
                    }),
                    message.type !== "user"
                        ? this.renderClanBotBadge()
                        : this.renderClanRoleBadge(senderRole),
                    $("<span/>", {
                        class: "clan-chat-time",
                        text: formatChatTime(message.createdAt),
                    }),
                    message.editedAt
                        ? $("<span/>", {
                              class: "clan-chat-edited",
                              text: "(edited)",
                          })
                        : $(),
                ),
                onlyKlipyUrl ? $() : this.renderMessageText(message),
                this.renderGifPreview(message),
            );

            item.append(bubble);

            container.append(item);
        }
    }

    showMessageActionsMenu(message: ClanMessage, x: number, y: number) {
        if (message.type !== "user") return;
        this.hideMessageActionsMenu();
        const isOwnMessage = this.isOwnClanMessage(message);
        const canDeleteMessage = this.canDeleteClanMessage(message);
        const menu = $("<div/>", { class: "clan-chat-actions-menu" });

        menu.append(
            $("<div/>", { class: "clan-chat-actions-item", text: "Reply" }).on(
                "click",
                (e) => {
                    e.stopPropagation();
                    this.startReplyToMessage(message.id);
                    this.hideMessageActionsMenu();
                },
            ),
        );

        if (isOwnMessage) {
            menu.append(
                $("<div/>", { class: "clan-chat-actions-item", text: "Edit" }).on(
                    "click",
                    (e) => {
                        e.stopPropagation();
                        this.startEditMessage(message.id);
                        this.hideMessageActionsMenu();
                    },
                ),
            );
        }

        if (canDeleteMessage) {
            menu.append(
                $("<div/>", {
                    class: "clan-chat-actions-item danger",
                    text: "Delete",
                }).on("click", (e) => {
                    e.stopPropagation();
                    this.deleteClanMessage(message.id);
                    this.hideMessageActionsMenu();
                }),
            );
        }

        $("body").append(menu);
        const menuWidth = menu.outerWidth() || 0;
        const menuHeight = menu.outerHeight() || 0;
        const left = Math.min(x, $(window).width()! - menuWidth - 8);
        const top = Math.min(y, $(window).height()! - menuHeight - 8);
        menu.css({ left, top });
        this.messageActionsMenu = menu;
    }

    hideMessageActionsMenu() {
        this.messageActionsMenu?.remove();
        this.messageActionsMenu = null;
    }

    startReplyToMessage(messageId: string) {
        const message = this.findClanMessage(messageId);
        if (!message) return;
        this.editingMessage = null;
        this.replyingToMessage = message;
        this.renderClanChatComposeContext();
        $("#clan-chat-input").focus();
    }

    startEditMessage(messageId: string) {
        const message = this.findClanMessage(messageId);
        if (!message || !this.isOwnClanMessage(message)) return;
        this.replyingToMessage = null;
        this.editingMessage = message;
        $("#clan-chat-input").val(message.message).focus();
        this.renderClanChatComposeContext();
        this.updateClanChatCounter();
    }

    sendClanMessage() {
        if (!this.viewingClan) return;
        if ($("#btn-clan-chat-send").hasClass("disabled")) return;

        const input = $("#clan-chat-input");
        const message = ((input.val() as string) || "").trim();
        if (!message) return;
        const clanId = this.viewingClan.id;

        $("#btn-clan-chat-send").addClass("disabled");
        if (this.editingMessage) {
            this.saveEditedClanMessage(clanId, this.editingMessage.id, message);
            return;
        }

        clanRequest<SendClanMessageResponse>(
            "/api/clan/send_message",
            {
                clanId,
                message,
                replyToId: this.replyingToMessage?.id,
            },
            (err, res) => {
                $("#btn-clan-chat-send").removeClass("disabled");
                if (!this.viewingClan || this.viewingClan.id !== clanId) {
                    return;
                }
                if (err || !res?.success) {
                    $("#clan-chat-status").text("Message could not be sent.");
                    return;
                }

                input.val("");
                this.replyingToMessage = null;
                this.renderClanChatComposeContext();
                this.updateClanChatCounter();
                this.mergeClanMessages([res.message]);
                this.renderClanMessages();
                const container = $("#clan-chat-messages");
                container.scrollTop(container.prop("scrollHeight") || 0);
                $("#clan-chat-status").text("");
            },
        );
    }

    saveEditedClanMessage(clanId: string, messageId: string, message: string) {
        clanRequest<EditClanMessageResponse>(
            "/api/clan/edit_message",
            { clanId, messageId, message },
            (err, res) => {
                $("#btn-clan-chat-send").removeClass("disabled");
                if (!this.viewingClan || this.viewingClan.id !== clanId) {
                    return;
                }
                if (err || !res?.success) {
                    $("#clan-chat-status").text("Message could not be edited.");
                    return;
                }
                $("#clan-chat-input").val("");
                this.editingMessage = null;
                this.renderClanChatComposeContext();
                this.updateClanChatCounter();
                this.mergeClanMessages([res.message]);
                this.renderClanMessages();
                $("#clan-chat-status").text("");
            },
        );
    }

    deleteClanMessage(messageId: string) {
        if (!this.viewingClan) return;
        const message = this.findClanMessage(messageId);
        if (!message || !this.canDeleteClanMessage(message)) return;
        const clanId = this.viewingClan.id;
        clanRequest<DeleteClanMessageResponse>(
            "/api/clan/delete_message",
            { clanId, messageId },
            (err, res) => {
                if (!this.viewingClan || this.viewingClan.id !== clanId) {
                    return;
                }
                if (err || !res?.success) {
                    $("#clan-chat-status").text("Message could not be deleted.");
                    return;
                }
                this.clanMessages = this.clanMessages.filter(
                    (message) => message.id !== res.messageId,
                );
                if (this.replyingToMessage?.id === res.messageId) {
                    this.replyingToMessage = null;
                }
                if (this.editingMessage?.id === res.messageId) {
                    this.editingMessage = null;
                }
                this.renderClanChatComposeContext();
                this.renderClanMessages();
            },
        );
    }

    leaveClan() {
        clanRequest<{ success: boolean }>("/api/clan/leave", {}, (err, res) => {
            if (err || !res?.success) {
                this.showError("Failed to leave clan.");
                return;
            }

            this.clanPageModal.hide();
            this.currentClan = null;
            this.unreadMentionCount = 0;
            this.stopMentionPolling();
            this.updateMentionBadges();
            this.loadMyClan();
            this.showMainModal();
        });
    }

    kickMember(memberId: string) {
        clanRequest<{ success: boolean }>("/api/clan/kick", { memberId }, (err, res) => {
            if (err || !res?.success) {
                this.showError("Failed to kick member.");
                return;
            }
            const clanId = this.viewingClan?.id || this.currentClan?.id;
            if (clanId) {
                this.loadClanDetail(clanId);
                this.loadMyClan();
            }
        });
    }

    setMemberRole(memberId: string, role: ClanMemberRole) {
        clanRequest<SetClanMemberRoleResponse>(
            "/api/clan/set_member_role",
            { memberId, role },
            (err, res) => {
                if (err || !res?.success) {
                    this.showError("Failed to update member role.");
                    return;
                }
                this.viewingClan = res.clan;
                if (this.currentClan?.id === res.clan.id) {
                    this.currentClan = res.clan;
                    this.updateMainCard();
                }
                this.renderClanDetail(res.clan);
                this.setClanPageTab(this.clanPageTab);
            },
        );
    }

    transferOwnership(newOwnerId: string) {
        clanRequest<{ success: boolean }>(
            "/api/clan/transfer",
            { newOwnerId },
            (err, res) => {
                if (err || !res?.success) {
                    this.showError("Failed to transfer ownership.");
                    return;
                }
                const clanId = this.viewingClan?.id || this.currentClan?.id;
                if (clanId) {
                    this.loadClanDetail(clanId);
                    this.loadMyClan();
                }
            },
        );
    }

    deleteClan() {
        clanRequest<{ success: boolean }>("/api/clan/delete", {}, (err, res) => {
            if (err || !res?.success) {
                this.showError("Failed to delete clan.");
                return;
            }

            this.clanPageModal.hide();
            this.currentClan = null;
            this.unreadMentionCount = 0;
            this.stopMentionPolling();
            this.updateMentionBadges();
            this.loadMyClan();
            this.showMainModal();
        });
    }

    loadLeaderboard(type: ClanLeaderboardType, page: number = 1) {
        const gameMode = this.getSelectedLeaderboardGameMode();
        const season = this.getSelectedLeaderboardSeason();

        const request = ++this.boardRequest;
        clanRequest<ClanLeaderboardResponse>(
            "/api/clan/leaderboard",
            {
                type,
                gameMode,
                season,
                page,
                limit: 50,
            },
            (err, res) => {
                if (err || !res) {
                    console.error("Failed to load leaderboard");
                    return;
                }

                if (request !== this.boardRequest) return;
                const select = $("#clan-leaderboard-type");
                select.find("option[value=competitive]").remove();
                if (res.competitive)
                    select.prepend(
                        $("<option/>", {
                            value: "competitive",
                            text: "Competitive Clans",
                        }),
                    );
                else if (type === "competitive") type = "cgp";
                select.val(type);
                this.updateLeaderboardModeVisibility();
                $("#clan-registration")
                    .prop(
                        "hidden",
                        !res.competitive || season !== ClanConstants.CurrentSeason,
                    )
                    .empty()
                    .append(
                        $("<strong/>", {
                            class: "clan-signup-title",
                            text: "Competitive Registration",
                        }),
                        $("<div/>", {
                            class: "clan-signup-status",
                            text: res.registration
                                ? "Registration Open"
                                : "Registration Closed",
                        }).toggleClass("is-open", !!res.registration),
                        $("<div/>").text(
                            res.registration
                                ? "Register your clan through our official Discord server. Clans must have at least 5 committed members and a designated representative to participate in the competitive season."
                                : "Competitive registration has ended for this season. Unregistered clans may continue earning CGP but are ineligible for competitive clan wars and playoffs.",
                        ),
                    );
                const gamesProgress = $("#clan-games-progress").empty();
                if (!this.currentClan && this.publicGames < 100) {
                    const joining = this.publicGames < 50;
                    gamesProgress.append(
                        $("<strong/>").text(
                            [this.publicGames, joining ? 50 : 100].join("/"),
                        ),
                        joining
                            ? " public games to join"
                            : " public games to create a clan",
                    );
                }
                this.renderLeaderboard(
                    res.entries,
                    type,
                    res.page,
                    res.totalPages,
                    season,
                );
            },
        );
    }

    renderLeaderboard(
        entries: ClanLeaderboardEntry[],
        type: ClanLeaderboardType,
        page: number,
        totalPages: number,
        season: number,
    ) {
        const container = $("#clan-leaderboard-list");
        container.empty();

        if (entries.length === 0) {
            container.append(
                $("<div/>", {
                    class: "clan-leaderboard-empty",
                    text: "No clans found.",
                }),
            );
            return;
        }

        container.append(
            $("<div/>", { class: "clan-leaderboard-header-row" }).append(
                $("<div/>", { text: "Rank" }),
                $("<div/>"),
                $("<div/>", { text: "Clan" }),
                $("<div/>", { text: "W–L" }),
                $("<div/>", {
                    text:
                        type === "cgp" || type === "competitive"
                            ? "CGP"
                            : type === "kills"
                              ? "Kills"
                              : "Wins",
                }),
            ),
        );

        for (const entry of entries) {
            const rankClass =
                entry.rank <= ClanConstants.PlayoffClanCount ? ` rank-${entry.rank}` : "";
            const item = $("<div/>", { class: `clan-leaderboard-item${rankClass}` });

            item.append(
                $("<div/>", {
                    class: "clan-leaderboard-rank",
                    text: `${entry.rank}`,
                }),
            );

            item.append(
                $("<div/>", {
                    class: "clan-leaderboard-icon",
                }).css("background-image", `url(${getClanIconUrl(entry.clan.icon)})`),
            );

            const nameRow = $("<div/>", { class: "clan-leaderboard-name-row" }).append(
                applyClanNameStyle(
                    $("<div/>", {
                        class: "clan-leaderboard-name",
                        text: entry.clan.name,
                    }),
                    entry.clan,
                ),
                createClanRegionBadge(entry.clan.region),
            );
            if (entry.clan.playoffQualified) {
                nameRow.append(
                    $("<div/>", {
                        class: "clan-playoff-badge",
                        text: "PLAYOFFS",
                        title: "In a playoff spot",
                    }),
                );
            }

            item.append(
                $("<div/>", {
                    class: "clan-leaderboard-info",
                }).append(nameRow),
            );

            const { wins, losses } = entry.clan.record ?? { wins: 0, losses: 0 };
            const color =
                wins + losses === 0
                    ? "#bbb"
                    : wins === losses
                      ? "#ffac48"
                      : wins > losses
                        ? "#9be779"
                        : "#ff7979";
            item.append(
                $("<span/>", {
                    class: "clan-record",
                    text: `${wins}–${losses}`,
                    title: "Clan war wins and losses",
                }).css("color", color),
            );
            item.append(
                $("<div/>", {
                    class: "clan-leaderboard-stat",
                    text:
                        type === "cgp" || type === "competitive"
                            ? formatCgp(entry.clan.totalCgp)
                            : type === "kills"
                              ? entry.clan.totalKills.toLocaleString()
                              : entry.clan.totalWins.toLocaleString(),
                }),
            );

            item.on("click", () => {
                this.leaderboardModal.hide();
                this.showClanPage(entry.clan.id, season);
            });

            container.append(item);
        }

        if (totalPages > 1) {
            const pagination = $("<div/>", { class: "clan-pagination" });
            if (page > 1) {
                pagination.append(
                    $("<div/>", {
                        class: "clan-btn clan-btn-grey clan-btn-small",
                        text: "Previous",
                    }).on("click", () => this.loadLeaderboard(type, page - 1)),
                );
            }
            pagination.append(
                $("<span/>", {
                    class: "clan-pagination-info",
                    text: `Page ${page} of ${totalPages}`,
                }),
            );
            if (page < totalPages) {
                pagination.append(
                    $("<div/>", {
                        class: "clan-btn clan-btn-grey clan-btn-small",
                        text: "Next",
                    }).on("click", () => this.loadLeaderboard(type, page + 1)),
                );
            }
            container.append(pagination);
        }
    }

    saveClanNameSetting() {
        if (!this.viewingClan) return;

        const name = (($("#clan-edit-name-input").val() as string) || "").trim();
        if (!name) {
            $("#clan-edit-name-input").val(this.viewingClan.name);
            return;
        }

        if (name !== this.viewingClan.name) {
            this.updateClan({ name });
        }
    }

    saveClanDiscordSetting() {
        if (!this.viewingClan) return;

        const discordInviteUrl = (
            ($("#clan-edit-discord-input").val() as string) || ""
        ).trim();
        if (discordInviteUrl !== this.viewingClan.discordInviteUrl) {
            this.updateClan({ discordInviteUrl });
        }
    }

    updateClan(updates: {
        name?: string;
        icon?: string;
        tagColor?: string;
        region?: ClanRegion;
        font?: ClanFont;
        bold?: boolean;
        discordInviteUrl?: string;
        isLocked?: boolean;
    }) {
        clanRequest<UpdateClanResponse>("/api/clan/update", updates, (err, res) => {
            if (err) {
                this.showError("Server error. Please try again.");
                return;
            }

            if (!res?.success) {
                const errorMessages: Record<string, string> = {
                    games_required: "More public games are required.",

                    not_owner:
                        "Only the clan owner or an admin can change clan settings.",
                    name_taken: "This clan name is already taken.",
                    invalid_name: "Invalid clan name.",
                    invalid_discord_url:
                        "Discord invite must be a discord.gg or discord.com/invite link.",
                    invalid_region: "Select a valid game region.",
                    server_error: "Server error. Please try again.",
                };
                this.showError(errorMessages[res?.error || "server_error"]);
                return;
            }
            this.currentClan = res.clan;
            this.viewingClan = res.clan;
            this.renderClanDetail(res.clan);
            this.renderClanRequests(res.clan);
            this.setClanPageTab(this.clanPageTab);
            this.updateMainCard();
        });
    }

    updateSettingsNameInputStyle() {
        const [start, end] = getClanTagColors(
            makeClanTagColor(
                "#clan-tag-color-input",
                "#clan-tag-color-input-2",
                "clan-color-mode",
            ),
        );
        const hasGradient = start !== end;
        $("#clan-edit-name-input").css({
            color: hasGradient ? "transparent" : start,
            "background-image": hasGradient
                ? `linear-gradient(90deg, ${start}, ${end}, ${start})`
                : "none",
            "background-size": hasGradient ? "200% 100%" : "",
            animation: hasGradient ? "clan-gradient-shift 9s linear infinite" : "",
            "background-clip": hasGradient ? "text" : "border-box",
            "-webkit-background-clip": hasGradient ? "text" : "border-box",
            "-webkit-text-fill-color": hasGradient ? "transparent" : start,
            "text-shadow": hasGradient ? "none" : "",
            "font-family":
                clanFontFamilies[$("#clan-font-select").val() as ClanFont] || "",
            "font-weight": $("#clan-bold-toggle").prop("checked") ? "bold" : "normal",
        });
    }

    updateFontSelectStyle(selector: string) {
        const font = $(selector).val() as ClanFont;
        $(selector).css(
            "font-family",
            clanFontFamilies[font] || clanFontFamilies.default,
        );
    }
}

function getClanTagColors(color?: string | null): [string, string] {
    const [start, end] = (color || "").split(",", 2);
    const normalizedStart = normalizeColorInputValue(start);
    return [normalizedStart, normalizeColorInputValue(end || start)];
}

function makeClanTagColor(startSelector: string, endSelector: string, modeName?: string) {
    const start = ($(startSelector).val() as string) || "#ffffff";
    const end = ($(endSelector).val() as string) || start;
    if (modeName && $(`input[name="${modeName}"]:checked`).val() !== "gradient") {
        return start;
    }
    return start === end ? start : `${start},${end}`;
}
