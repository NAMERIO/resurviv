import { bindVerdigrisTooltip, type VerdigrisTooltipData } from "./verdigrisTooltip";
import "@taufik-nurrohman/color-picker";
import $ from "jquery";
import { loadoutGunSections } from "../../../shared/deathmatch/loadoutItems";
import { GameObjectDefs } from "../../../shared/defs/gameObjectDefs";
import { type BulletDef, BulletDefs } from "../../../shared/defs/gameObjects/bulletDefs";
import { EmoteCategory, type EmoteDef } from "../../../shared/defs/gameObjects/emoteDefs";
import { ExplosionDefs } from "../../../shared/defs/gameObjects/explosionsDefs";
import type { AmmoDef } from "../../../shared/defs/gameObjects/gearDefs";
import type { GunDef } from "../../../shared/defs/gameObjects/gunDefs";
import type { GunSkinDef } from "../../../shared/defs/gameObjects/gunSkinDefs";
import type { MeleeDef } from "../../../shared/defs/gameObjects/meleeDefs";
import { OutfitDefs } from "../../../shared/defs/gameObjects/outfitDefs";
import type { ThrowableDef } from "../../../shared/defs/gameObjects/throwableDefs";
import {
    privateOutfits,
    type UnlockDef,
} from "../../../shared/defs/gameObjects/unlockDefs";
import { EmoteSlot, GameConfig, Rarity } from "../../../shared/gameConfig";
import type { ItemStatus } from "../../../shared/utils/loadout";
import { type Crosshair, type Loadout, loadout } from "../../../shared/utils/loadout";
import { util } from "../../../shared/utils/util";
import type { Account } from "../account";
import { getVersionedImageUrl } from "../assetUrls";
import type { ConfigManager } from "../config";
import {
    crosshair,
    getCrosshairDims,
    getCustomCrosshairImage,
    setCustomCrosshairImage,
} from "../crosshair";
import { device } from "../device";
import { createLootPreview, helpers } from "../helpers";
import {
    applyEmoteWheelLayout,
    getEmoteWheelSlots,
    normalizeEmoteWheelSlots,
} from "./emoteWheelLayout";
import type { Localization } from "./localization";
import { MenuModal } from "./menuModal";
import type { LoadoutDisplay } from "./opponentDisplay";

function emoteSlotToDomElem(e: Exclude<EmoteSlot, EmoteSlot.Count>) {
    const emoteSlotToDomId = {
        [EmoteSlot.Top]: "customize-emote-top",
        [EmoteSlot.Right]: "customize-emote-right",
        [EmoteSlot.Bottom]: "customize-emote-bottom",
        [EmoteSlot.Left]: "customize-emote-left",
        [EmoteSlot.Win]: "customize-emote-win",
        [EmoteSlot.Death]: "customize-emote-death",
        [EmoteSlot.TopRight]: "customize-emote-ne",
        [EmoteSlot.BottomRight]: "customize-emote-se",
        [EmoteSlot.BottomLeft]: "customize-emote-sw",
        [EmoteSlot.TopLeft]: "customize-emote-nw",
    };
    const domId = emoteSlotToDomId[e] || emoteSlotToDomId[EmoteSlot.Top];
    return $(`#${domId}`);
}

function getWeaponSkinTintFilter(tint: number) {
    if (tint === 0xffffff) return "";

    const filterId = `weapon-skin-tint-${tint.toString(16).padStart(6, "0")}`;
    if (!document.getElementById(filterId)) {
        const svgNamespace = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(svgNamespace, "svg");
        const filter = document.createElementNS(svgNamespace, "filter");
        const colorMatrix = document.createElementNS(svgNamespace, "feColorMatrix");
        const red = ((tint >> 16) & 0xff) / 0xff;
        const green = ((tint >> 8) & 0xff) / 0xff;
        const blue = (tint & 0xff) / 0xff;

        svg.setAttribute("aria-hidden", "true");
        svg.style.position = "absolute";
        svg.style.width = "0";
        svg.style.height = "0";
        filter.id = filterId;
        filter.setAttribute("color-interpolation-filters", "sRGB");
        colorMatrix.setAttribute("type", "matrix");
        colorMatrix.setAttribute(
            "values",
            `${red} 0 0 0 0 0 ${green} 0 0 0 0 0 ${blue} 0 0 0 0 0 1 0`,
        );
        filter.appendChild(colorMatrix);
        svg.appendChild(filter);
        document.body.appendChild(svg);
    }

    return `url(#${filterId})`;
}

function itemSort(sortFn: (a: Item, b: Item) => void) {
    return function (a: Item, b: Item) {
        // Always put stock items at the front of the list;
        // if not stock, sort by the given sort routine
        // const rarityA = (GameObjectDefs[a.type] as EmoteDef).rarity || Rarity.Stock;
        // const rarityB = (GameObjectDefs[b.type] as EmoteDef).rarity || Rarity.Stock;
        // if (rarityA == Rarity.Stock && rarityB == Rarity.Stock) {
        //     return sortAlphabetical(a, b);
        // }
        // if (rarityA == Rarity.Stock) {
        //     return -1;
        // }
        // if (rarityB == Rarity.Stock) {
        //     return 1;
        // }
        return sortFn(a, b);
    };
}

function sortAcquired(a: Item, b: Item) {
    if (b.timeAcquired == a.timeAcquired) {
        return sortSubcat(a, b);
    }
    return b.timeAcquired - a.timeAcquired;
}

function sortAlphabetical(a: Item, b: Item) {
    const defA = GameObjectDefs[a.type] as EmoteDef;
    const defB = GameObjectDefs[b.type] as EmoteDef;
    if (defA.name! < defB.name!) {
        return -1;
    }
    if (defA.name! > defB.name!) {
        return 1;
    }
    return 0;
}

function sortRarity(a: Item, b: Item) {
    const rarityA = (GameObjectDefs[a.type] as EmoteDef).rarity || Rarity.Stock;
    const rarityB = (GameObjectDefs[b.type] as EmoteDef).rarity || Rarity.Stock;
    if (rarityA == rarityB) {
        return sortAlphabetical(a, b);
    }
    return rarityB - rarityA;
}

function sortSubcat(a: Item, b: Item) {
    const defA = GameObjectDefs[a.type] as EmoteDef;
    const defB = GameObjectDefs[b.type] as EmoteDef;
    if (!defA.category || !defB.category || defA.category == defB.category) {
        return sortAlphabetical(a, b);
    }
    return defA.category - defB.category;
}

const sortTypes: Record<string, any> = {
    newest: itemSort(sortAcquired),
    alpha: itemSort(sortAlphabetical),
    rarity: itemSort(sortRarity),
    subcat: itemSort(sortSubcat),
};

const loadoutGunSectionByType = new Map<string, string>(
    loadoutGunSections.flatMap((section) =>
        section.guns.map((gunType) => [gunType, section.name] as const),
    ),
);

function getLoadoutTileVisuals(itemType: string, rarity: number) {
    const def = GameObjectDefs[itemType];
    const rarityVisuals = helpers.getRarityVisuals(rarity);
    if (def?.type == "gun") {
        const gunDef = def as GunDef;
        const ammoDef = GameObjectDefs[gunDef.ammo] as AmmoDef | undefined;
        return {
            backgroundColor: "rgba(28, 28, 28, 0.72)",
            border:
                ammoDef?.type == "ammo"
                    ? helpers.colorToHexString(ammoDef.lootImg.tint)
                    : rarityVisuals.border,
            borderWidth: 4,
        };
    }
    return {
        ...rarityVisuals,
        borderWidth: 2,
    };
}

export interface Item {
    verdigrisQuest?: VerdigrisTooltipData;
    progressiveKills?: number;
    progressiveActive?: boolean;
    id?: string;
    type: string;
    source: string;
    timeAcquired: number;
    maker: string;
    kills: number;
    wins: number;
    holders: number;
    status?: ItemStatus;
    ackd?: ItemStatus.Ackd;
    ticketLocked?: boolean;
}
interface ItemInfo {
    itemKey: string;
    type: string;
    loadoutType: string;
    rarity: number;
    displayName: string;
    displaySource: string;
    displayLore: string;
    timeAcquired: number;
    maker: string;
    kills: number;
    wins: number;
    holders: number;
    idx: number;
    subcat: EmoteCategory;
    outerDiv: JQuery<HTMLElement> | null;
}

// use itemInfo?
interface EquippedItem {
    loadoutType: string;
    type: string;
    rarity: number;
    displayName: string;
    displayLore?: string;
    subcat: EmoteCategory;
    displaySource?: string;
    itemKey?: string;
    maker?: string;
    kills?: number;
    wins?: number;
    holders?: number;
}

function getItemIdentity(item: Pick<Item, "type" | "id" | "timeAcquired" | "source">) {
    return item.id || `${item.type}:${item.timeAcquired}:${item.source}`;
}

export class LoadoutMenu {
    initialized = false;
    active = false;
    items: Item[] = [];
    showCombatLoadoutCategories = () => true;

    loadoutDisplay: LoadoutDisplay | null = null;
    loadout = loadout.defaultLoadout();
    localPendingConfirm: Item[] = [];
    localConfirmed: Item[] = [];
    confirmingItems = false;
    localAckItems: Item[] = [];
    shouldConfirmNewItemsWhenAvailable = false;

    categories = [
        {
            loadoutType: "outfit",
            gameType: "outfit",
            categoryImage: "img/gui/loadout-outfit.svg",
        },
        {
            loadoutType: "melee",
            gameType: "melee",
            categoryImage: "img/gui/loadout-melee.svg",
        },
        {
            loadoutType: "primary",
            gameType: "gun",
            categoryImage: "img/loot/loot-weapon-m870.svg",
        },
        {
            loadoutType: "secondary",
            gameType: "gun",
            categoryImage: "img/loot/loot-weapon-ak.svg",
        },
        {
            loadoutType: "streak",
            gameType: "streak",
            categoryImage: "img/loot/loot-perk-firepower.svg",
        },
        {
            loadoutType: "emote",
            gameType: "emote",
            categoryImage: "img/gui/loadout-emote.svg",
        },
        {
            loadoutType: "heal",
            gameType: "heal_effect",
            categoryImage: "img/gui/loadout-heal.svg",
        },
        {
            loadoutType: "boost",
            gameType: "boost_effect",
            categoryImage: "img/gui/loadout-boost.svg",
        },
        {
            loadoutType: "death_effect",
            gameType: "death_effect",
            categoryImage: "img/gui/skull.svg",
        },
    ];

    isCategoryVisible(category?: { loadoutType: string }) {
        if (!category) return false;
        if (category.loadoutType == "perk" || category.loadoutType == "streak") {
            return this.showCombatLoadoutCategories();
        }
        return true;
    }

    getVisibleCategoryIdx(preferredIdx = this.selectedCatIdx) {
        if (this.isCategoryVisible(this.categories[preferredIdx])) {
            return preferredIdx;
        }
        const idx = this.categories.findIndex((category) =>
            this.isCategoryVisible(category),
        );
        return idx >= 0 ? idx : 0;
    }

    refreshCategoryVisibility() {
        if (!this.selectableCats) return;
        this.selectableCats.each((_i, elem) => {
            const selector = $(elem);
            const idx = Number(selector.data("idx"));
            selector.toggle(this.isCategoryVisible(this.categories[idx]));
        });
    }

    selectedItem: {
        selectedElem: HTMLElement | null;
        prevSlot: JQuery<HTMLElement> | null;
        img: string;
        type: string;
        rarity?: number;
        displayName?: string;
        displaySource?: string;
        loadoutType?: string;
        displayLore?: string;
        subcat?: number;
        itemKey?: string;
        maker?: string;
        kills?: number;
        wins?: number;
        holders?: number;
    } = {
            selectedElem: null,
            prevSlot: null,
            img: "",
            type: "",
        };

    emotesLoaded = false;
    selectedCatIdx = 0;
    selectedCatItems: ItemInfo[] = [];
    equippedItems: EquippedItem[] = [];

    modalCustomize: JQuery<HTMLElement>;
    modalCustomizeList: JQuery<HTMLElement>;
    modalCustomizeItemRarity: JQuery<HTMLElement>;
    modalCustomizeItemName: JQuery<HTMLElement>;
    modalCustomizeItemLore: JQuery<HTMLElement>;
    modalCustomizeItemSource: JQuery<HTMLElement>;
    modalCustomizeItemStats: JQuery<HTMLElement>;
    modalCustomizeItemMaker: JQuery<HTMLElement>;
    modalCustomizeItemKills: JQuery<HTMLElement>;
    modalCustomizeItemWins: JQuery<HTMLElement>;
    modalCustomizeItemHolders: JQuery<HTMLElement>;

    picker: any;

    modal: MenuModal;
    confirmItemModal: MenuModal;

    itemSort!: JQuery<HTMLSelectElement>;
    selectableCats!: JQuery<HTMLElement>;
    selectableCatConnects!: JQuery<HTMLElement>;
    selectableCatImages!: JQuery<HTMLElement>;
    selectableSlots!: JQuery<HTMLElement>;
    droppableSlots!: JQuery<HTMLElement>;
    highlightedSlots!: JQuery<HTMLElement>;
    itemSelected!: boolean;
    perkOverlay: JQuery<HTMLElement> | null = null;

    highlightOpacityMin!: number;

    initEmoteWheelLayoutControls() {
        $("#emote-slots-slider").on("input change", (e) => {
            const count = normalizeEmoteWheelSlots(
                Number.parseInt($(e.currentTarget).val() as string, 10),
            );
            this.config.set("emoteWheelSlots", count);
            this.refreshEmoteWheelLayout();
        });
        $("#customize-emote-rotate-btn-cw").on("click", () => this.rotateEmoteWheel(1));
        $("#customize-emote-rotate-btn-ccw").on("click", () => this.rotateEmoteWheel(-1));
        this.refreshEmoteWheelLayout();
    }

    rotateEmoteWheel(dir: number) {
        const count = normalizeEmoteWheelSlots(this.config.get("emoteWheelSlots"));
        const rotated = !!this.config.get("emoteWheelRotated");
        const shift = dir > 0 ? rotated : !rotated;
        if (shift) {
            const slots = getEmoteWheelSlots(count);
            const active = slots.map((slot) => this.loadout.emotes[slot] ?? "");
            if (dir > 0) {
                active.unshift(active.pop()!);
            } else {
                active.push(active.shift()!);
            }
            slots.forEach((slot, i) => {
                const emote = active[i];
                this.loadout.emotes[slot] = emote;
                const img = GameObjectDefs[emote]
                    ? `url(${helpers.getSvgFromGameType(emote)})`
                    : "";
                this.updateSlotData(
                    emoteSlotToDomElem(slot as Exclude<EmoteSlot, EmoteSlot.Count>),
                    img,
                    emote,
                );
            });
            this.loadout = loadout.validate(this.loadout);
            this.config.set("loadout", this.loadout);
        }
        this.config.set("emoteWheelRotated", !rotated);
        this.refreshEmoteWheelLayout();
    }

    refreshEmoteWheelLayout() {
        const count = normalizeEmoteWheelSlots(this.config.get("emoteWheelSlots"));
        const rotated = !!this.config.get("emoteWheelRotated");
        const wheelSlots = [
            EmoteSlot.Top,
            EmoteSlot.TopRight,
            EmoteSlot.Right,
            EmoteSlot.BottomRight,
            EmoteSlot.Bottom,
            EmoteSlot.BottomLeft,
            EmoteSlot.Left,
            EmoteSlot.TopLeft,
        ] as const;
        const elems = new Map<EmoteSlot, JQuery<HTMLElement>>();
        for (const slot of wheelSlots) {
            elems.set(slot, emoteSlotToDomElem(slot));
        }
        applyEmoteWheelLayout(elems, count, rotated);
        $("#emote-slots-slider").val(count);
        $("#emote-slots-val").text(count);
    }

    constructor(
        public account: Account,
        public localization: Localization,
        readonly config: ConfigManager,
    ) {
        if (!device.touch) {
            this.categories.push({
                loadoutType: "crosshair",
                gameType: "crosshair",
                categoryImage: "img/gui/loadout-crosshair.svg",
            });
        }
        this.categories.push({
            loadoutType: "player_icon",
            gameType: "emote",
            categoryImage: "img/gui/loadout-emote.svg",
        });

        this.modalCustomize = $("#modal-customize");
        this.modalCustomizeList = $("#modal-customize-list");
        this.modalCustomizeItemRarity = $("#modal-customize-item-rarity");
        this.modalCustomizeItemName = $("#modal-customize-item-name");
        this.modalCustomizeItemLore = $("#modal-customize-item-lore");
        this.modalCustomizeItemSource = $("#modal-customize-item-source");
        this.modalCustomizeItemStats = $("#modal-customize-item-stats");
        this.modalCustomizeItemMaker = $("#modal-customize-item-maker");
        this.modalCustomizeItemKills = $("#modal-customize-item-kills");
        this.modalCustomizeItemWins = $("#modal-customize-item-wins");
        this.modalCustomizeItemHolders = $("#modal-customize-item-holders");
        this.modal = new MenuModal(this.modalCustomize);
        this.modal.onShow(() => {
            this.onShow();
        });
        this.modal.onHide(() => {
            this.onHide();
        });
        const displayBlockingElem = function () {
            $("#modal-screen-block").fadeIn(200);
        };
        this.confirmItemModal = new MenuModal($("#modal-item-confirm"));
        this.confirmItemModal.onShow(displayBlockingElem);
        this.confirmItemModal.onHide((e) => {
            const confirmAll = e?.target?.dataset?.confirmAll;
            if (confirmAll) {
                this.confirmAllItems();
                return;
            }
            this.confirmNextItem();
        });
        account.addEventListener("request", this.onRequest.bind(this));
        account.addEventListener("loadout", this.onLoadout.bind(this));
        account.addEventListener("items", this.onItems.bind(this));
        account.addEventListener(
            "newItemsAwarded",
            this.queueNewItemConfirmations.bind(this),
        );
        account.addEventListener("pass", this.onPass.bind(this));
        this.initEmoteWheelLayoutControls();
        this.config.addModifiedListener((key?: string) => {
            if (!key || key === "perkSelectionUnlocked") {
                const perkEnabled = this.isPerkSelectionEnabled();
                if (this.modalCustomizeList && this.modalCustomizeList.length) {
                    if (!perkEnabled) {
                        this.modalCustomizeList.css("filter", "blur(4px)");
                        if (!this.perkOverlay) {
                            this.perkOverlay = $("<div/>", {
                                id: "modal-perk-disabled",
                                class: "modal-perk-disabled",
                                html:
                                    this.localization.translate(
                                        "loadout-perks-disabled",
                                    ) || "Perks are only enabled in Perks mode",
                                css: {
                                    position: "absolute",
                                    left: "0",
                                    right: "0",
                                    top: "0",
                                    bottom: "0",
                                    display: "flex",
                                    "align-items": "center",
                                    "justify-content": "center",
                                    "pointer-events": "none",
                                    "font-weight": "bold",
                                    color: "#FFD700",
                                    "text-shadow": "0 1px 3px rgba(0,0,0,0.8)",
                                },
                            });
                            this.modalCustomizeList.parent().css("position", "relative");
                            this.modalCustomizeList.parent().append(this.perkOverlay);
                        }
                        for (let i = 0; i < this.selectedCatItems.length; i++) {
                            this.selectedCatItems[i].outerDiv?.addClass(
                                "customize-list-item-locked",
                            );
                        }
                    } else {
                        this.modalCustomizeList.css("filter", "");
                        if (this.perkOverlay) {
                            this.perkOverlay.remove();
                            this.perkOverlay = null;
                        }
                        for (let i = 0; i < this.selectedCatItems.length; i++) {
                            this.selectedCatItems[i].outerDiv?.removeClass(
                                "customize-list-item-locked",
                            );
                        }
                    }
                }
            }
        });
        if (device.editorEnabled) {
            this.mountEditor();
        }
    }

    init() {
        if (!this.initialized) {
            for (let i = 0; i < this.categories.length; i++) {
                const r = $("<div/>", {
                    class: "modal-customize-cat",
                    "data-idx": i,
                });
                if (i == this.categories.length - 1) {
                    r.attr("id", "modal-customize-cat-standalone");
                }
                r.append(
                    $("<div/>", {
                        class: "modal-customize-cat-image",
                        css: {
                            "background-image": `url(${this.categories[i].categoryImage})`,
                        },
                    }),
                );
                const catName =
                    this.localization.translate(
                        `loadout-title-${this.categories[i].loadoutType}`,
                    ) || this.categories[i].loadoutType;
                r.append(
                    $("<div/>", {
                        class: "modal-customize-cat-name",
                        text: catName,
                    }),
                );
                r.append(
                    $("<div/>", {
                        class: "modal-customize-cat-connect",
                    }),
                );
                r.append(
                    $("<div/>", {
                        class: "account-alert account-alert-cat",
                    }),
                );
                $("#modal-customize-header").append(r);
            }
            this.selectableCats = $(".modal-customize-cat");
            this.selectableCatConnects = $(".modal-customize-cat-connect");
            this.selectableCatImages = $(".modal-customize-cat-image");

            // Listen for cat selection
            this.selectableCats.on("mouseup", (e) => {
                const selector = $(e.currentTarget);
                const newCategoryIdx = Number(selector.data("idx"));
                if (!this.isCategoryVisible(this.categories[newCategoryIdx])) return;
                if (this.selectedCatIdx != newCategoryIdx) {
                    this.selectCat(newCategoryIdx);
                }
            });
            this.itemSort = $("#modal-customize-sort");
            this.itemSort.on("change", (e) => {
                this.sortItems(e.target.value);
            });
            $("#weapon-skin-options").on("click", ".weapon-skin-option", (e) => {
                const option = $(e.currentTarget);
                this.setGunSkin(
                    this.selectedItem.type,
                    String(option.data("skin") || ""),
                    this.getSelectedWeaponSlot(),
                );
            });
            this.modalCustomizeItemName.on("click", () => {
                const _elements = document.getElementsByClassName(
                    "customize-list-item-selected",
                );
                if (_elements.length > 0 && window.self === window.top) {
                    _elements[0].scrollIntoView({
                        behavior: "smooth",
                        block: "start",
                        inline: "nearest",
                    });
                }
            });
            $("#crosshair-size").on("input", () => {
                this.updateLoadoutFromDOM();
            });
            $("#crosshair-stroke").on("input", () => {
                this.updateLoadoutFromDOM();
            });
            $("#crosshair-thickness").on("input", () => {
                this.updateLoadoutFromDOM();
            });
            const container = document.getElementById("color-picker");

            this.picker = new window.CP(container, false, container);
            this.picker.self.classList.add("static");

            this.picker.on("change", (color: string) => {
                $("#color-picker-hex").val(color);
                if (this.loadout?.crosshair) {
                    this.updateLoadoutFromDOM();
                }
            });

            const colorCode =
                document.querySelector<HTMLInputElement>("#color-picker-hex")!;
            const updateColor = () => {
                const value = colorCode.value;
                if (value.length) {
                    // Only accept 6 digit hex or 7 digit with a hash
                    if (value.length == 6) {
                        this.picker.set(`#${value}`);
                        this.picker.fire("change", [value]);
                    } else if (value.length == 7 && value[0] == "#") {
                        this.picker.set(value);
                        this.picker.fire("change", [value.slice(1)]);
                    } else {
                        return undefined;
                    }
                }
            };
            colorCode.oncut = updateColor;
            colorCode.onpaste = updateColor;
            colorCode.onkeyup = updateColor;
            colorCode.oninput = updateColor;
            $("#custom-crosshair-upload-btn").on("click", () => {
                $("#custom-crosshair-upload").click();
            });

            $("#custom-crosshair-upload").on("change", (e) => {
                const file = (e.target as HTMLInputElement).files?.[0];
                if (!file) return;
                if (!file.type.startsWith("image/")) {
                    $("#custom-crosshair-error")
                        .text("Please select an image file")
                        .css("display", "block");
                    return;
                }
                if (file.size > 2 * 1024 * 1024) {
                    $("#custom-crosshair-error")
                        .text("Image size must be less than 2MB")
                        .css("display", "block");
                    return;
                }
                const reader = new FileReader();
                reader.onload = async (event) => {
                    const imageDataUrl = event.target?.result as string;
                    if (imageDataUrl) {
                        try {
                            await setCustomCrosshairImage(imageDataUrl);
                            $("#custom-crosshair-error").css("display", "none");
                            $("#custom-crosshair-clear-btn").css("display", "block");
                            if (
                                this.loadout?.crosshair &&
                                this.loadout.crosshair.type === "crosshair_custom_image"
                            ) {
                                this.setSelectedCrosshair();
                                this.updateLoadoutFromDOM();
                                crosshair.setGameCrosshair(this.loadout.crosshair);
                            }
                        } catch (e) {
                            $("#custom-crosshair-error")
                                .text(
                                    "Failed to process image: " +
                                    (e instanceof Error
                                        ? e.message
                                        : "Unknown error"),
                                )
                                .css("display", "block");
                        }
                    }
                };
                reader.onerror = () => {
                    $("#custom-crosshair-error")
                        .text("Failed to load image")
                        .css("display", "block");
                };
                reader.readAsDataURL(file);
            });

            $("#custom-crosshair-clear-btn").on("click", () => {
                localStorage.removeItem("customCrosshairImage");
                $("#custom-crosshair-clear-btn").css("display", "none");
                $("#custom-crosshair-upload").val("");
                if (
                    this.loadout?.crosshair &&
                    this.loadout.crosshair.type === "crosshair_custom_image"
                ) {
                    this.setSelectedCrosshair();
                    this.updateLoadoutFromDOM();
                }
            });

            this.initialized = true;
        }
    }

    show() {
        this.init();
        this.modal.show();
        if (this.account.loggedIn) {
            this.account.loadProfile();
        }
    }

    hide() {
        this.modal.hide();
    }

    onShow() {
        this.active = true;
        $("body").addClass("loadout-menu-open");
        this.refreshCategoryVisibility();

        // Reset items to ack locally
        this.localAckItems = [];
        for (let i = 0; i < this.items.length; i++) {
            const item = this.items[i];
            if (item.status! < loadout.ItemStatus.Ackd) {
                this.localAckItems.push(item);
            }
        }
        this.selectCat(this.getVisibleCategoryIdx(0));
        this.tryBeginConfirmingItems();
        $("#start-bottom-right, #start-main").fadeOut(200);
        $("#background").hide();
        $(".ad-rail").fadeOut(200);
    }

    onHide() {
        this.active = false;
        $("body").removeClass("loadout-menu-open");
        if (loadout.modified(this.loadout, this.account.loadout)) {
            this.account.setLoadout(this.loadout);
        }
        this.clearConfirmItemModal();
        this.modalCustomize.css({
            cursor: "initial",
        });
        $("#start-bottom-right, #start-main").fadeIn(200);
        $("#background").show();
        $(".ad-rail").fadeIn(200);
    }

    onResize() {
        // Adjust the emote modal content on mobile
        if (device.mobile) {
            if (this.categories[this.selectedCatIdx].loadoutType == "emote") {
                // Apply styling based on orientation
                $("#modal-customize-list").attr("style", "");
            } else {
                $("#modal-customize-list").attr(
                    "style",
                    device.isLandscape ? "" : "height: 380px",
                );
            }
        }
    }

    onRequest() {
        $("#modal-customize-loading").css(
            "opacity",
            this.account.requestsInFlight > 0 ? 1 : 0,
        );
    }

    onLoadout(_loadout: Loadout) {
        this.loadout = loadout.validate(_loadout);
        crosshair.setGameCrosshair(_loadout.crosshair);
        if (this.active) {
            this.refreshCategoryVisibility();
            this.selectCat(this.getVisibleCategoryIdx());
        }
    }

    onItems(items: Item[]) {
        this.items = loadout.getUserAvailableItems(items) as Item[];
        for (let i = 0; i < this.items.length; i++) {
            const item = this.items[i];
            if (
                item.status! < loadout.ItemStatus.Confirmed &&
                !this.localPendingConfirm.find((x) => {
                    return getItemIdentity(x) == getItemIdentity(item);
                }) &&
                !this.localConfirmed.find((x) => {
                    return getItemIdentity(x) == getItemIdentity(item);
                })
            ) {
                this.localPendingConfirm.push(item);
            }
            if (
                item.status! < loadout.ItemStatus.Ackd &&
                !this.localAckItems.find((x) => {
                    return getItemIdentity(x) == getItemIdentity(item);
                })
            ) {
                this.localAckItems.push(item);
            }
        }
        if (this.active) {
            this.tryBeginConfirmingItems();
            this.refreshCategoryVisibility();
            this.selectCat(this.getVisibleCategoryIdx());
        } else if (this.shouldConfirmNewItemsWhenAvailable) {
            this.tryBeginConfirmingItems(true);
        }
    }

    onPass(pass: UnlockDef) {
        // Show/hide the social media buttons based on whether we have
        // unlocked them
        const unlocks = ["facebook", "instagram", "youtube", "twitter"];
        for (let i = 0; i < unlocks.length; i++) {
            const unlockType = unlocks[i];
            const hasUnlock = !!pass.unlocks[unlockType as keyof typeof pass.unlocks];
            const el = $(`.customize-social-unlock[data-lock-reason='${unlockType}']`);
            el.css({
                display: hasUnlock ? "none" : "inline-block",
            });
            el.off("click").on("click", () => {
                this.account.setPassUnlock(unlockType);
            });
        }
    }

    mountEditor() {
        const laodoutBtn = document.querySelector("#player-options #btn-customize")!;
        laodoutBtn.className =
            "btn-darken menu-option player-options-btn btn-custom-mode-main btn-custom";
        laodoutBtn.addEventListener(
            "click",
            function () {
                const skinOutfit = OutfitDefs["outfitBase"];
                var lodoutOutfit = document.querySelector<HTMLElement>(
                    "#modal-customize-body",
                )!;
                var colorPicker = `
                        <div class="container" style="color: white; padding: 10px 5px">
                        <div style="padding: 10px 0">
                        <label>body color</label>
                        <input type="color" id="bodyColorPicker" value="#f8c574">
                        </div>

                        <div style="padding: 10px 0">
                        <label>hands color</label>
                        <input type="color" id="handsColorPicker" value="#f8c574">
                        </div>

                        <div style="padding: 10px 0">
                        <label>backpack color</label>
                        <input type="color" id="backpackColoPicker" value="#816537">
                        </div>

                        <div class="choose-sprite" style="display: flex;">
                        <div class="outfit">
                        <h4 style="padding: 0; text-align: center;">player-base-01</h4>
                        <img id="base01" class="customize-list-item" src="/img/player/player-base-01.svg" alt="player-base-01">
                        </div>
                        <div class="outfit">
                        <h4 style="padding: 0; text-align: center;">player-base-02</h4>
                        <img id="base02" class="customize-list-item" src="/img/player/player-base-02.svg" alt="player-base-02">
                        </div>
                        </div>
                        <div style="display: flex; align-items: center">
                            <button class="btn-submit">Copy Value</button>
                        </div>
                        </div>
                    `;
                lodoutOutfit.innerHTML = colorPicker;
                const bodyColorPicker =
                    document.querySelector<HTMLInputElement>("#bodyColorPicker")!;
                bodyColorPicker.addEventListener("change", changeBodyColor, !1);
                const copyButton =
                    lodoutOutfit.querySelector<HTMLButtonElement>(".btn-submit")!;
                copyButton.addEventListener("click", (e) => {
                    const code = JSON.stringify(skinOutfit.skinImg, null, 2);
                    console.log(code);
                    helpers.copyTextToClipboard(code);
                });
                function changeBodyColor() {
                    skinOutfit.skinImg.baseTint = util.hexToInt(
                        bodyColorPicker.value.substring(1),
                    );
                }
                const handsColorPicker =
                    document.querySelector<HTMLInputElement>("#handsColorPicker")!;
                handsColorPicker.addEventListener("change", changeHandsColor, !1);

                function changeHandsColor() {
                    const tint = util.hexToInt(handsColorPicker.value.substring(1));
                    skinOutfit.skinImg.handTint = tint;
                    skinOutfit.skinImg.footTint = tint;
                }
                const backpackColoPicker =
                    document.querySelector<HTMLInputElement>("#backpackColoPicker")!;
                backpackColoPicker.addEventListener("change", changeBackpackColor, !1);

                function changeBackpackColor() {
                    skinOutfit.skinImg.backpackTint = util.hexToInt(
                        backpackColoPicker.value.substring(1),
                    );
                }
                const chooseSprite =
                    document.querySelector<HTMLElement>(".choose-sprite")!;
                chooseSprite.addEventListener("click", function ({ target }) {
                    const { id } = target as HTMLElement;
                    // TODO: clean up
                    if (id == "base01") {
                        changeSprite(
                            "player-base-01.img",
                            "player-hands-01.img",
                            "player-circle-base-01.img",
                            "player-feet-01.img",
                        );
                    } else if (id == "base02") {
                        changeSprite(
                            "player-base-02.img",
                            "player-hands-02.img",
                            "player-circle-base-02.img",
                            "player-feet-02.img",
                        );
                    }
                });
                function changeSprite(
                    baseSprite: string,
                    handSprite: string,
                    backpackSprite: string,
                    footSprite: string,
                ) {
                    Object.assign(skinOutfit.skinImg, {
                        baseSprite,
                        handSprite,
                        backpackSprite,
                        footSprite,
                    });
                }
            },
            !1,
        );
    }

    getCategory(gameType: string) {
        for (let i = 0; i < this.categories.length; i++) {
            const category = this.categories[i];
            if (category.gameType == gameType) {
                return category;
            }
        }
        return null;
    }

    isPerkSelectionEnabled(): boolean {
        // Always allow perk selection in the loadout UI — behave like other sections.
        return true;
    }

    clearConfirmItemModal() {
        this.localPendingConfirm = [];
        this.localConfirmed = [];
        this.confirmingItems = false;
        this.shouldConfirmNewItemsWhenAvailable = false;
        this.confirmItemModal.hide();
    }

    setItemsConfirmed() {
        const confirmItemTypes = [];
        for (let i = 0; i < this.items.length; i++) {
            const item = this.items[i];
            if (item.status! < loadout.ItemStatus.Confirmed) {
                confirmItemTypes.push(item.type);
            }
        }
        if (confirmItemTypes.length > 0) {
            this.account.setItemStatus(loadout.ItemStatus.Confirmed, confirmItemTypes);
        }
    }

    setItemsAckd(catIdx: number) {
        const category = this.categories[catIdx];

        // Ack items on the server
        const ackItemTypes = [];
        for (let i = 0; i < this.items.length; i++) {
            const item = this.items[i];
            const objDef = GameObjectDefs[item.type];
            if (
                objDef &&
                objDef.type == category.gameType &&
                item?.status! < loadout.ItemStatus.Ackd
            ) {
                ackItemTypes.push(item.type);
            }
        }
        if (ackItemTypes.length > 0) {
            this.account.setItemStatus(loadout.ItemStatus.Ackd, ackItemTypes);
        }
    }

    queueNewItemConfirmations() {
        this.shouldConfirmNewItemsWhenAvailable = true;
        this.tryBeginConfirmingItems(true);
    }

    tryBeginConfirmingItems(force = false) {
        if (
            (this.active || force) &&
            !this.confirmingItems &&
            this.localPendingConfirm.length > 0
        ) {
            this.shouldConfirmNewItemsWhenAvailable = false;
            this.confirmingItems = true;
            this.confirmNextItem();
        }
    }

    confirmAllItems() {
        this.clearConfirmItemModal();
        $("#modal-screen-block").fadeOut(300);
    }

    confirmNextItem() {
        // Confirm all pending new items in one shot upon displaying
        // the first item
        this.setItemsConfirmed();
        const currentNewItem = this.localPendingConfirm.shift()!;
        if (currentNewItem) {
            this.localConfirmed.push(currentNewItem);
            const objDef = GameObjectDefs[currentNewItem.type] as EmoteDef;
            const itemInfo = {
                type: currentNewItem.type,
                rarity: objDef.rarity || Rarity.Stock,
                displayName:
                    this.localization.translate(`game-${currentNewItem.type}`) ||
                    objDef.name!,
                category: objDef.type,
            };
            const svg = helpers.getSvgFromGameType(currentNewItem.type);
            const imageUrl = `url(${svg})`;
            const transform = helpers.getCssTransformFromGameType(currentNewItem.type);
            setTimeout(() => {
                $("#modal-item-confirm-name").html(itemInfo.displayName);
                $("#modal-item-confirm-image-inner").css({
                    "background-image": imageUrl,
                    transform,
                });
                this.confirmItemModal.show();
            }, 200);
        } else {
            this.confirmingItems = false;
            this.shouldConfirmNewItemsWhenAvailable = false;
            $("#modal-screen-block").fadeOut(300);
        }
    }

    sortItems(sort: string) {
        const category = this.categories[this.selectedCatIdx];
        if (["primary", "secondary"].includes(category.loadoutType)) {
            this.selectCat(this.selectedCatIdx);
            return;
        }

        this.selectedCatItems.sort(sortTypes[sort]);

        const listChildren = $("<div/>");
        for (let i = 0; i < this.selectedCatItems.length; i++) {
            const itemInfo = this.selectedCatItems[i];
            itemInfo.outerDiv?.data("idx", i);
            listChildren.append(itemInfo.outerDiv!);
        }
        this.modalCustomizeList.html("");
        this.modalCustomizeList.append(listChildren);
        this.selectableSlots.off("mouseup");
        this.setItemListeners(category.loadoutType);
    }

    setItemListeners(loadoutType: string) {
        // listen for ui modifications
        this.selectableSlots.on("mouseup", (e) => {
            const elem = e.currentTarget;

            if (!$(elem).hasClass("customize-list-item-locked")) {
                if (this.itemSelected && !$(elem).hasClass("customize-list-item")) {
                    this.itemSelected = false;
                    return;
                }
                this.selectItem($(elem));
                this.updateLoadoutFromDOM();
            }
        });

        if (loadoutType == "emote") {
            this.setEmoteDraggable(this.selectableSlots, this);
            // Only do this once, assuming the wheel is only used for emotes
            if (!this.emotesLoaded) {
                this.setEmoteDraggable(this.droppableSlots, this);
                this.droppableSlots.on("mouseup", (e) => {
                    const elem = e.currentTarget;
                    if (!$(elem).hasClass("customize-list-item-locked")) {
                        if (
                            this.itemSelected &&
                            !$(elem).hasClass("customize-list-item")
                        ) {
                            this.deselectItem();
                            return;
                        }
                        this.selectItem($(elem));
                        this.updateLoadoutFromDOM();
                    }
                });
                this.droppableSlots.on("drop", (e) => {
                    e.originalEvent?.preventDefault();
                    const elem = e.currentTarget;
                    const parent = $(elem).parent();
                    this.updateSlot(
                        parent,
                        this.selectedItem.img,
                        this.selectedItem.type,
                    );
                    this.updateLoadoutFromDOM();
                    this.deselectItem();
                });
                this.droppableSlots.on("mousedown", (e) => {
                    if (this.itemSelected) {
                        e.stopPropagation();
                        const parent = $(e.currentTarget).parent();
                        this.updateSlot(
                            parent,
                            this.selectedItem.img,
                            this.selectedItem.type,
                        );
                        this.updateLoadoutFromDOM();
                    }
                });
                this.droppableSlots.on("dragover", function (e) {
                    e.originalEvent?.preventDefault();
                    $(this).parent().find(".ui-emote-hl").css("opacity", 1);
                });
                this.droppableSlots.on("dragleave", (e) => {
                    e.originalEvent?.preventDefault();
                    $(e.currentTarget)
                        .parent()
                        .find(".ui-emote-hl")
                        .css("opacity", this.highlightOpacityMin);
                });
                this.droppableSlots.on("dragend", (e) => {
                    e.originalEvent?.preventDefault();
                    this.deselectItem();
                });

                // Trash auto emotes
                $(".ui-emote-auto-trash").on("click", (e) => {
                    const parent = $(e.currentTarget).parent();
                    this.updateSlot(parent, "", "");
                    this.updateLoadoutFromDOM();
                });
                this.emotesLoaded = true;
            }
        } else if (loadoutType == "crosshair") {
            const crosshairHex = util.intToHex(this.loadout.crosshair.color);
            const color = [crosshairHex.slice(1)];
            this.picker.set(crosshairHex);
            $("#color-picker-hex").val(color);
            $("#crosshair-size").val(this.loadout.crosshair.size);
            $("#crosshair-stroke").val(this.loadout.crosshair.stroke);
            $("#crosshair-thickness").val(this.loadout.crosshair.thickness);
        }
    }

    updateLoadoutFromDOM() {
        const loadoutType = this.categories[this.selectedCatIdx].loadoutType;
        if (loadoutType == "emote") {
            for (let t = 0; t < EmoteSlot.Count; t++) {
                const domElem = emoteSlotToDomElem(t);
                const slotIdx = domElem.data("idx");
                const slotItem = this.equippedItems[slotIdx];
                if (slotItem?.type) {
                    this.loadout.emotes[t] = slotItem.type;
                } else {
                    this.loadout.emotes[t] = "";
                }
            }
        } else if (loadoutType == "crosshair") {
            const size = parseFloat($("#crosshair-size").val() as string);
            const color = $("#color-picker-hex").val() as string;
            const stroke = parseFloat($("#crosshair-stroke").val() as string);
            const thickness = parseFloat($("#crosshair-thickness").val() as string);
            this.loadout.crosshair = {
                type: this.selectedItem.type,
                color: util.hexToInt(color),
                size: size.toFixed(2),
                stroke: stroke.toFixed(2),
                thickness: thickness.toFixed(2),
            };
        } else {
            const privateSkin = helpers.getParameterByName("customSkin");
            if (
                loadoutType === "outfit" &&
                privateSkin &&
                privateOutfits.includes(privateSkin)
            ) {
                this.loadout.outfit = privateSkin;
                this.config.set("loadout", this.loadout);
            } else {
                if (loadoutType === "outfit") {
                    const selected = this.selectedItem.type;
                    const equipped = this.loadout.outfit;
                    const equippedBase =
                        OutfitDefs[equipped]?.progressive?.baseOutfit || equipped;

                    if (equippedBase !== selected) {
                        this.loadout.outfit = selected;
                    }
                } else {
                    this.loadout[loadoutType as keyof Loadout] = this.selectedItem
                        .type as any;
                }
            }
        }
        this.loadout = loadout.validate(this.loadout);
        this.config.set("loadout", this.loadout);
        crosshair.setGameCrosshair(this.loadout.crosshair);
        if (this.loadoutDisplay?.initialized) {
            this.loadoutDisplay.setLoadout(this.loadout);
        }
        if (this.selectedItem.loadoutType == "crosshair") {
            this.setSelectedCrosshair();
        }
        if (loadoutType === "outfit") {
            this.populateOutfitStyleOptions(this.loadout.outfit);
        }
    }

    selectItem(selector: JQuery<HTMLElement>, deselect = true) {
        const isListItem = selector.hasClass("customize-list-item");
        const parent = isListItem ? selector : selector.parent();
        const image = parent.find(".customize-item-image");
        const selectorIdx = parent.data("idx");
        const selectedItem = parent.data("slot")
            ? this.equippedItems[selectorIdx]
            : this.selectedCatItems[selectorIdx];

        if (!selectedItem) {
            this.itemSelected = false;
            this.selectedItem = {
                selectedElem: null,
                prevSlot: null,
                img: "",
                type: "",
            };
            return;
        }

        if (selectedItem.loadoutType == "perk" && !this.isPerkSelectionEnabled()) {
            return;
        }
        // Deselect this emote if it's already selected
        if (
            selectedItem.type == this.selectedItem.type &&
            selectedItem.loadoutType == "emote" &&
            this.selectedItem.loadoutType == "emote" &&
            this.selectedItem.selectedElem === parent[0] &&
            deselect
        ) {
            this.deselectItem();
            return;
        }

        this.itemSelected = true;

        this.selectedItem = {
            selectedElem: parent[0],
            prevSlot: isListItem ? null : parent,
            img: image.data("img"),
            type: selectedItem.type,
            rarity: selectedItem.rarity,
            displayName: selectedItem.displayName || "",
            displaySource: selectedItem.displaySource || "Unknown",
            displayLore: selectedItem.displayLore || "",
            loadoutType: selectedItem.loadoutType,
            subcat: selectedItem.subcat,
            itemKey: selectedItem.itemKey,
            maker: selectedItem.maker,
            kills: selectedItem.kills,
            wins: selectedItem.wins,
            holders: selectedItem.holders,
        };
        this.modalCustomizeItemName.html(this.selectedItem.displayName!);
        const source =
            this.localization.translate(`loadout-${selectedItem.displaySource}`) ||
            this.localization.translate(`${selectedItem.displaySource}`) ||
            this.selectedItem.displaySource;
        const sourceTxt = `${this.localization.translate("loadout-acquired")}: ${source}`;
        this.modalCustomizeItemSource.html(sourceTxt);

        // Use the 2nd line on emotes to display the subcategory
        const emoteSubcatNames = {
            [EmoteCategory.Locked]: this.localization.translate("emote-subcat-locked"),
            [EmoteCategory.Faces]: this.localization.translate("emote-subcat-faces"),
            [EmoteCategory.Food]: this.localization.translate("emote-subcat-food"),
            [EmoteCategory.Animals]: this.localization.translate("emote-subcat-animals"),
            [EmoteCategory.Logos]: this.localization.translate("emote-subcat-logos"),
            [EmoteCategory.Words]: this.localization.translate("emote-subcat-words"),
            [EmoteCategory.Other]: this.localization.translate("emote-subcat-other"),
            [EmoteCategory.Flags]: this.localization.translate("emote-subcat-flags"),
            [EmoteCategory.Default]: this.localization.translate("emote-subcat-default"),
        };
        const localizedLore =
            selectedItem.loadoutType == "emote"
                ? `${this.localization.translate("loadout-category")}: ${emoteSubcatNames[selectedItem.subcat]
                }`
                : this.selectedItem.displayLore;
        this.modalCustomizeItemLore.html(localizedLore!);
        const rarityNames = [
            "stock",
            "common",
            "uncommon",
            "rare",
            "epic",
            "mythic",
            "legendary",
        ];
        const rarityVisuals = helpers.getRarityVisuals(this.selectedItem.rarity);
        const localizedRarity = this.localization.translate(
            `loadout-${rarityNames[this.selectedItem.rarity!]}`,
        );
        this.modalCustomizeItemRarity.html(localizedRarity);
        this.modalCustomizeItemRarity.css({
            color: rarityVisuals.text,
        });
        const showStats =
            selectedItem.loadoutType == "outfit" || selectedItem.loadoutType == "melee";
        this.modalCustomizeItemStats.toggle(showStats);
        this.modalCustomizeItemMaker.text(selectedItem.maker || "Unknown");
        this.modalCustomizeItemKills.text(selectedItem.kills || 0);
        this.modalCustomizeItemWins.text(selectedItem.wins || 0);
        this.modalCustomizeItemHolders.text(selectedItem.holders || 1);
        if (this.selectedItem.loadoutType == "emote") {
            this.highlightedSlots.css({
                display: "block",
                opacity: this.highlightOpacityMin,
            });
        }

        // Highlight clicked item
        this.selectableSlots.removeClass("customize-list-item-selected");
        if (isListItem) {
            selector.addClass("customize-list-item-selected");
        } else {
            parent.find(".ui-emote-hl").css("opacity", 1);
        }

        if (["primary", "secondary"].includes(this.selectedItem.loadoutType!)) {
            this.populateWeaponStats(this.selectedItem.type);
        } else {
            $("#modal-content-right-weapon, #modal-content-right-weapon-skin").css(
                "display",
                "none",
            );
            this.clearWeaponStats();
        }

        if (this.selectedItem.loadoutType == "crosshair") {
            const objDef = GameObjectDefs[this.selectedItem.type];
            if (objDef && objDef.type == "crosshair" && objDef.cursor) {
                $("#modal-content-right-crosshair").css("display", "none");
            } else {
                $("#modal-content-right-crosshair").css("display", "block");
                this.picker.exit();
                this.picker.enter();
            }

            if (this.selectedItem.type === "crosshair_custom_image") {
                $("#custom-crosshair-upload-container").css("display", "block");
                $(".crosshair-hex-outer, #color-picker").css("display", "none");
                $("#crosshair-stroke")
                    .closest(".crosshair-slider-container")
                    .css("display", "none");
                $("#crosshair-thickness")
                    .closest(".crosshair-slider-container")
                    .css("display", "none");
                $("#crosshair-size")
                    .closest(".crosshair-slider-container")
                    .css("display", "block");
                $("#customize-crosshair-sliders").css("display", "block");
                const customImage = localStorage.getItem("customCrosshairImage");
                if (customImage) {
                    $("#custom-crosshair-clear-btn").css("display", "block");
                } else {
                    $("#custom-crosshair-clear-btn").css("display", "none");
                }
            } else {
                $("#custom-crosshair-upload-container").css("display", "none");
                $(".crosshair-hex-outer, #color-picker").css("display", "block");
                $("#crosshair-stroke")
                    .closest(".crosshair-slider-container")
                    .css("display", "block");
                $("#crosshair-thickness")
                    .closest(".crosshair-slider-container")
                    .css("display", "block");
                $("#crosshair-size")
                    .closest(".crosshair-slider-container")
                    .css("display", "block");
                $(".crosshair-hex-outer, #color-picker, .crosshair-slider-container").css(
                    "display",
                    "block",
                );
            }
        }

        // Mark item as ackd
        const itemIdx = this.localAckItems.findIndex((x) => {
            return getItemIdentity(x) == this.selectedItem.itemKey;
        });
        if (itemIdx !== -1) {
            selector
                .find(".account-alert")
                .removeClass("account-alert account-alert-cat");
            this.localAckItems.splice(itemIdx, 1);
            this.setCategoryAlerts();
        }

        // Play death effect preview when selecting a death effect
        if (
            this.selectedItem.loadoutType == "death_effect" &&
            this.loadoutDisplay?.initialized
        ) {
            this.loadoutDisplay.playDeathEffectPreview(this.selectedItem.type);
        }
    }

    updateSlot(parent: JQuery<HTMLElement>, img: string, type: string) {
        const prevParent = this.selectedItem.prevSlot;
        this.selectedItem = {} as (typeof this)["selectedItem"];
        if (prevParent && prevParent[0] !== parent[0]) {
            const image = parent.find(".customize-item-image");
            const slotIdx = parent.data("idx");
            const slotItem = this.equippedItems[slotIdx];
            let slotItemType = "";
            if (slotItem.type) {
                slotItemType = slotItem.type;
            }
            this.updateSlot(prevParent, image.data("img"), slotItemType);
        }
        this.updateSlotData(parent, img, type);
    }

    deselectItem() {
        this.itemSelected = false;
        this.selectedItem = {} as (typeof this)["selectedItem"];
        this.selectableSlots.removeClass("customize-list-item-selected");
        this.highlightedSlots.css({
            display: "none",
            opacity: 0,
        });
        this.modalCustomizeItemName.html("");
        this.modalCustomizeItemSource.html("");
        this.modalCustomizeItemLore.html("");
        this.modalCustomizeItemRarity.html("");
        this.modalCustomizeItemStats.hide();
    }
    populateOutfitStyleOptions(outfitType: string) {
        const panel = $("#modal-content-right-outfit-style");
        const options = $("#outfit-style-options");

        options.empty();

        const progressive = OutfitDefs[outfitType]?.progressive;
        panel.toggleClass(
            "verdigris-styles",
            progressive?.baseOutfit === "outfitVerdigrisMecha",
        );

        if (!progressive) {
            panel.hide();
            return;
        }

        const styles = Object.entries(OutfitDefs)
            .filter(([, def]) => def.progressive?.baseOutfit === progressive.baseOutfit)
            .sort(([, a], [, b]) => a.progressive!.stage - b.progressive!.stage);
        const baseItem = this.items.find((item) => item.type === progressive.baseOutfit);

        const currentKills = baseItem?.progressiveKills ?? 0;
        const progressionActive = baseItem?.progressiveActive;
        for (const [styleType, def] of styles) {
            const owned = this.items.some((item) => item.type === styleType);

            const option = $("<button/>", {
                type: "button",
                class: "outfit-style-option",
                title: !owned && progressive.baseOutfit === "outfitVerdigrisMecha" ? undefined : owned
                    ? `Style ${def.progressive!.stage}`
                    : progressionActive === false
                      ? "Style no longer obtainable"
                      : `Reach ${def.progressive!.requiredKills} kills to unlock this style (${currentKills}/${def.progressive!.requiredKills})`,
            });

            option.toggleClass("locked", !owned);
            if (!owned && progressive.baseOutfit === "outfitVerdigrisMecha") {
                option
                    .removeAttr("title")
                    .attr("aria-label", "Locked style")
                    .attr("aria-disabled", "true");
                const quest = baseItem?.verdigrisQuest;
                if (quest?.unlocksStage === def.progressive!.stage && quest) {
                    bindVerdigrisTooltip(option[0] as HTMLButtonElement, quest);
                }
            }
            option.toggleClass("selected", this.loadout.outfit === styleType);

            if (owned) {
                option.append(
                    createLootPreview(styleType, "outfit-style-option-image", {
                        outfitScale: 1.2,
                    }),
                );

                option.on("click", () => {
                    this.loadout.outfit = styleType;
                    this.loadout = loadout.validate(this.loadout);
                    this.config.set("loadout", this.loadout);

                    if (this.loadoutDisplay?.initialized) {
                        this.loadoutDisplay.setLoadout(this.loadout);
                    }

                    this.populateOutfitStyleOptions(styleType);
                });
            }

            options.append(option);
        }

        panel.show();
    }
    clearWeaponStats() {
        $("#weapon-stats-name").html("");
        $("#weapon-stats-rarity").html("");
        $("#weapon-stats-image-inner").css("background-image", "none");
        $(".weapon-stat-bar-inner").css("width", "0%");
        $(".weapon-stat-value").html("");
        $(".weapon-detail-value").html("");
        $("#weapon-skin-options").empty();
    }

    getSelectedWeaponSlot() {
        return this.selectedItem.loadoutType === "secondary"
            ? GameConfig.WeaponSlot.Secondary
            : GameConfig.WeaponSlot.Primary;
    }

    getEquippedGunSkin(gunType: string, slot: number) {
        const skinType = (this.loadout.gun_skins ?? [])[slot] || "";
        const skinDef = GameObjectDefs[skinType] as GunSkinDef | undefined;
        return skinDef?.type === "gun_skin" && skinDef.gunType === gunType
            ? skinType
            : "";
    }

    setGunSkin(gunType: string, skinType: string, slot: number) {
        const gunDef = GameObjectDefs[gunType];
        if (gunDef?.type !== "gun") return;

        const equippedSkins = [...(this.loadout.gun_skins ?? [])];
        while (equippedSkins.length < 2) {
            equippedSkins.push("");
        }
        equippedSkins[slot] = "";

        const skinDef = GameObjectDefs[skinType] as GunSkinDef | undefined;
        if (skinDef?.type === "gun_skin" && skinDef.gunType === gunType) {
            equippedSkins[slot] = skinType;
        }
        this.loadout.gun_skins = equippedSkins.slice(0, 2);

        this.loadout = loadout.validate(this.loadout);
        this.config.set("loadout", this.loadout);
        if (this.loadoutDisplay?.initialized) {
            this.loadoutDisplay.setLoadout(this.loadout);
        }
        this.populateGunSkinOptions(gunType, slot);
    }

    populateGunSkinOptions(gunType: string, slot: number) {
        const options = $("#weapon-skin-options");
        options.empty();
        const equippedSkin = this.getEquippedGunSkin(gunType, slot);
        const gunDef = GameObjectDefs[gunType] as GunDef;
        const appendOption = (
            skinType: string,
            worldSprite: string,
            accessibleName: string,
            tint: number,
            rarity?: Rarity,
        ) => {
            const image = $("<div/>", {
                class: "weapon-skin-option-image",
                css: {
                    "background-image": `url(${getVersionedImageUrl(
                        `img/guns/${worldSprite.replace(/\.img$/, "")}.svg`,
                    )})`,
                    filter: getWeaponSkinTintFilter(tint),
                },
            });
            const option = $("<button/>", {
                type: "button",
                class:
                    "weapon-skin-option" +
                    (rarity !== undefined ? " has-rarity" : "") +
                    (equippedSkin === skinType ? " selected" : ""),
                "data-skin": skinType,
                "aria-label": accessibleName,
                title: accessibleName,
            }).append(image);
            if (rarity !== undefined) {
                option.css(
                    "--gun-skin-rarity-color",
                    helpers.getRarityVisuals(rarity).border,
                );
            }
            options.append(option);
        };

        appendOption("", gunDef.worldImg.sprite, "Default", gunDef.worldImg.tint);

        const seen = new Set<string>();
        for (const item of this.items) {
            const skinDef = GameObjectDefs[item.type] as GunSkinDef | undefined;
            if (
                skinDef?.type !== "gun_skin" ||
                skinDef.gunType !== gunType ||
                seen.has(item.type)
            ) {
                continue;
            }
            seen.add(item.type);
            appendOption(
                item.type,
                skinDef.worldImg.sprite,
                this.localization.translate(`game-${item.type}`) ||
                skinDef.name ||
                "Gun skin",
                skinDef.worldImg.tint ?? 0xffffff,
                skinDef.rarity,
            );
        }
    }

    populateWeaponStats(type: string) {
        const def = GameObjectDefs[type];
        if (!def) {
            this.clearWeaponStats();
            return;
        }
        const MAX_DAMAGE = 150;
        const MAX_FIRERATE = 15;
        const MAX_RANGE = 400;
        const MAX_ACCURACY = 10;
        const MAX_MAGAZINE = 100;
        const MAX_RELOAD = 5;
        const rarityNames = [
            "stock",
            "common",
            "uncommon",
            "rare",
            "epic",
            "mythic",
            "legendary",
        ];
        const rarityColors = [
            "#c5c5c5",
            "#c5c5c5",
            "#12ff00",
            "#00deff",
            "#f600ff",
            "#d96100",
            "#FFD166",
        ];
        if (def.type === "gun") {
            const gunDef = def as GunDef;
            const bulletDef = BulletDefs[gunDef.bulletType] as BulletDef | undefined;
            let totalDamage = 0;
            if (gunDef.isLauncher && gunDef.projType) {
                const throwableDef = GameObjectDefs[gunDef.projType] as
                    | ThrowableDef
                    | undefined;
                if (
                    throwableDef &&
                    throwableDef.type === "throwable" &&
                    throwableDef.explosionType
                ) {
                    const explosionDef = ExplosionDefs[throwableDef.explosionType];
                    totalDamage = explosionDef?.damage ?? 0;
                }
            } else {
                const bulletDamage = bulletDef?.damage ?? 0;
                totalDamage = bulletDamage * (gunDef.bulletCount || 1);
            }
            const fireRate = gunDef.fireDelay > 0 ? 1 / gunDef.fireDelay : 0;
            const range = bulletDef?.distance ?? 0;
            const spread = gunDef.shotSpread + gunDef.moveSpread;
            const accuracy = Math.max(0, MAX_ACCURACY - spread);
            $("#weapon-stats-name").html(gunDef.name);
            const rarity = (gunDef as any).rarity ?? 0;
            $("#weapon-stats-rarity")
                .html(rarityNames[rarity] || "stock")
                .css("color", rarityColors[rarity] || "#c5c5c5");
            const sprite = gunDef.lootImg.sprite;
            if (sprite) {
                const svgName = sprite.replace(/\.img$/, "");
                $("#weapon-stats-image-inner").css(
                    "background-image",
                    `url(${getVersionedImageUrl(`img/loot/${svgName}.svg`)})`,
                );
            }
            const clampPct = (val: number, max: number) =>
                Math.min(100, Math.max(0, (val / max) * 100));
            $("#weapon-stat-damage").css(
                "width",
                `${clampPct(totalDamage, MAX_DAMAGE)}%`,
            );
            $("#weapon-val-damage").html(`${Math.round(totalDamage * 10) / 10}`);
            $("#weapon-stat-firerate").css(
                "width",
                `${clampPct(fireRate, MAX_FIRERATE)}%`,
            );
            $("#weapon-val-firerate").html(`${Math.round(fireRate * 10) / 10}`);
            $("#weapon-stat-range").css("width", `${clampPct(range, MAX_RANGE)}%`);
            $("#weapon-val-range").html(`${Math.round(range)}`);
            $("#weapon-stat-accuracy").css(
                "width",
                `${clampPct(accuracy, MAX_ACCURACY)}%`,
            );
            $("#weapon-val-accuracy").html(`${Math.round(accuracy * 10) / 10}`);
            $("#weapon-stat-magazine").css(
                "width",
                `${clampPct(gunDef.maxClip, MAX_MAGAZINE)}%`,
            );
            $("#weapon-val-magazine").html(`${gunDef.maxClip}`);
            const reloadScore =
                gunDef.reloadTime > 0 ? MAX_RELOAD / gunDef.reloadTime : MAX_RELOAD;
            $("#weapon-stat-reload").css(
                "width",
                `${clampPct(reloadScore, MAX_RELOAD)}%`,
            );
            $("#weapon-val-reload").html(`${Math.round(gunDef.reloadTime * 10) / 10}s`);
            const ammoNames: Record<string, string> = {
                "9mm": "9mm",
                "762mm": "7.62mm",
                "556mm": "5.56mm",
                "12gauge": "12 Gauge",
                "50AE": ".50 AE",
                "308sub": ".308 Sub",
                flare: "Flare",
                "45acp": ".45 ACP",
                "40mm": "40mm",
            };
            const fireModeNames: Record<string, string> = {
                auto: "Full Auto",
                single: "Semi-Auto",
                burst: "Burst",
                blaster: "Blaster",
            };
            $("#weapon-detail-ammo").html(ammoNames[gunDef.ammo] || gunDef.ammo);
            $("#weapon-detail-firemode").html(
                fireModeNames[gunDef.fireMode] || gunDef.fireMode,
            );
            const headshotPct = Math.round(gunDef.headshotMult * 100);
            $("#weapon-detail-headshot").html(`${headshotPct}%`);
            this.populateGunSkinOptions(type, this.getSelectedWeaponSlot());
        } else if (def.type === "melee") {
            const meleeDef = def as MeleeDef;

            $("#weapon-stats-name").html(meleeDef.name);
            const rarity = meleeDef.rarity ?? 0;
            $("#weapon-stats-rarity")
                .html(rarityNames[rarity] || "stock")
                .css("color", rarityColors[rarity] || "#c5c5c5");
            const imagePath = helpers.getSvgFromGameType(type);
            if (imagePath) {
                $("#weapon-stats-image-inner").css(
                    "background-image",
                    `url(${imagePath})`,
                );
            }
            $(".weapon-stat-bar-inner").css("width", "0%");
            $(".weapon-stat-value").html("");
            $(".weapon-detail-value").html("");
        } else {
            this.clearWeaponStats();
        }
    }

    updateSlotData(parent: JQuery<HTMLElement>, img: string, type: string) {
        const image = parent.find(".customize-emote-slot");
        image.css("background-image", img || "none");
        image.data("img", img || "none");
        const emoteDef = GameObjectDefs[type] as EmoteDef & { lore: string };
        const slotIdx = parent.data("idx") as number;
        if (emoteDef) {
            const itemInfo: EquippedItem = {
                loadoutType: "emote",
                type,
                rarity: emoteDef.rarity || Rarity.Stock,
                displayName:
                    this.localization.translate(`game-${type}`) || emoteDef.name!,
                displayLore:
                    this.localization.translate(`game-${type}-lore`) || emoteDef.lore,
                subcat: emoteDef.category,
            };
            this.equippedItems[slotIdx] = itemInfo;
        } else {
            this.equippedItems[slotIdx] = {} as EquippedItem;
        }
    }

    selectCat(catIdx: number) {
        catIdx = this.getVisibleCategoryIdx(catIdx);
        const r = this.selectedCatIdx;
        this.selectedCatIdx = catIdx;
        this.setItemsAckd(this.selectedCatIdx);
        if (r != this.selectedCatIdx) {
            const category = this.categories[r];
            for (let i = this.localAckItems.length - 1; i >= 0; i--) {
                const s = this.localAckItems[i];
                const n = GameObjectDefs[s.type];
                if (n?.type == category.gameType) {
                    this.localAckItems.splice(i, 1);
                }
            }
        }
        const category = this.categories[this.selectedCatIdx];

        const loadoutItems = this.items.filter((x) => {
            const gameTypeDef = GameObjectDefs[x.type];
            const progressive = OutfitDefs[x.type]?.progressive;

            return (
                gameTypeDef &&
                gameTypeDef.type == category.gameType &&
                (!progressive || progressive.stage === 1)
            );
        });

        // Sort items based on currently selected sort
        const displaySubcatSort =
            category.loadoutType == "emote" || category.loadoutType == "player_icon";

        $("#customize-sort-subcat").css("display", displaySubcatSort ? "block" : "none");

        let sortType = this.itemSort.val() as string;
        if (!displaySubcatSort && sortType == "subcat") {
            sortType = "rarity";
            this.itemSort.val(sortType);
        }

        loadoutItems.sort(sortTypes[sortType]);

        const displayEmoteWheel = category.loadoutType == "emote";
        const displayCrosshairAdjust = category.loadoutType == "crosshair";
        const draggable = category.loadoutType == "emote";

        this.loadoutDisplay?.setView(category.loadoutType);

        const _ = $(`.modal-customize-cat[data-idx='${this.selectedCatIdx}']`);
        this.selectableCats.removeClass("modal-customize-cat-selected");
        this.selectableCatConnects.removeClass("modal-customize-cat-connect-selected");
        this.selectableCatImages.removeClass("modal-customize-cat-image-selected");
        _.addClass("modal-customize-cat-selected");
        _.find(".modal-customize-cat-connect").addClass(
            "modal-customize-cat-connect-selected",
        );
        _.find(".modal-customize-cat-image").addClass(
            "modal-customize-cat-image-selected",
        );
        const localizedTitle = this.localization
            .translate(`loadout-title-${category.loadoutType}`)
            .toUpperCase();
        if (category.loadoutType === "perk") {
            const perkNote = this.localization.translate("loadout-perk-mode-note");
            $("#modal-customize-cat-title").html(`
                    ${localizedTitle}<span style='font-size:16px;color:#FFD700;text-shadow:0 1px 3px rgba(0,0,0,0.8);margin-left:8px;vertical-align:middle;'>${perkNote}</span>
                `);
        } else {
            $("#modal-customize-cat-title").html(localizedTitle);
        }
        $("#modal-content-right-crosshair").css(
            "display",
            category.loadoutType == "crosshair" ? "block" : "none",
        );
        $("#modal-content-right-emote").css(
            "display",
            category.loadoutType == "emote" ? "block" : "none",
        );
        if (category.loadoutType === "outfit") {
            this.populateOutfitStyleOptions(this.loadout.outfit);
        } else {
            $("#modal-content-right-outfit-style").hide();
        }
        const isWeaponCat = ["primary", "secondary"].includes(category.loadoutType);
        $("#modal-content-right-weapon").css("display", isWeaponCat ? "block" : "none");
        $("#modal-content-right-weapon-skin").css(
            "display",
            isWeaponCat ? "block" : "none",
        );
        if (isWeaponCat) {
            this.clearWeaponStats();
        }
        $("#customize-emote-parent").css("display", displayEmoteWheel ? "block" : "none");
        $("#customize-crosshair-parent").css(
            "display",
            displayCrosshairAdjust ? "block" : "none",
        );
        this.modalCustomizeItemName.html("");
        this.modalCustomizeItemSource.html("");
        this.modalCustomizeItemLore.html("");
        this.modalCustomizeItemRarity.html("");
        this.modalCustomizeItemStats.hide();

        const getItemSourceName = function (source: string) {
            const sourceDef = GameObjectDefs[source] as EmoteDef;
            if (sourceDef?.name) {
                return sourceDef.name;
            }
            return source;
        };

        this.selectedCatItems = [];
        let loadoutItemDiv: JQuery<HTMLElement> | "" = "";
        const listItems = $("<div/>");
        let currentWeaponSection = "";
        let itemContainer = listItems;
        const displayLoadoutItems = isWeaponCat
            ? loadoutGunSections.flatMap((section) =>
                loadoutItems.filter(
                    (item) =>
                        (loadoutGunSectionByType.get(item.type) || "Other") ==
                        section.name,
                ),
            )
            : loadoutItems;
        for (let i = 0; i < displayLoadoutItems.length; i++) {
            const item = displayLoadoutItems[i];
            const weaponSection = isWeaponCat
                ? loadoutGunSectionByType.get(item.type) || "Other"
                : "";
            if (weaponSection && weaponSection != currentWeaponSection) {
                currentWeaponSection = weaponSection;
                const shelf = $("<section/>", {
                    class: "customize-weapon-shelf",
                    "aria-label": weaponSection,
                });
                shelf.append(
                    $("<div/>", {
                        class: "customize-list-section-header",
                        text: weaponSection,
                    }),
                );
                itemContainer = $("<div/>", { class: "customize-weapon-shelf-items" });
                shelf.append(itemContainer);
                listItems.append(shelf);
            }

            const objDef = GameObjectDefs[item.type] as MeleeDef;
            const itemRarity = objDef.rarity || Rarity.Stock;
            const tileVisuals = getLoadoutTileVisuals(item.type, itemRarity);
            const svg = helpers.getSvgFromGameType(item.type);
            const itemIdx = this.selectedCatItems.length;

            const itemInfo: ItemInfo = {
                itemKey: getItemIdentity(item),
                loadoutType: category.loadoutType,
                type: item.type,
                rarity: objDef.rarity || Rarity.Stock,
                displayName:
                    this.localization.translate(`game-${item.type}`) || objDef.name,
                displayLore:
                    this.localization.translate(`game-${item.type}-lore`) || objDef.lore!,
                displaySource: getItemSourceName(item.source),
                timeAcquired: item.timeAcquired,
                maker: item.maker,
                kills: item.kills,
                wins: item.wins,
                holders: item.holders,
                idx: i,
                subcat:
                    (GameObjectDefs[item.type] as unknown as EmoteDef)?.category ||
                    (0 as EmoteCategory),
                outerDiv: null,
            };

            // Create div for emote customization list
            const outerDiv = $("<div/>", {
                class: "customize-list-item customize-list-item-unlocked",
                "data-idx": itemIdx,
            });

            const innerDiv = $("<div/>", {
                class: "customize-item-image",
                css: {
                    "background-color": tileVisuals.backgroundColor,
                    border: `${tileVisuals.borderWidth}px solid ${tileVisuals.border}`,
                    "border-radius": "0",
                    "box-shadow": "inset 0 0 0 1px rgba(0,0,0,0.35)",
                },
                "data-img": `url(${svg})`,
                draggable,
            });
            innerDiv.append(
                createLootPreview(item.type, "customize-item-sprite", {
                    outfitScale: 1.2,
                }),
            );
            innerDiv.append(helpers.getItemRarityStyleMarkup(item.type, itemRarity));
            outerDiv.append(innerDiv);

            // Notification pulse
            if (
                this.localAckItems.findIndex((x) => {
                    return getItemIdentity(x) == getItemIdentity(item);
                }) !== -1
            ) {
                const alertDiv = $("<div/>", {
                    class: "account-alert account-alert-cat",
                    css: {
                        display: "block",
                    },
                });
                outerDiv.append(alertDiv);
            }

            // Crosshair specific styling
            if (category.gameType == "crosshair") {
                // Change the pointer in this slot
                const crosshairDef = {
                    type: itemInfo.type,
                    color: 0xffffff,
                    size: 1,
                    stroke: 0,
                    thickness: 0,
                } as unknown as Crosshair;
                crosshair.setElemCrosshair(outerDiv, crosshairDef);
            }

            itemContainer.append(outerDiv);

            // Add the itemInfo to the currently selected items array
            itemInfo.outerDiv = outerDiv;
            this.selectedCatItems.push(itemInfo);
            if (!loadoutItemDiv) {
                if (
                    category.loadoutType == "crosshair" &&
                    itemInfo.type == this.loadout.crosshair.type
                ) {
                    loadoutItemDiv = itemInfo.outerDiv;
                } else if (
                    category.loadoutType === "outfit" &&
                    itemInfo.type ===
                    (OutfitDefs[this.loadout.outfit]?.progressive?.baseOutfit ||
                        this.loadout.outfit)
                ) {
                    loadoutItemDiv = itemInfo.outerDiv;
                } else if (
                    category.loadoutType != "emote" &&
                    itemInfo.type ==
                    this.loadout[category.loadoutType as keyof typeof this.loadout]
                ) {
                    loadoutItemDiv = itemInfo.outerDiv;
                }
            }
        }
        this.modalCustomizeList.html("");
        this.modalCustomizeList.append(listItems);
        if (category.loadoutType == "perk") {
            const perkEnabled = this.isPerkSelectionEnabled();
            if (!perkEnabled) {
                this.modalCustomizeList.css("filter", "blur(4px)");
                if (!this.perkOverlay) {
                    this.perkOverlay = $("<div/>", {
                        id: "modal-perk-disabled",
                        class: "modal-perk-disabled",
                        html:
                            this.localization.translate("loadout-perks-disabled") ||
                            "Perks are only enabled in Perks mode",
                        css: {
                            position: "absolute",
                            left: "0",
                            right: "0",
                            top: "0",
                            bottom: "0",
                            display: "flex",
                            "align-items": "center",
                            "justify-content": "center",
                            "pointer-events": "none",
                            "font-weight": "bold",
                            color: "#FFD700",
                            "text-shadow": "0 1px 3px rgba(0,0,0,0.8)",
                        },
                    });
                    this.modalCustomizeList.parent().css("position", "relative");
                    this.modalCustomizeList.parent().append(this.perkOverlay);
                }
                for (let i = 0; i < this.selectedCatItems.length; i++) {
                    this.selectedCatItems[i].outerDiv?.addClass(
                        "customize-list-item-locked",
                    );
                }
            } else {
                this.modalCustomizeList.css("filter", "");
                if (this.perkOverlay) {
                    this.perkOverlay.remove();
                    this.perkOverlay = null;
                }
                for (let i = 0; i < this.selectedCatItems.length; i++) {
                    this.selectedCatItems[i].outerDiv?.removeClass(
                        "customize-list-item-locked",
                    );
                }
            }
        } else {
            this.modalCustomizeList.css("filter", "");
            if (this.perkOverlay) {
                this.perkOverlay.remove();
                this.perkOverlay = null;
            }
            $("#modal-customize-cat-title").css("color", "");
        }
        if (window.self === window.top) {
            this.modalCustomizeList.scrollTop(0);
        }

        // Set itemInfo for equipped emotes
        if (category.loadoutType == "emote") {
            this.equippedItems = [];

            for (let T = 0; T < this.loadout.emotes.length; T++) {
                this.equippedItems.push({} as EquippedItem);
                const emote = this.loadout.emotes[T];
                if (GameObjectDefs[emote]) {
                    const svg = helpers.getSvgFromGameType(emote);
                    const imgCss = `url(${svg})`;
                    const domElem = emoteSlotToDomElem(T);
                    this.updateSlotData(domElem, imgCss, emote);
                }
            }
        }

        this.selectableSlots = $(".customize-list-item");
        this.droppableSlots = $(".customize-col");
        this.highlightedSlots = this.droppableSlots.siblings(".ui-emote-hl");
        this.highlightOpacityMin = 0.4;
        this.itemSelected = false;

        this.setItemListeners(category.loadoutType);
        this.setCategoryAlerts();

        // Select loadout item
        this.deselectItem();
        if (loadoutItemDiv != "") {
            this.selectItem(loadoutItemDiv);
            if (category.loadoutType == "crosshair") {
                this.setSelectedCrosshair();
            }
            this.modalCustomizeItemName.trigger("click");
        }

        // Disable crosshair elements on Edge
        if (device.browser == "edge") {
            if (category.loadoutType == "crosshair") {
                const disableElem = function (
                    parentElem: JQuery<HTMLElement>,
                    disableElem: JQuery<HTMLElement>,
                ) {
                    const height =
                        parentElem.height()! +
                        parseInt(parentElem.css("padding-top")) +
                        parseInt(parentElem.css("padding-bottom"));
                    disableElem.css("height", height);
                };
                disableElem(
                    $("#modal-customize-body"),
                    $("#modal-content-left").find(".modal-disabled"),
                );
                disableElem(
                    $("#modal-content-right-crosshair"),
                    $("#modal-content-right-crosshair").find(".modal-disabled"),
                );
                $(".modal-disabled").css("display", "block");
            } else {
                $(".modal-disabled").css("display", "none");
            }
        }
        this.onResize();
    }

    setCategoryAlerts() {
        // Display alerts on each category that has new items
        for (let i = 0; i < this.categories.length; i++) {
            const category = this.categories[i];
            const unackdItems = this.localAckItems.filter((x) => {
                const gameTypeDef = GameObjectDefs[x.type];
                return gameTypeDef && gameTypeDef.type == category.gameType;
            });
            $(`.modal-customize-cat[data-idx='${i}']`)
                .find(".account-alert-cat")
                .css("display", unackdItems.length > 0 ? "block" : "none");
        }
        this.updateMainItemAlert();
    }

    updateMainItemAlert() {
        const hasVisibleAlert = this.localAckItems.some((item) => {
            const gameTypeDef = GameObjectDefs[item.type];
            return this.categories.some(
                (category) =>
                    this.isCategoryVisible(category) &&
                    gameTypeDef?.type === category.gameType,
            );
        });
        $(
            "#loadout-alert-main, #animated-loadout .account-loadout-link .account-alert-main",
        ).css("display", hasVisibleAlert ? "block" : "none");
    }

    setEmoteDraggable(selector: JQuery<HTMLElement>, that: LoadoutMenu) {
        selector.on("dragstart", function (e) {
            if (
                !$(this).hasClass("customize-list-item-locked") &&
                (that.selectItem($(this), false), device.browser != "edge")
            ) {
                const imgDiv = document.createElement("img");
                imgDiv.src = that.selectedItem.img
                    ? that.selectedItem.img
                        .replace("url(", "")
                        .replace(")", "")
                        .replace(/\'/gi, "")
                    : "";
                e.originalEvent?.dataTransfer?.setDragImage(imgDiv, 64, 64);
            }
        });
    }

    setSelectedCrosshair() {
        const crosshairDef = this.loadout.crosshair;
        const previewElem = $("#customize-crosshair-selected").find(
            ".customize-item-image",
        );

        if (crosshairDef.type === "crosshair_custom_image") {
            const customImageUrl = getCustomCrosshairImage();
            if (customImageUrl) {
                const dims = getCrosshairDims(crosshairDef);
                previewElem.css({
                    "background-image": `url("${customImageUrl}")`,
                    "background-size": `${dims.width}px ${dims.height}px`,
                    "background-position": "center center",
                });
            } else {
                previewElem.css({
                    "background-image": "none",
                });
            }
        } else {
            previewElem.css({
                "background-image": crosshair.getCursorURL(crosshairDef),
                "background-size": "auto",
            });
        }
        crosshair.setElemCrosshair($("#customize-crosshair-selected"), crosshairDef);
    }
}
