import $ from "jquery";
import { GameObjectDefs } from "../../../shared/defs/gameObjectDefs";
import { OutfitDefs } from "../../../shared/defs/gameObjects/outfitDefs";
import { Rarity } from "../../../shared/gameConfig";
import type {
    AuctionListing,
    ShopLootBox,
    SocialGpRewardKey,
} from "../../../shared/types/user";
import {
    type FeaturedBundleOffer,
    getBundleMinPrice,
} from "../../../shared/utils/featuredBundles";
import {
    getAuctionPriceBounds,
    getMarketPriceBounds,
    getMarketReferencePrice,
    marketListingDurationMs,
} from "../../../shared/utils/marketPricing";
import type { Account } from "../account";
import { googleH5Ads } from "../ads/googleH5Ads";
import { renderFreeFallShopCard } from "../freeFallTicket/shopCard";
import { createLootPreview, helpers } from "../helpers";
import type { Localization } from "./localization";
import { MenuModal } from "./menuModal";
import { VaultWheelCarousel } from "./vaultWheelCarousel";
import { WinterGifts } from "./winterGifts";

type ShopTab = "shop" | "vault" | "gifts" | "buy" | "sell" | "auction";
type MarketSort = "price" | "item" | "rarity";
type MarketOrder = "lowhigh" | "highlow";

function formatDaysHoursMinutes(ms: number) {
    const totalMinutes = Math.max(0, Math.floor(ms / 60000));
    const days = Math.floor(totalMinutes / 1440);
    const hours = Math.floor((totalMinutes % 1440) / 60);
    const minutes = totalMinutes % 60;
    return `${days}d ${hours}h ${minutes}m`;
}

type Listing = {
    styleCount?: number;
    progressiveKills?: number;
    id?: string;
    itemId?: string;
    type: string;
    category: string;
    name: string;
    rarity: number;
    image: string;
    transform: string;
    price: number;
    maker: string;
    kills: number;
    wins: number;
    holders: number;
    owned?: boolean;
    action: "buy" | "sell" | "sell_or_auction" | "cancel" | "auction_live";
    sellerName?: string;
    createdAt?: number;
};

type AuctionViewListing = {
    styleCount?: number;
    progressiveKills?: number;
    id?: string;
    itemId?: string;
    type: string;
    category: string;
    name: string;
    rarity: number;
    image: string;
    transform: string;
    startPrice: number;
    highestBid: number;
    bidCount: number;
    maker: string;
    kills: number;
    wins: number;
    holders: number;
    sellerName?: string;
    highestBidderName?: string;
    createdAt?: number;
    referenceValue: number;
    activities: AuctionListing["activities"];
    action: "bid" | "auction" | "auction_live";
};

const supportedMarketTypes = new Set([
    "outfit",
    "gun_skin",
    "melee",
    "emote",
    "heal_effect",
    "boost_effect",
    "death_effect",
]);

const rarityL10n: Record<number, string> = {
    [Rarity.Stock]: "loadout-stock",
    [Rarity.Common]: "loadout-common",
    [Rarity.Uncommon]: "loadout-uncommon",
    [Rarity.Rare]: "loadout-rare",
    [Rarity.Epic]: "loadout-epic",
    [Rarity.Mythic]: "loadout-mythic",
    [Rarity.Legendary]: "loadout-legendary",
};

const categoryL10n: Record<string, string> = {
    outfit: "market-type-outfit",
    gun_skin: "market-type-gunSkin",
    melee: "market-type-melee",
    emote: "market-type-emote",
    heal_effect: "market-type-heal",
    boost_effect: "market-type-boost",
    death_effect: "market-type-deathEffect",
};

export class ShopMenu {
    modal = new MenuModal($("#iap-modal"));
    confirmSellModal = new MenuModal($("#modal-confirm-sell"));
    auctionBidModal = new MenuModal($("#modal-auction-bid"));
    soldNotificationModal = new MenuModal($("#market-modal-notification"));
    cratesModal = new MenuModal($("#crates-modal"));
    crateContainModal = new MenuModal($("#modal-crate-contain"));
    rewardModal = new MenuModal($("#reward-modal"));
    marketErrorToast = $("#market-error-toast");
    marketTimerId: number | null = null;
    marketErrorTimeoutId: number | null = null;
    featuredBundleAnimationTimeoutId: number | null = null;
    balanceAnimationId: number | null = null;
    pendingSellItem: Listing | null = null;
    pendingAuctionItem: AuctionViewListing | null = null;
    pendingFeaturedBundle: FeaturedBundleOffer | null = null;
    pendingLootBox: ShopLootBox | null = null;
    pendingAction: "buy" | "sell" | "cancel" | "bundle" | "lootbox" | "auction" = "sell";
    pendingSoldListings: Listing[] = [];
    pendingSoldListingIds = new Set<string>();
    soldNotificationActive = false;
    pendingExpiredItems: Listing[] = [];
    activeTab: ShopTab = "shop";
    marketType = "all";
    marketRarity = "all";
    marketSort: MarketSort = "price";
    marketOrder: MarketOrder = "lowhigh";
    marketBuyListings: Listing[] = [];
    marketSellListings: Listing[] = [];
    marketAuctionListings: AuctionViewListing[] = [];
    gpBalance = 0;
    displayedGpBalance = 0;
    pendingGpBalanceTarget: number | null = null;
    marketRefreshCooldownUntil = 0;
    marketRefreshInFlight = false;
    auctionBidRefreshInFlight = false;
    auctionBidRefreshIntervalMs = 3000;
    auctionBidRefreshAt = 0;
    lootBoxRevealTimeoutId: number | null = null;
    openingLootBox = false;
    weeklyWheelSpinning = false;
    weeklyMeleeBuying = false;
    nextVaultCheckAt = 0;
    wheelCarousel = new VaultWheelCarousel(
        $("#vault-wheel-content"),
        $("#vault-wheel-carousel"),
    );
    winterGifts: WinterGifts;
    pendingLootBoxRewardConfirmation = false;
    featuredBundlePage = 0;
    featuredBundleSliding = false;

    constructor(
        public account: Account,
        public localization: Localization,
    ) {
        if (!this.marketErrorToast.length) {
            this.marketErrorToast = $("<div/>", {
                id: "market-error-toast",
            }).appendTo("body");
        }
        this.winterGifts = new WinterGifts(
            account,
            (itemType) => this.getItemDisplayName(itemType),
            (error) => this.showMarketError(error),
        );
        this.bindUi();
        this.account.addEventListener("items", () => {
            this.refreshData();
            this.render();
        });
        this.account.addEventListener("market", () => {
            this.refreshData();
            this.render();
            this.updateMarketRefreshUi();
            this.syncAuctionBidModalFromLatestMarket();
        });
        this.account.addEventListener("gpBalance", () => {
            this.renderBalance();
        });
        this.account.addEventListener("socialGpRewardClaims", () => {
            this.renderSocialGpRewards();
        });
        this.account.addEventListener("soldMarketListings", (soldListings) => {
            this.enqueueSoldListings(soldListings);
        });
        this.account.addEventListener("expiredMarketListings", (expiredItemTypes) => {
            this.enqueueExpiredItems(expiredItemTypes);
        });
        this.account.addEventListener("login", () => {
            this.refreshData();
            this.render();
            this.account.loadMarket();
            this.updateMarketRefreshUi();
        });
        this.refreshData();
        this.render();
        this.updateMarketRefreshUi();
        this.renderSocialGpRewards();
    }

    bindUi() {
        this.modal.onShow(() => {
            this.modal.selector.addClass("is-open");
            this.refreshData();
            this.render();
            this.startMarketTimers();
            if (this.account.loggedIn) {
                this.account.loadMarket((success) => {
                    if (!success) {
                        this.setStatus("shop-market-load-failed");
                    }
                });
            }
        });
        this.modal.onHide(() => {
            this.modal.selector.removeClass("is-open");
            this.stopMarketTimers();
            this.cratesModal.hide();
            this.crateContainModal.hide();
            $("#spin-modal").hide();
            this.rewardModal.hide();
            this.openingLootBox = false;
            if (this.lootBoxRevealTimeoutId !== null) {
                window.clearTimeout(this.lootBoxRevealTimeoutId);
                this.lootBoxRevealTimeoutId = null;
            }
            if (this.featuredBundleAnimationTimeoutId !== null) {
                window.clearTimeout(this.featuredBundleAnimationTimeoutId);
                this.featuredBundleAnimationTimeoutId = null;
            }
            this.featuredBundleSliding = false;
            $(".iap-lto-packs-container").removeClass(
                "iap-bundle-slide-out-left iap-bundle-slide-out-right iap-bundle-slide-in-left iap-bundle-slide-in-right",
            );
        });

        this.confirmSellModal.onHide(() => {
            this.pendingSellItem = null;
            this.pendingAuctionItem = null;
            this.pendingFeaturedBundle = null;
            this.pendingLootBox = null;
            $("#confirm-sell-price-range").hide();
            $("#confirm-sell-price-error").text("").hide();
        });
        this.auctionBidModal.onHide(() => {
            this.pendingAuctionItem = null;
            this.auctionBidRefreshAt = 0;
            this.auctionBidRefreshInFlight = false;
            $("#auction-bid-error").text("").hide();
        });
        this.soldNotificationModal.onHide(() => {
            if (this.soldNotificationActive) {
                this.onSoldNotificationConfirmed();
            }
        });

        $("#start-shop-shortcut, #open-store-button").on("click", (e) => {
            e.preventDefault();
            if (this.account.shopBanned) return false;
            this.modal.show(true);
            return false;
        });
        $("#shop-lootbox-button").on("click", (e) => {
            e.preventDefault();
            if (this.getOrderedLootBoxes().length === 0) return false;
            this.cratesModal.show();
            return false;
        });
        $("#iap-bundle-prev").on("click", (e) => {
            e.preventDefault();
            this.changeFeaturedBundlePage(-1);
            return false;
        });
        $("#iap-bundle-next").on("click", (e) => {
            e.preventDefault();
            this.changeFeaturedBundlePage(1);
            return false;
        });
        this.bindSocialGpReward(
            "#shop-earn-gp-github-claim",
            "github_star",
            "https://github.com/namerio/resurviv",
        );
        this.bindSocialGpReward(
            "#shop-earn-gp-discord-claim",
            "discord_join",
            "https://discord.gg/Tm2Rmp9aFR",
        );
        for (const [index, selectorSuffix] of ["1", "2", "3", "4"].entries()) {
            $(`#btn-contains-crate-${selectorSuffix}`).on("click", (e) => {
                e.preventDefault();
                const lootBox = this.getOrderedLootBoxes()[index];
                if (!lootBox) return false;
                this.showLootBoxContents(lootBox);
                return false;
            });
            $(`#open-crate-${selectorSuffix}`).on("click", (e) => {
                e.preventDefault();
                const lootBox = this.getOrderedLootBoxes()[index];
                if (!lootBox) return false;
                this.handleLootBoxAction(lootBox);
                return false;
            });
            $(`#crate-ad-progress-${selectorSuffix}`).on("click", (e) => {
                e.preventDefault();
                const lootBox = this.getOrderedLootBoxes()[index];
                if (!lootBox) return false;
                this.handleLootBoxAdAction(lootBox);
                return false;
            });
        }
        $("#reward-modal-close").on("click", (e) => {
            e.preventDefault();
            this.rewardModal.hide();
            this.confirmPendingLootBoxReward();
            return false;
        });
        $("#reward-modal-equip").on("click", (e) => {
            e.preventDefault();
            this.rewardModal.hide();
            this.pendingLootBoxRewardConfirmation = false;
            this.cratesModal.hide();
            this.crateContainModal.hide();
            this.modal.hide();
            $("#btn-customize").trigger("click");
            return false;
        });

        $("#confirm-sell-yes").on("click", (e) => {
            e.preventDefault();
            const item = this.pendingSellItem;
            const auctionItem = this.pendingAuctionItem;
            const bundle = this.pendingFeaturedBundle;
            const action = this.pendingAction;
            if (action === "bundle") {
                if (!bundle) return false;
                this.confirmSellModal.hide();
                this.account.buyFeaturedBundle(bundle.id, (error) => {
                    if (error) {
                        this.showMarketError(error);
                    }
                });
                return false;
            }
            if (action === "lootbox") {
                const lootBox = this.pendingLootBox;
                if (!lootBox || this.openingLootBox) return false;
                this.openingLootBox = true;
                this.confirmSellModal.hide();
                this.cratesModal.hide();
                this.crateContainModal.hide();
                this.openLootBox(lootBox, "gp");
                return false;
            }
            if (action === "buy") {
                if (!item) return false;
                this.confirmSellModal.hide();
                const listingId = item.id;
                if (!listingId) return false;
                this.account.buyMarketListing(listingId, (error) => {
                    if (error) {
                        this.showMarketError(error);
                    } else {
                        this.setStatus("shop-market-buy-success");
                    }
                });
                return false;
            }
            if (action === "cancel") {
                if (!item) return false;
                this.confirmSellModal.hide();
                if (!item.id) return false;
                this.account.cancelMarketListing(item.id, (error) => {
                    if (error) {
                        this.showMarketError(error);
                    } else {
                        this.setStatus("shop-market-cancel-success");
                    }
                });
                return false;
            }
            if (action === "auction") {
                const price = this.getPendingSellPrice();
                if (price === null || !auctionItem?.itemId) {
                    return false;
                }
                this.confirmSellModal.hide();
                this.account.createAuctionListing(auctionItem.itemId, price, (error) => {
                    if (error) {
                        this.showMarketError(error);
                    } else {
                        this.setStatus("auction-create-success");
                    }
                });
                return false;
            }

            const price = this.getPendingSellPrice();
            if (price === null) {
                return false;
            }

            if (!item) return false;
            this.confirmSellModal.hide();
            if (!item.itemId) return false;
            this.account.createMarketListing(item.itemId, price, (error) => {
                if (error) {
                    this.showMarketError(error);
                } else {
                    this.setStatus("shop-market-sell-success");
                }
            });
            return false;
        });

        $("#confirm-sell-no").on("click", (e) => {
            e.preventDefault();
            this.confirmSellModal.hide();
            return false;
        });

        $("#confirm-sell-price-input").on("input", () => {
            if (this.pendingAction === "sell") {
                this.updateSellPriceValidation();
            } else if (this.pendingAction === "auction") {
                this.updateAuctionPriceValidation();
            }
        });

        $("#tab-shop").on("click", () => this.setTab("shop"));
        $("#tab-vault").on("click", () => this.setTab("vault"));
        $("#tab-gifts").on("click", () => this.setTab("gifts"));
        $("#vault-wheel-spin").on("click", () => this.handleWeeklyWheelSpin());
        $("#vault-melee-buy").on("click", () => this.handleWeeklyMeleeBuy());
        $("#tab-market-buy").on("click", () => this.setTab("buy"));
        $("#tab-market-sell").on("click", () => this.setTab("sell"));
        $("#tab-market-auction").on("click", () => this.setTab("auction"));
        $("#auction-bid-submit").on("click", (e) => {
            e.preventDefault();
            this.submitAuctionBid();
            return false;
        });
        $("#auction-bid-input").on("input", (e) => {
            const input = e.target as HTMLInputElement;
            const numericValue = input.value.replace(/\D/g, "");
            if (input.value !== numericValue) {
                input.value = numericValue;
            }
        });

        $("#market-type-select").on("change", (e) => {
            this.marketType = String((e.target as HTMLSelectElement).value);
            this.syncFilterLabels();
        });
        $("#market-rarity-select").on("change", (e) => {
            this.marketRarity = String((e.target as HTMLSelectElement).value);
            this.syncFilterLabels();
        });
        $("#market-sort-select").on("change", (e) => {
            this.marketSort = (e.target as HTMLSelectElement).value as MarketSort;
            this.syncFilterLabels();
        });
        $("#market-mode-select").on("change", (e) => {
            this.marketOrder = (e.target as HTMLSelectElement).value as MarketOrder;
            this.syncFilterLabels();
        });
        $("#market-btn-search-items").on("click", () => this.refreshMarket());

        this.bindDesktopFilter(
            "#market-change-type",
            "#market-change-type-selection",
            "#market-type-select",
            (value) => {
                this.marketType = value;
            },
        );
        this.bindDesktopFilter(
            "#market-change-rarity",
            "#market-change-rarity-selection",
            "#market-rarity-select",
            (value) => {
                this.marketRarity = value;
            },
        );
        this.bindDesktopFilter(
            "#market-change-sort",
            "#market-change-sort-selection",
            "#market-sort-select",
            (value) => {
                this.marketSort = value as MarketSort;
            },
        );
        this.bindDesktopFilter(
            "#market-change-mode",
            "#market-change-mode-selection",
            "#market-mode-select",
            (value) => {
                this.marketOrder = value as MarketOrder;
            },
        );
    }

    bindSocialGpReward(
        selector: string,
        rewardKey: SocialGpRewardKey,
        rewardUrl: string,
    ) {
        $(selector).on("click", (e) => {
            e.preventDefault();
            if (this.account.socialGpRewardClaims[rewardKey]) {
                return false;
            }

            window.open(rewardUrl, "_blank", "noopener");
            this.account.claimSocialGpReward(rewardKey, (error) => {
                if (error) {
                    this.showMarketError(error);
                    this.renderSocialGpRewards();
                    return;
                }
                this.renderSocialGpRewards();
            });
            return false;
        });
    }

    createMarketItemSprite(item: Pick<Listing, "type" | "image" | "transform">) {
        return createLootPreview(item.type, "market-item-sprite", {
            outfitScale: 1.2,
            gunSkinScale: 0.82,
        });
    }

    renderSocialGpRewards() {
        this.renderSocialGpRewardButton("#shop-earn-gp-github-claim", "github_star");
        this.renderSocialGpRewardButton("#shop-earn-gp-discord-claim", "discord_join");
    }

    renderSocialGpRewardButton(selector: string, rewardKey: SocialGpRewardKey) {
        const claimed = !!this.account.socialGpRewardClaims[rewardKey];
        const button = $(selector);
        button
            .closest(".free-gp-reward")
            .toggleClass(
                "is-visible",
                this.account.socialGpRewardClaimsLoaded && !claimed,
            );
        button.text(this.localization.translate("shop-earn-gp-claim") || "Claim");
    }

    bindDesktopFilter(
        triggerSelector: string,
        panelSelector: string,
        selectSelector: string,
        onChange: (value: string) => void,
    ) {
        $(triggerSelector).on("click", (e) => {
            e.stopPropagation();
            const panel = $(panelSelector);
            $(".market-change-selection").not(panel).hide();
            panel.toggle();
        });

        $(`${panelSelector} .right-market-btn`).on("click", (e) => {
            e.stopPropagation();
            const option = e.currentTarget as HTMLElement;
            const value = option.id;
            $(selectSelector).val(value);
            onChange(value);
            $(panelSelector).hide();
            this.syncFilterLabels();
            this.renderMarket();
        });

        $(document).on("click", (e) => {
            if (
                $(e.target).closest(`${triggerSelector}, ${panelSelector}`).length === 0
            ) {
                $(panelSelector).hide();
            }
        });
    }

    refreshData() {
        this.marketBuyListings = this.buildMarketBuyListings();
        this.marketSellListings = this.buildMarketSellListings();
        this.marketAuctionListings = this.buildAuctionListings();
    }

    setTab(tab: ShopTab) {
        this.activeTab = tab;
        $(
            "#tab-shop, #tab-vault, #tab-gifts, #tab-market-buy, #tab-market-sell, #tab-market-auction",
        ).removeClass("store-tab-selected");
        const tabSelector =
            tab === "vault"
                ? "#tab-vault"
                : tab === "gifts"
                  ? "#tab-gifts"
                  : tab === "buy"
                    ? "#tab-market-buy"
                    : tab === "sell"
                      ? "#tab-market-sell"
                      : tab === "auction"
                        ? "#tab-market-auction"
                        : "#tab-shop";
        $(tabSelector).addClass("store-tab-selected");

        const shopVisible = tab === "shop";
        const vaultVisible = tab === "vault";
        const giftsVisible = tab === "gifts";
        const marketVisible = !shopVisible && !vaultVisible && !giftsVisible;
        this.modal.selector.toggleClass(
            "vault-locked",
            (vaultVisible || giftsVisible) && !this.account.loggedIn,
        );
        this.modal.selector.toggleClass(
            "shop-bundles-public-preview",
            shopVisible && !this.account.loggedIn,
        );
        $("#lock-shop-container").css(
            "display",
            this.account.loggedIn ? "none" : "block",
        );
        $(".market-btns-container").toggleClass(
            "market-ui-locked",
            !this.account.loggedIn,
        );
        $(".iap-container").css("display", shopVisible ? "flex" : "none");
        $(".market-container").css("display", marketVisible ? "flex" : "none");
        $(".vault-container").css("display", vaultVisible ? "flex" : "none");
        $("#winter-gifts").css("display", giftsVisible ? "flex" : "none");
        this.winterGifts.update();
        $(".market-locked-container").css("display", "none");
        if (marketVisible) {
            if (tab === "auction") {
                this.renderAuction();
            } else {
                this.renderMarket();
            }
        }
    }

    ownsProgressiveItem(type: string) {
        if (!OutfitDefs[type]?.progressive) return false;
        return (
            this.account.items.some(
                (item) => OutfitDefs[item.type]?.progressive?.baseOutfit === type,
            ) ||
            this.account.userMarketListings.some((row) => row.itemType === type) ||
            this.account.userAuctionListings.some((row) => row.itemType === type)
        );
    }

    buildMarketBuyListings() {
        return this.account.marketListings
            .filter((row) => !this.ownsProgressiveItem(row.itemType))
            .filter((listing) => getMarketPriceBounds(listing.itemType) !== null)
            .map((listing) => {
                const def = GameObjectDefs[listing.itemType] as any;
                if (!def || !supportedMarketTypes.has(def.type)) return null;
                return {
                    id: listing.id,
                    itemId: listing.itemId,
                    type: listing.itemType,
                    category: def.type,
                    name:
                        this.localization.translate(`game-${listing.itemType}`) ||
                        def.name ||
                        listing.itemType,
                    rarity: def.rarity ?? Rarity.Stock,
                    image: helpers.getSvgFromGameType(listing.itemType),
                    transform: helpers.getCssTransformFromGameType(listing.itemType),
                    price: listing.price,
                    maker: listing.maker,
                    kills: listing.kills,
                    wins: listing.wins,
                    holders: listing.holders,
                    styleCount: listing.styleCount,
                    progressiveKills: listing.progressiveKills,
                    owned: this.account.items.some(
                        (item) => item.type === listing.itemType,
                    ),
                    action: "buy",
                    sellerName: listing.sellerSlug,
                    createdAt: listing.createdAt,
                } as Listing;
            })
            .filter((item): item is Listing => item !== null);
    }

    buildMarketSellListings() {
        const listedItemIds = new Set(
            this.account.userMarketListings.map((listing) => listing.itemId),
        );
        const auctionedItemIds = new Set(
            this.account.userAuctionListings.map((auction) => auction.itemId),
        );
        const activeListings = this.account.userMarketListings
            .map((listing) => {
                const def = GameObjectDefs[listing.itemType] as any;
                if (!def || !supportedMarketTypes.has(def.type)) return null;
                return {
                    id: listing.id,
                    itemId: listing.itemId,
                    type: listing.itemType,
                    category: def.type,
                    name:
                        this.localization.translate(`game-${listing.itemType}`) ||
                        def.name ||
                        listing.itemType,
                    rarity: def.rarity ?? Rarity.Stock,
                    image: helpers.getSvgFromGameType(listing.itemType),
                    transform: helpers.getCssTransformFromGameType(listing.itemType),
                    price: listing.price,
                    maker: listing.maker,
                    kills: listing.kills,
                    wins: listing.wins,
                    holders: listing.holders,
                    styleCount: listing.styleCount,
                    progressiveKills: listing.progressiveKills,
                    owned: true,
                    action: "cancel",
                    sellerName: this.localization.translate("market-you") || "You",
                    createdAt: listing.createdAt,
                } as Listing;
            })
            .filter((item): item is Listing => item !== null);
        const activeAuctions = this.account.userAuctionListings
            .map((auction) => {
                const def = GameObjectDefs[auction.itemType] as any;
                if (!def || !supportedMarketTypes.has(def.type)) return null;
                const currentPrice = Math.max(auction.highestBid, auction.startPrice);
                return {
                    id: auction.id,
                    itemId: auction.itemId,
                    type: auction.itemType,
                    category: def.type,
                    name:
                        this.localization.translate(`game-${auction.itemType}`) ||
                        def.name ||
                        auction.itemType,
                    rarity: def.rarity ?? Rarity.Stock,
                    image: helpers.getSvgFromGameType(auction.itemType),
                    transform: helpers.getCssTransformFromGameType(auction.itemType),
                    price: currentPrice,
                    maker: auction.maker,
                    kills: auction.kills,
                    wins: auction.wins,
                    holders: auction.holders,
                    styleCount: auction.styleCount,
                    progressiveKills: auction.progressiveKills,
                    owned: false,
                    action: "auction_live",
                    sellerName: this.localization.translate("market-you") || "You",
                    createdAt: auction.createdAt,
                } as Listing;
            })
            .filter((item): item is Listing => item !== null);

        const sellableItems = this.account.items
            .filter(
                (item) => !item.ticketLocked && getMarketPriceBounds(item.type) !== null,
            )
            .map((item) => {
                const progressive = OutfitDefs[item.type]?.progressive;
                const state = item as typeof item & {
                    progressiveSellable?: boolean;
                    progressiveKills?: number;
                };
                if (
                    progressive &&
                    (progressive.stage !== 1 || !state.progressiveSellable)
                ) {
                    return null;
                }
                const def = GameObjectDefs[item.type] as any;
                if (!def || !supportedMarketTypes.has(def.type)) return null;
                const rarity = def.rarity ?? Rarity.Stock;
                if (rarity < Rarity.Common) return null;
                if (
                    !item.id ||
                    listedItemIds.has(item.id) ||
                    auctionedItemIds.has(item.id)
                ) {
                    return null;
                }
                return {
                    itemId: item.id,
                    type: item.type,
                    category: def.type,
                    name:
                        this.localization.translate(`game-${item.type}`) ||
                        def.name ||
                        item.type,
                    rarity,
                    image: helpers.getSvgFromGameType(item.type),
                    transform: helpers.getCssTransformFromGameType(item.type),
                    price: getBundleMinPrice(item.type) ?? 0,
                    maker: item.maker,
                    kills: item.kills,
                    wins: item.wins,
                    holders: item.holders,
                    styleCount: progressive
                        ? this.account.items.filter(
                              (owned) =>
                                  OutfitDefs[owned.type]?.progressive?.baseOutfit ===
                                  item.type,
                          ).length
                        : undefined,
                    progressiveKills: state.progressiveKills,
                    owned: true,
                    action: "sell_or_auction",
                    sellerName: this.localization.translate("market-you") || "You",
                } as Listing;
            })
            .filter((item): item is Listing => item !== null)
            .sort((a, b) => b.price - a.price);

        return [...activeListings, ...activeAuctions, ...sellableItems];
    }

    buildAuctionListings() {
        const ownActiveAuctions = this.account.userAuctionListings
            .map((auction) => {
                const listing = this.mapAuctionToViewListing(auction, "auction_live");
                if (!listing) return null;
                listing.sellerName = this.localization.translate("market-you") || "You";
                return listing;
            })
            .filter((item): item is AuctionViewListing => item !== null);
        const publicAuctions = this.account.auctionListings
            .filter((row) => !this.ownsProgressiveItem(row.itemType))
            .filter((auction) => getAuctionPriceBounds(auction.itemType) !== null)
            .filter((auction) => auction.sellerSlug !== this.account.profile.slug)
            .map((auction) => this.mapAuctionToViewListing(auction, "bid"))
            .filter((item): item is AuctionViewListing => item !== null);
        return [...ownActiveAuctions, ...publicAuctions];
    }

    mapAuctionToViewListing(
        auction: AuctionListing,
        action: AuctionViewListing["action"],
    ): AuctionViewListing | null {
        const def = GameObjectDefs[auction.itemType] as any;
        if (!def || !supportedMarketTypes.has(def.type)) return null;
        return {
            id: auction.id,
            itemId: auction.itemId,
            type: auction.itemType,
            category: def.type,
            name:
                this.localization.translate(`game-${auction.itemType}`) ||
                def.name ||
                auction.itemType,
            rarity: def.rarity ?? Rarity.Stock,
            image: helpers.getSvgFromGameType(auction.itemType),
            transform: helpers.getCssTransformFromGameType(auction.itemType),
            startPrice: auction.startPrice,
            highestBid: auction.highestBid,
            bidCount: auction.bidCount,
            maker: auction.maker,
            kills: auction.kills,
            wins: auction.wins,
            holders: auction.holders,
            styleCount: auction.styleCount,
            progressiveKills: auction.progressiveKills,
            sellerName: auction.sellerSlug,
            highestBidderName: auction.highestBidderSlug,
            createdAt: auction.createdAt,
            referenceValue: getMarketReferencePrice(auction.itemType) ?? 0,
            activities: auction.activities,
            action,
        };
    }

    render() {
        this.renderFeatured();
        this.renderLootBoxes();
        this.renderBalance();
        this.renderWeeklyMelee();
        this.renderWeeklyWheel();
        renderFreeFallShopCard(this.getActiveTicket());
        this.syncFilterLabels();
        this.setTab(this.activeTab);
    }

    getActiveTicket() {
        const ticket = this.account.freeFallTicket;
        return ticket && Date.now() < ticket.expiresAt ? ticket : null;
    }

    getTicketFreeText() {
        return this.localization.translate("shop-ticket-free") || "FREE";
    }

    getItemDisplayName(itemType: string) {
        return (
            this.localization.translate(`game-${itemType}`) ||
            (GameObjectDefs[itemType] as any)?.name ||
            itemType
        );
    }

    handleWeeklyMeleeBuy() {
        const melee = this.account.weeklyMelee;
        if (
            this.weeklyMeleeBuying ||
            !melee ||
            !this.account.loggedIn ||
            melee.purchased ||
            Date.now() >= melee.refreshesAt ||
            melee.remainingStock <= 0 ||
            this.account.gpBalance < melee.price
        ) {
            return;
        }

        this.weeklyMeleeBuying = true;
        this.renderWeeklyMelee();
        this.account.buyWeeklyMelee(melee.id, (error) => {
            this.weeklyMeleeBuying = false;
            this.renderWeeklyMelee();
            if (error) {
                this.showMarketError(error);
                this.nextVaultCheckAt = 0;
                this.refreshMarket();
            }
        });
    }

    handleWeeklyWheelSpin() {
        const wheel = this.account.weeklyWheel;
        if (
            !this.account.loggedIn ||
            !wheel ||
            !wheel.eligible ||
            wheel.spun ||
            this.weeklyWheelSpinning
        ) {
            return;
        }

        this.weeklyWheelSpinning = true;
        this.renderWeeklyWheel();

        this.account.spinWeeklyWheel((error, reward) => {
            if (error || !reward) {
                this.weeklyWheelSpinning = false;
                this.renderWeeklyWheel();
                this.showMarketError(error || "server_error");
                return;
            }

            $("#vault-wheel-result").removeClass("visible");
            this.wheelCarousel.spin(() => {
                this.wheelCarousel.showReward(reward, true);
                this.weeklyWheelSpinning = false;
                this.renderWeeklyWheel();
                this.account.emit("newItemsAwarded");
            });
        });
    }

    renderWeeklyWheel() {
        const wheel = this.account.weeklyWheel;
        const button = $("#vault-wheel-spin");

        if (this.weeklyWheelSpinning) {
            button.prop("disabled", true).text("Shuffling...");
            return;
        }

        const result = $("#vault-wheel-result").addClass("visible");

        if (!this.account.loggedIn) {
            button.prop("disabled", true).text("Login Required");
            result.text("Log in to claim your weekly cosmetic.");
            return;
        }

        if (!wheel) {
            button.prop("disabled", true).text("Loading...");
            result.text("");
            return;
        }

        const timeLeft = wheel.resetAt - Date.now();
        if (timeLeft <= 0) {
            button.prop("disabled", true).text("Refreshing...");
            result.text("A new weekly rotation is available.");
            return;
        }

        if (wheel.spun) {
            if (wheel.reward) this.wheelCarousel.showReward(wheel.reward, false);
            const rewardName = wheel.reward
                ? this.getItemDisplayName(wheel.reward)
                : "Cosmetic";
            button.prop("disabled", true).text("Already Claimed");
            result.text(
                `Received: ${rewardName} | Next spin in ${formatDaysHoursMinutes(timeLeft)}`,
            );
            return;
        }

        this.wheelCarousel.clearReward();

        if (!wheel.eligible) {
            button.prop("disabled", true).text(`Requires Level ${wheel.requiredLevel}`);
            result.text(`Battle Pass Level ${wheel.level}/${wheel.requiredLevel}`);
            return;
        }

        button.prop("disabled", false).text("Shuffle Cosmetics");
        result.text("Your free weekly spin is available!");
    }

    renderWeeklyMelee() {
        const melee = this.account.weeklyMelee;
        const buyButton = $("#vault-melee-buy").empty();

        if (!melee) {
            $("#vault-melee-preview").empty();
            $("#vault-melee-name").text("Weekly melee unavailable.");
            $("#vault-melee-item").css({ background: "", borderColor: "" });
            $("#vault-melee-batches").prop("hidden", true);
            $("#vault-melee-stock").empty();
            $("#vault-melee-stock-fill").css("width", "0%");
            $("#vault-melee-timer").empty();
            buyButton.prop("disabled", true).text("Unavailable");
            return;
        }

        const rarityVisuals = helpers.getRarityVisuals(melee.rarity);
        $("#vault-melee-item").css({
            background: `radial-gradient(ellipse at center, rgba(255, 255, 255, 0.12) 0%, transparent 55%, rgba(0, 0, 0, 0.22) 100%), ${rarityVisuals.backgroundColor}`,
            borderColor: rarityVisuals.border,
        });
        $("#vault-melee-preview")
            .empty()
            .append(createLootPreview(melee.itemType, "vault-melee-sprite"));
        $("#vault-melee-name").text(this.getItemDisplayName(melee.itemType));
        $("#vault-melee-batches")
            .prop("hidden", false)
            .attr("aria-label", `Batch ${melee.batch} of 3 released`)
            .children()
            .each((i, dot) => {
                $(dot).toggleClass("released", i < melee.batch);
            });
        $("#vault-melee-stock").text(
            `${melee.remainingStock} available now · ${melee.remainingThisWeek}/${melee.totalStock} left this week`,
        );
        const stockPercent = Math.max(
            0,
            Math.min(100, (melee.remainingThisWeek / melee.totalStock) * 100),
        );
        $("#vault-melee-stock-fill").css("width", `${stockPercent}%`);
        const soldOut = melee.remainingStock <= 0;
        buyButton.prop(
            "disabled",
            this.weeklyMeleeBuying ||
                soldOut ||
                melee.purchased ||
                !this.account.loggedIn ||
                this.account.gpBalance < melee.price,
        );

        if (melee.purchased) {
            buyButton.text("Already Purchased");
        } else if (soldOut) {
            buyButton.text(melee.nextBatchAt != null ? "Batch Sold Out" : "Sold Out");
        } else {
            buyButton.append(
                $("<span>")
                    .addClass("iap-currency-text")
                    .text(melee.price.toLocaleString()),
            );
        }
        this.updateWeeklyMeleeTimer();
    }

    updateWeeklyMeleeTimer() {
        const melee = this.account.weeklyMelee;
        if (!melee) return;
        const now = Date.now();
        const weekly = melee.purchased || melee.nextBatchAt == null;
        const target = weekly
            ? melee.refreshesAt
            : (melee.nextBatchAt ?? melee.refreshesAt);
        if (now >= target) {
            $("#vault-melee-timer").text("Refreshing stock...");
            if (now >= melee.refreshesAt) $("#vault-melee-buy").prop("disabled", true);
            return;
        }
        const ms = Math.ceil((target - now) / 1000) * 1000;
        const day = 86400000;
        const days = Math.floor(ms / day);
        const time = (days ? `${days}d ` : "") + this.formatCountdown(ms % day);
        $("#vault-melee-timer").text(
            (weekly ? "Next weekly release in " : "Next batch in ") + time,
        );
    }

    updateVaultTimers() {
        this.renderWeeklyWheel();
        this.updateWeeklyMeleeTimer();

        if (!this.account.loggedIn || this.weeklyWheelSpinning || this.weeklyMeleeBuying)
            return;
        const now = Date.now();
        const melee = this.account.weeklyMelee;
        const deadline = Math.min(
            this.account.weeklyWheel?.resetAt ?? Infinity,
            melee?.nextBatchAt ?? melee?.refreshesAt ?? Infinity,
        );
        // Retry after a failed or throttled refresh. Never unlock stock on the client.
        const due = now >= deadline;
        const watching = this.activeTab === "vault" && melee && melee.remainingStock > 0;
        if (!due && !watching) return;
        if (
            now < this.nextVaultCheckAt ||
            this.marketRefreshInFlight ||
            now < this.marketRefreshCooldownUntil
        )
            return;
        this.nextVaultCheckAt = due ? now + 4000 : Math.min(deadline, now + 30000);
        this.refreshMarket();
    }

    renderBalance() {
        this.gpBalance = this.account.gpBalance;
        if (this.pendingSoldListings.length > 0) {
            this.pendingGpBalanceTarget = this.gpBalance;
            return;
        }
        this.setDisplayedGpBalance(this.gpBalance);
    }
    renderFeatured() {
        const bundles = this.account.featuredBundles || [];
        const pageCount = Math.max(1, ...bundles.map((bundle) => bundle.page + 1));

        if (this.featuredBundlePage >= pageCount) {
            this.featuredBundlePage = 0;
        }

        const visibleBundles = bundles.filter(
            (bundle) => bundle.page === this.featuredBundlePage,
        );

        const refreshTimes = bundles
            .map((bundle) => bundle.refreshesAt || 0)
            .filter((refreshesAt) => refreshesAt > 0);

        const nextRefreshAt = refreshTimes.length ? Math.min(...refreshTimes) : 0;

        $("#iap-lto-time-left-number").text(
            nextRefreshAt > 0
                ? this.formatBundleCountdown(nextRefreshAt - Date.now())
                : "00:00:00",
        );

        $("#index-offer-time-left").text(
            nextRefreshAt > 0
                ? ` ${this.formatBundleCountdown(nextRefreshAt - Date.now())}`
                : " 00:00:00",
        );

        const packMappings: Array<[string, FeaturedBundleOffer | undefined]> = [
            ["#iap-lto-pack-1", visibleBundles.find((bundle) => bundle.size === "small")],
            ["#iap-lto-pack-2", visibleBundles.find((bundle) => bundle.size === "large")],
        ];

        for (const [selector, bundle] of packMappings) {
            const pack = $(selector);
            const itemsContainer = pack.find(".iap-loadout-items");

            const rarityClasses =
                "iap-bundle-rarity-uncommon " +
                "iap-bundle-rarity-rare " +
                "iap-bundle-rarity-epic " +
                "iap-bundle-rarity-legendary " +
                "iap-bundle-rarity-mythic " +
                "iap-bundle-rarity-divine " +
                "iap-bundle-rarity-exclusive";

            /*
             * Create the discount ribbon automatically.
             *
             * This means we DO NOT need to edit index.html.
             */
            let discountRibbon = pack.find(".iap-bundle-discount-ribbon");

            if (!discountRibbon.length) {
                discountRibbon = $("<div/>", {
                    class: "iap-bundle-discount-ribbon",
                }).appendTo(pack);
            }

            itemsContainer.empty();
            pack.removeClass(rarityClasses);

            /*
             * No bundle available in this slot
             */
            if (!bundle) {
                pack.off("click").addClass("market-refresh-disabled");

                pack.removeClass("iap-pack-purchased");

                pack.find(".iap-bundle-name-text").text("");
                pack.find(".iap-bundle-time").text("");
                pack.find(".iap-currency-text").text("0");

                discountRibbon.text("").removeClass("is-visible");

                continue;
            }

            /*
             * Apply rarity styling.
             */
            pack.addClass(`iap-bundle-rarity-${bundle.rarity}`);

            /*
             * Purchased state.
             */
            pack.toggleClass("iap-pack-purchased", bundle.purchased);

            /*
             * Bundle name.
             */
            pack.find(".iap-bundle-name-text").text(bundle.name);

            /*
             * Countdown.
             */
            pack.find(".iap-bundle-time").text(
                this.formatBundleCountdown(bundle.refreshesAt - Date.now()),
            );

            /*
             * bundle.price is already the final
             * discounted price calculated in
             * featuredBundles.ts.
             */
            pack.find(".iap-currency-text")
                .text(
                    this.getActiveTicket()
                        ? this.getTicketFreeText()
                        : String(bundle.price),
                )
                .toggleClass("ff-free-price", !!this.getActiveTicket());

            /*
             * Show the yellow sale ribbon only
             * when the bundle actually has a discount.
             *
             * Examples:
             * 10% OFF
             * 15% OFF
             * 20% OFF
             * 25% OFF
             *
             * 0% = no ribbon.
             */
            if (bundle.discountPercent > 0) {
                discountRibbon
                    .text(`${bundle.discountPercent}% OFF`)
                    .addClass("is-visible");
            } else {
                discountRibbon.text("").removeClass("is-visible");
            }

            /*
             * Build the bundle's cosmetic cards.
             */
            const itemRow = $("<div/>");

            for (const itemType of bundle.itemTypes) {
                itemRow.append(this.buildFeaturedBundleItem(itemType));
            }

            itemsContainer.append(itemRow);

            /*
             * Purchased bundles cannot be clicked again.
             */
            if (bundle.purchased) {
                pack.off("click").addClass("market-refresh-disabled");

                continue;
            }

            /*
             * Available bundle.
             */
            pack.removeClass("market-refresh-disabled");

            pack.off("click").on("click", () => this.handleFeaturedAction(bundle));
        }

        /*
         * Page navigation.
         */
        const navigationDisabled = pageCount <= 1;

        $("#iap-bundle-prev, #iap-bundle-next")
            .prop("disabled", navigationDisabled)
            .toggleClass("is-disabled", navigationDisabled);

        /*
         * Page dots.
         */
        const pages = $("#iap-bundle-pages").empty();

        for (let page = 0; page < pageCount; page++) {
            const button = $("<button/>", {
                class: `iap-bundle-page${
                    page === this.featuredBundlePage ? " is-active" : ""
                }`,
                type: "button",
                title: `Featured bundles ${page + 1} of ${pageCount}`,
                "aria-label": `Show featured bundles ${page + 1} of ${pageCount}`,
                "aria-current": page === this.featuredBundlePage ? "page" : undefined,
            });

            button.on("click", (event) => {
                event.preventDefault();

                this.setFeaturedBundlePage(page);
            });

            pages.append(button);
        }
    }

    changeFeaturedBundlePage(direction: -1 | 1) {
        const bundles = this.account.featuredBundles || [];
        const pageCount = Math.max(1, ...bundles.map((bundle) => bundle.page + 1));
        if (pageCount <= 1) return;

        const page = (this.featuredBundlePage + direction + pageCount) % pageCount;
        this.setFeaturedBundlePage(page, direction);
    }

    setFeaturedBundlePage(page: number, direction?: -1 | 1) {
        if (page === this.featuredBundlePage || this.featuredBundleSliding) return;

        const slideDirection = direction ?? (page > this.featuredBundlePage ? 1 : -1);
        const packs = $(".iap-lto-packs-container");
        const outgoingClass =
            slideDirection > 0
                ? "iap-bundle-slide-out-left"
                : "iap-bundle-slide-out-right";
        const incomingClass =
            slideDirection > 0 ? "iap-bundle-slide-in-right" : "iap-bundle-slide-in-left";

        this.featuredBundleSliding = true;
        packs.addClass(outgoingClass);

        if (this.featuredBundleAnimationTimeoutId !== null) {
            window.clearTimeout(this.featuredBundleAnimationTimeoutId);
        }
        this.featuredBundleAnimationTimeoutId = window.setTimeout(() => {
            this.featuredBundlePage = page;
            this.renderFeatured();
            packs.removeClass(outgoingClass).addClass(incomingClass);

            this.featuredBundleAnimationTimeoutId = window.setTimeout(() => {
                packs.removeClass(incomingClass);
                this.featuredBundleAnimationTimeoutId = null;
                this.featuredBundleSliding = false;
            }, 180);
        }, 130);
    }

    renderLootBoxes() {
        const lootBoxes = this.getOrderedLootBoxes();
        const shopButton = $("#shop-lootbox-button");
        const crateTitle = $("#modal-crate-contain-title");

        if (lootBoxes.length === 0) {
            shopButton.addClass("market-refresh-disabled");
            for (const selectorSuffix of ["1", "2", "3", "4"]) {
                $(`#open-crate-${selectorSuffix}`).addClass("disable");
                $(`#crate-ad-progress-${selectorSuffix}`).hide().addClass("disable");
                $(`#crate-price-${selectorSuffix}`).text("0");
            }
            crateTitle.text(
                this.localization.translate("shop-lootbox-unavailable") || "Unavailable",
            );
            return;
        }

        shopButton.removeClass("market-refresh-disabled");
        crateTitle.text(lootBoxes[0]!.name);
        for (const [index, selectorSuffix] of ["1", "2", "3", "4"].entries()) {
            const lootBox = lootBoxes[index];
            if (!lootBox) {
                $(`#open-crate-${selectorSuffix}`).addClass("disable");
                $(`#crate-ad-progress-${selectorSuffix}`).hide().addClass("disable");
                $(`#crate-price-${selectorSuffix}`).text("0");
                continue;
            }
            $(`#open-crate-${selectorSuffix}`).removeClass("disable");
            const adState = this.account.lootBoxAdStates[lootBox.id];
            const required = adState?.required ?? lootBox.adRequirement ?? 0;
            const watched = Math.min(required, adState?.watched ?? 0);
            const adButton = $(`#crate-ad-progress-${selectorSuffix}`);
            const showAds =
                this.account.loggedIn && googleH5Ads.enabled() && required > 0;

            $(`#open-crate-${selectorSuffix}`).find(".crate-text").text("Buy for");
            $(`#crate-price-${selectorSuffix}`)
                .text(String(lootBox.price))
                .removeClass("ff-free-price");
            adButton.toggle(showAds);
            adButton.toggleClass("disable", adState?.opened === true);
            $(`#crate-ad-count-${selectorSuffix}`).text(
                adState?.opened
                    ? this.formatCountdown((adState.resetAt || Date.now()) - Date.now())
                    : `${watched}/${required}`,
            );
        }
    }

    syncFilterLabels() {
        const typeKey = categoryL10n[this.marketType] || "market-all";
        const rarityKey =
            this.marketRarity === "all"
                ? "market-all"
                : rarityL10n[Number(this.marketRarity)] || "market-all";
        const sortKey =
            this.marketSort === "item"
                ? "market-sort-item"
                : this.marketSort === "rarity"
                  ? "loadout-rarity"
                  : "market-sort-price";
        const orderKey =
            this.marketOrder === "highlow"
                ? "market-mode-highlow"
                : "market-mode-lowhigh";

        $("#market-type-selected")
            .attr("data-l10n", typeKey)
            .text(this.localization.translate(typeKey) || "All");
        $("#market-type-selected").css(
            "background-image",
            this.marketType === "all"
                ? ""
                : this.marketType === "death_effect"
                  ? "url(img/emotes/tombstone.svg)"
                  : this.marketType === "gun_skin"
                    ? "url(img/loot/loot-weapon-mosin.svg)"
                    : `url(img/gui/loadout-${this.marketType.replace("_effect", "")}.svg)`,
        );
        $("#market-type-selected").toggleClass(
            "right-market-btn-img",
            this.marketType !== "all",
        );
        $("#market-rarity-selected")
            .attr("data-l10n", rarityKey)
            .text(this.localization.translate(rarityKey) || "All");
        $("#market-sort-selected")
            .attr("data-l10n", sortKey)
            .text(this.localization.translate(sortKey) || "Price");
        $("#market-mode-selected")
            .attr("data-l10n", orderKey)
            .text(this.localization.translate(orderKey) || "Low to High");

        $("#market-type-select").val(this.marketType);
        $("#market-rarity-select").val(this.marketRarity);
        $("#market-sort-select").val(this.marketSort);
        $("#market-mode-select").val(this.marketOrder);

        $("#market-change-type-selection .right-market-btn").removeClass("btn-darkened");
        $(`#market-change-type-selection .right-market-btn#${this.marketType}`).addClass(
            "btn-darkened",
        );
        $("#market-change-rarity-selection .right-market-btn").removeClass(
            "btn-darkened",
        );
        $(
            `#market-change-rarity-selection .right-market-btn#${this.marketRarity}`,
        ).addClass("btn-darkened");
        $("#market-change-sort-selection .right-market-btn").removeClass("btn-darkened");
        $(`#market-change-sort-selection .right-market-btn#${this.marketSort}`).addClass(
            "btn-darkened",
        );
        $("#market-change-mode-selection .right-market-btn").removeClass("btn-darkened");
        $(`#market-change-mode-selection .right-market-btn#${this.marketOrder}`).addClass(
            "btn-darkened",
        );
    }

    getFilteredListings() {
        const source =
            this.activeTab === "sell" ? this.marketSellListings : this.marketBuyListings;
        const filtered = source.filter((item) => {
            if (this.marketType !== "all" && item.category !== this.marketType)
                return false;
            if (this.marketRarity !== "all" && item.rarity < Number(this.marketRarity)) {
                return false;
            }
            return true;
        });
        filtered.sort((a, b) => {
            if (this.marketSort === "item") {
                return a.name.localeCompare(b.name);
            }
            if (this.marketSort === "rarity") {
                return a.rarity - b.rarity || a.name.localeCompare(b.name);
            }
            return a.price - b.price || a.name.localeCompare(b.name);
        });
        if (this.marketOrder === "highlow") filtered.reverse();
        return filtered;
    }

    renderMarket() {
        const list = $("#market-items-list");
        list.empty();
        const items = this.getFilteredListings();
        $("#market-no-items-text").text(
            this.localization.translate(
                this.activeTab === "sell" ? "market-no-sell-items" : "market-no-items",
            ) ||
                (this.activeTab === "sell"
                    ? "You do not own any sellable items yet."
                    : "No items match the current filters."),
        );
        $("#market-no-items-available").css("display", items.length ? "none" : "block");
        items.forEach((item) => list.append(this.buildMarketItem(item)));
        this.updateMarketTimers();
    }

    renderAuction() {
        const list = $("#market-items-list");
        list.empty();
        const items = this.marketAuctionListings.filter((item) => {
            if (this.marketType !== "all" && item.category !== this.marketType)
                return false;
            if (this.marketRarity !== "all" && item.rarity < Number(this.marketRarity)) {
                return false;
            }
            return true;
        });
        items.sort((a, b) => {
            const aBid = Math.max(a.highestBid, a.startPrice);
            const bBid = Math.max(b.highestBid, b.startPrice);
            if (this.marketSort === "item") return a.name.localeCompare(b.name);
            if (this.marketSort === "rarity") {
                return a.rarity - b.rarity || a.name.localeCompare(b.name);
            }
            return aBid - bBid || a.name.localeCompare(b.name);
        });
        if (this.marketOrder === "highlow") items.reverse();
        items.sort((a, b) => {
            const aOwn = a.action === "auction_live" ? 0 : 1;
            const bOwn = b.action === "auction_live" ? 0 : 1;
            if (aOwn !== bOwn) return aOwn - bOwn;
            return 0;
        });
        $("#market-no-items-text").text(
            this.localization.translate("auction-no-items") ||
                "No auction items match the current filters.",
        );
        $("#market-no-items-available").css("display", items.length ? "none" : "block");
        items.forEach((item) => list.append(this.buildAuctionItem(item)));
        this.updateMarketTimers();
    }

    refreshMarket() {
        if (this.marketRefreshInFlight) return;
        if (Date.now() < this.marketRefreshCooldownUntil) return;

        this.marketRefreshInFlight = true;
        this.marketRefreshCooldownUntil = Date.now() + 3000;
        this.updateMarketRefreshUi();
        this.account.loadMarket((success) => {
            this.marketRefreshInFlight = false;
            this.updateMarketRefreshUi();
            if (!success) {
                this.setStatus("shop-market-load-failed");
            }
        });
    }

    buildItemInstanceStats(item: Pick<Listing, "maker" | "kills" | "wins" | "holders">) {
        return $("<div/>", { class: "market-item-instance-stats" }).append(
            $("<div/>", { class: "market-item-stats-text" }).append(
                $("<span/>", {
                    text: `${this.localization.translate("market-sort-makr") || "Makr"}: `,
                }),
                $("<p/>", { text: item.maker || "Unknown" }),
            ),
            $("<div/>", { class: "market-stats-second-line-container" }).append(
                $("<div/>", { class: "market-item-stats-text" }).append(
                    $("<span/>", {
                        text: `${this.localization.translate("market-sort-kills") || "Kills"}: `,
                    }),
                    $("<p/>", { text: item.kills }),
                ),
                $("<div/>", { class: "market-item-stats-text" }).append(
                    $("<span/>", { text: "Holders: " }),
                    $("<p/>", { text: item.holders || 1 }),
                ),
                $("<div/>", { class: "market-item-stats-text" }).append(
                    $("<span/>", {
                        text: `${this.localization.translate("market-sort-wins") || "Wins"}: `,
                    }),
                    $("<p/>", { text: item.wins }),
                ),
            ),
        );
    }

    addStyleCount(image: JQuery, item: Listing | AuctionViewListing) {
        if (!item.styleCount) return;
        image.attr("title", item.type === "outfitVerdigrisMecha" ? "All six styles unlocked" : `${item.progressiveKills ?? 0} eliminations`);
        image.append(
            $("<span/>", {
                text: `${item.styleCount} style${item.styleCount === 1 ? "" : "s"}`,
                css: {
                    position: "absolute",
                    bottom: "2px",
                    left: "2px",
                    right: "2px",
                    background: "rgba(0,0,0,0.78)",
                    color: "#fff",
                    fontSize: "12px",
                    textAlign: "center",
                    lineHeight: "17px",
                    pointerEvents: "none",
                    zIndex: 5,
                },
            }),
        );
    }

    buildMarketItem(item: Listing) {
        const actionLabel =
            item.action === "cancel"
                ? this.localization.translate("confirm-cancel-modal-title") ||
                  "Cancel listing"
                : item.action === "auction_live"
                  ? this.localization.translate("auction-live-label") || "Auction live"
                  : item.action === "sell" || item.action === "sell_or_auction"
                    ? this.localization.translate("market-sell-item-action") ||
                      "Sell item"
                    : "Buy";
        const sellerLabel =
            this.localization.translate("market-seller-label") || "Seller";
        const sellerValue =
            item.sellerName ||
            (item.action === "buy"
                ? this.localization.translate("market-unknown-seller") || "Unknown"
                : this.localization.translate("market-you") || "You");
        const isSellPageCard = item.action !== "buy";
        const isActiveListing =
            item.action === "cancel" || item.action === "auction_live";
        const expiresAt = item.createdAt
            ? item.createdAt + marketListingDurationMs
            : undefined;
        const rarityVisuals = helpers.getRarityVisuals(item.rarity);
        const card = $("<div/>", {
            class: [
                "market-list-item-container",
                item.action === "auction_live"
                    ? "market-list-item-auction-live"
                    : isSellPageCard
                      ? "market-list-item-sell"
                      : "market-list-item-buy",
                isActiveListing ? "market-list-item-active" : "",
            ]
                .filter(Boolean)
                .join(" "),
        });
        const image = $("<div/>", {
            class: "market-item-img",
            css: {
                "background-color": rarityVisuals.backgroundColor,
                border: `2px solid ${rarityVisuals.border}`,
                "border-radius": "0",
                "box-shadow": "inset 0 0 0 1px rgba(0,0,0,0.35)",
            },
        });
        image.append(this.createMarketItemSprite(item));
        image.append(helpers.getItemRarityStyleMarkup(item.type, item.rarity));
        this.addStyleCount(image, item);
        const info = $("<div/>", {
            class: [
                "market-item-info-container",
                isSellPageCard ? "market-item-info-sell" : "",
            ]
                .filter(Boolean)
                .join(" "),
        }).append($("<div/>", { class: "market-item-title", text: item.name }));

        if (isSellPageCard) {
            info.append(
                $("<div/>", { class: "market-item-stats-container" }).append(
                    this.buildItemInstanceStats(item),
                    $("<div/>", { class: "market-stats-second-line-container" }).append(
                        $("<div/>", { class: "market-item-stats-text" }).append(
                            $("<span/>", {
                                text: `${this.localization.translate("market-type-label") || "Type"}: `,
                            }),
                            $("<p/>", {
                                text:
                                    this.localization.translate(
                                        categoryL10n[item.category] || "",
                                    ) || item.category,
                            }),
                        ),
                        $("<div/>", { class: "market-item-stats-text" }).append(
                            $("<span/>", {
                                text: `${this.localization.translate("market-rarity") || "Rarity"}: `,
                            }),
                            $("<p/>", {
                                text:
                                    this.localization.translate(
                                        rarityL10n[item.rarity] || "",
                                    ) || "Unknown",
                                css: {
                                    color: rarityVisuals.text,
                                },
                            }),
                        ),
                        $("<div/>", { class: "market-item-stats-text" }).append(
                            $("<span/>", { text: "GP: " }),
                            $("<p/>", { text: this.formatMarketPrice(item.price) }),
                        ),
                    ),
                ),
            );
        } else {
            info.append(
                $("<div/>", { class: "market-item-stats-container" }).append(
                    $("<div/>", { class: "market-item-stats-text" }).append(
                        $("<span/>", { text: "Type: " }),
                        $("<p/>", {
                            text:
                                this.localization.translate(
                                    categoryL10n[item.category] || "",
                                ) || item.category,
                        }),
                    ),
                    $("<div/>", { class: "market-item-stats-text" }).append(
                        $("<span/>", { text: " Rarity: " }),
                        $("<p/>", {
                            text:
                                this.localization.translate(
                                    rarityL10n[item.rarity] || "",
                                ) || "Unknown",
                            css: {
                                color: rarityVisuals.text,
                            },
                        }),
                    ),
                    $("<div/>", {
                        class: "market-item-stats-text market-item-meta-text",
                    }).append(
                        $("<span/>", { text: `${sellerLabel}: ` }),
                        $("<p/>", { text: sellerValue }),
                    ),
                    this.buildItemInstanceStats(item),
                ),
            );
        }
        const action = $("<div/>", { class: "market-item-action-container" });
        if (isActiveListing) {
            action.addClass("market-item-action-container-active");
            action.append(
                $("<div/>", { class: "market-item-action-timer" }).append(
                    $("<span/>", {
                        class: "market-item-action-timer-label",
                        text:
                            this.localization.translate("market-timer-expires-in") ||
                            "EXPIRES IN",
                    }),
                    $("<span/>", {
                        class: "market-item-timer market-bold-text",
                        "data-expire-at": expiresAt ? String(expiresAt) : "",
                        "data-timer-kind": "expires",
                        text: expiresAt
                            ? this.formatCountdown(expiresAt - Date.now())
                            : this.localization.translate("market-timer-expired") ||
                              "EXPIRED",
                    }),
                ),
                $("<div/>", {
                    class: "market-item-action-state",
                    text:
                        item.action === "auction_live"
                            ? this.localization.translate("auction-live-state") ||
                              "YOUR AUCTION IS LIVE"
                            : this.localization.translate("market-sale-in-progress") ||
                              "SALE IN PROGRESS",
                }),
            );
        } else {
            if (item.action === "buy") {
                action.addClass("market-item-action-container-active");
                action.append(
                    $("<div/>", { class: "market-item-action-timer" }).append(
                        $("<span/>", {
                            class: "market-item-action-timer-label",
                            text:
                                this.localization.translate("market-timer-expires-in") ||
                                "EXPIRES IN",
                        }),
                        $("<span/>", {
                            class: "market-item-timer market-bold-text",
                            "data-expire-at": expiresAt ? String(expiresAt) : "",
                            "data-timer-kind": "expires",
                            text: expiresAt
                                ? this.formatCountdown(expiresAt - Date.now())
                                : this.localization.translate("market-timer-expired") ||
                                  "EXPIRED",
                        }),
                    ),
                );
            }
            if (item.action === "sell_or_auction") {
                const sellButton = $("<div/>", {
                    class: "market-item-action-btn market-item-action-btn-sell market-item-action-btn-half",
                }).append(
                    $("<span/>", {
                        text:
                            this.localization.translate("market-sell-item-action") ||
                            "Sell item",
                    }),
                );
                sellButton.on("click", () =>
                    this.handleMarketAction({
                        ...item,
                        action: "sell",
                    }),
                );
                const auctionButton = $("<div/>", {
                    class: "market-item-action-btn market-item-action-btn-buy market-item-action-btn-half",
                }).append(
                    $("<span/>", {
                        text:
                            this.localization.translate("auction-create-action") ||
                            "Auction item",
                    }),
                );
                auctionButton.on("click", () =>
                    this.handleCreateAuctionFromListing(item),
                );
                action.addClass("market-item-action-container-dual");
                action.append(sellButton, auctionButton);
            } else {
                const button = $("<div/>", {
                    class:
                        item.action === "buy"
                            ? "market-item-action-btn market-item-action-btn-buy"
                            : "market-item-action-btn market-item-action-btn-sell",
                }).append($("<span/>", { text: actionLabel }));
                if (item.action === "buy") {
                    button.append(
                        $("<div/>", { class: "market-btn-price-container" }).append(
                            $("<div/>", {
                                class: "market-btn-price-text",
                                text: this.formatMarketPrice(item.price),
                            }),
                        ),
                    );
                }
                button.on("click", () => this.handleMarketAction(item));
                action.append(button);
            }
        }
        card.append(image, info, action);
        return card;
    }

    handleCreateAuctionFromListing(item: Listing) {
        if (!item.itemId) return;
        this.handleAuctionAction({
            itemId: item.itemId,
            type: item.type,
            category: item.category,
            name: item.name,
            rarity: item.rarity,
            image: item.image,
            transform: item.transform,
            startPrice: getAuctionPriceBounds(item.type)?.min ?? 1,
            highestBid: 0,
            maker: item.maker,
            kills: item.kills,
            wins: item.wins,
            holders: item.holders,
            styleCount: item.styleCount,
            progressiveKills: item.progressiveKills,
            bidCount: 0,
            sellerName: item.sellerName,
            referenceValue: getMarketReferencePrice(item.type) ?? 0,
            activities: [],
            action: "auction",
        });
    }

    buildAuctionItem(item: AuctionViewListing) {
        const rarityVisuals = helpers.getRarityVisuals(item.rarity);
        const currentBid = Math.max(item.highestBid, item.startPrice);
        const card = $("<div/>", {
            class: [
                "market-list-item-container",
                "market-list-item-buy",
                "auction-list-item-container",
            ].join(" "),
        });
        const image = $("<div/>", {
            class: "market-item-img",
            css: {
                "background-color": rarityVisuals.backgroundColor,
                border: `2px solid ${rarityVisuals.border}`,
                "box-shadow": "inset 0 0 0 1px rgba(0,0,0,0.35)",
            },
        }).append(
            this.createMarketItemSprite(item),
            helpers.getItemRarityStyleMarkup(item.type, item.rarity),
        );
        this.addStyleCount(image, item);
        const info = $("<div/>", {
            class: "market-item-info-container auction-item-info-container",
        }).append(
            $("<div/>", { class: "market-item-title", text: item.name }),
            $("<div/>", { class: "market-item-stats-container" }).append(
                $("<div/>", { class: "market-item-stats-text" }).append(
                    $("<span/>", {
                        text: `${this.localization.translate("auction-start-price") || "Price"}: `,
                    }),
                    $("<p/>", { text: this.formatMarketPrice(item.startPrice) }),
                ),
                $("<div/>", { class: "market-item-stats-text" }).append(
                    $("<span/>", {
                        text: `${this.localization.translate("auction-current-bid") || "Current"}: `,
                    }),
                    $("<p/>", { text: this.formatMarketPrice(currentBid) }),
                ),
                this.buildItemInstanceStats(item),
            ),
        );
        const action = $("<div/>", {
            class: "market-item-action-container market-item-action-container-active auction-item-action-container",
        }).append(
            $("<div/>", {
                class: "market-item-action-timer auction-item-action-timer",
            }).append(
                $("<span/>", {
                    class: "market-item-action-timer-label",
                    text:
                        this.localization.translate("market-timer-expires-in") ||
                        "EXPIRES IN",
                }),
                $("<span/>", {
                    class: "market-item-timer market-bold-text",
                    "data-expire-at": item.createdAt
                        ? String(item.createdAt + marketListingDurationMs)
                        : "",
                    "data-timer-kind": "expires",
                    text: item.createdAt
                        ? this.formatCountdown(
                              item.createdAt + marketListingDurationMs - Date.now(),
                          )
                        : this.localization.translate("market-timer-expired") ||
                          "EXPIRED",
                }),
            ),
        );
        if (item.action === "bid") {
            const button = $("<div/>", {
                class: "market-item-action-btn market-item-action-btn-buy auction-item-action-btn",
            }).append(
                $("<span/>", {
                    text: this.localization.translate("auction-bid-action") || "Bid",
                }),
                $("<div/>", { class: "market-btn-price-container" }).append(
                    $("<div/>", {
                        class: "market-btn-price-text",
                        text: this.formatMarketPrice(currentBid),
                    }),
                ),
            );
            button.on("click", () => this.handleAuctionAction(item));
            action.append(button);
        } else {
            action.append(
                $("<div/>", {
                    class: "market-item-action-state auction-item-action-state",
                    text:
                        this.localization.translate("auction-live-state") ||
                        "YOUR AUCTION IS LIVE",
                }),
                $("<div/>", {
                    class: "market-item-action-btn market-item-action-btn-buy auction-item-action-btn",
                })
                    .append(
                        $("<span/>", {
                            text:
                                this.localization.translate("auction-view-action") ||
                                "View",
                        }),
                    )
                    .on("click", () => {
                        this.pendingAuctionItem = item;
                        this.renderAuctionBidModal(item);
                        this.auctionBidModal.show(true);
                    }),
            );
        }
        card.append(image, info, action);
        return card;
    }

    handleMarketAction(item: Listing) {
        if (item.action === "buy") {
            this.pendingAction = "buy";
            this.pendingSellItem = item;
            $("#modal-confirm-sell-title").text(
                this.localization.translate("confirm-buy-modal-title") || "Confirm Buy",
            );
            $("#modal-confirm-sell-desc").text(
                this.localization.translate("confirm-buy-modal-desc") ||
                    "Are you sure you want to buy this item?",
            );
            $("#confirm-sell-no span").text(
                this.localization.translate("confirm-buy-modal-no") || "No, cancel.",
            );
            $("#confirm-sell-yes span").text(
                this.localization.translate("confirm-buy-modal-yes") || "Yes, buy.",
            );
            $(".confirm-sell-price-row").hide();
            $("#confirm-sell-price-range").hide();
            $("#confirm-sell-price-error").text("").hide();
            this.confirmSellModal.show(true);
            return;
        }

        if (item.action === "cancel") {
            this.pendingAction = "cancel";
            this.pendingSellItem = item;
            $("#modal-confirm-sell-title").text(
                this.localization.translate("confirm-cancel-modal-title") ||
                    "Cancel listing",
            );
            $("#modal-confirm-sell-desc").text(
                this.localization.translate("confirm-cancel-modal-desc") ||
                    "Are you sure you want to cancel this listing?",
            );
            $("#confirm-sell-no span").text(
                this.localization.translate("confirm-cancel-modal-no") || "No",
            );
            $("#confirm-sell-yes span").text(
                this.localization.translate("confirm-cancel-modal-yes") || "Yes!",
            );
            $(".confirm-sell-price-row").hide();
            $("#confirm-sell-price-range").hide();
            $("#confirm-sell-price-error").text("").hide();
            this.confirmSellModal.show(true);
            return;
        }

        this.pendingAction = "sell";
        this.pendingSellItem = item;
        const priceBounds = getMarketPriceBounds(item.type);
        $("#modal-confirm-sell-title").text(
            this.localization.translate("confirm-sell-modal-title") || "Confirm Sell",
        );
        $("#modal-confirm-sell-desc").text(
            this.localization.translate("confirm-sell-modal-desc") ||
                "Are you sure you want to sell the selected item?",
        );
        $("#confirm-sell-no span").text(
            this.localization.translate("confirm-sell-modal-no") || "No, keep.",
        );
        $("#confirm-sell-yes span").text(
            this.localization.translate("confirm-sell-modal-yes") || "Yes, sell.",
        );
        $("#confirm-sell-price-input").val("0");
        $("#confirm-sell-price-input").attr("min", String(priceBounds?.min ?? 0));
        $("#confirm-sell-price-input").attr(
            "max",
            String(priceBounds?.max ?? item.price),
        );
        $("#confirm-sell-price-range").text(this.formatPriceRangeText(item.type));
        $(".confirm-sell-price-row").show();
        $("#confirm-sell-price-range").show();
        this.updateSellPriceValidation();
        this.confirmSellModal.show(true);
        $("#confirm-sell-price-input").trigger("focus");
    }

    handleAuctionAction(item: AuctionViewListing) {
        if (item.action === "bid") {
            this.pendingAuctionItem = item;
            this.renderAuctionBidModal(item);
            this.auctionBidModal.show(true);
            return;
        }

        this.pendingAction = "auction";
        this.pendingAuctionItem = item;
        this.pendingSellItem = null;
        const priceBounds = getAuctionPriceBounds(item.type);
        $("#modal-confirm-sell-title").text(
            this.localization.translate("auction-create-title") || "Create auction",
        );
        $("#modal-confirm-sell-desc").text(
            this.localization.translate("auction-create-desc") ||
                "List this skin for bidding. The starting price is capped by its value.",
        );
        $("#confirm-sell-no span").text(
            this.localization.translate("confirm-sell-modal-no") || "No, keep.",
        );
        $("#confirm-sell-yes span").text(
            this.localization.translate("auction-create-submit") || "Start auction",
        );
        $("#confirm-sell-price-input").val(String(priceBounds?.min ?? 1));
        $("#confirm-sell-price-input").attr("min", String(priceBounds?.min ?? 1));
        $("#confirm-sell-price-input").attr(
            "max",
            String(priceBounds?.max ?? item.startPrice),
        );
        $("#confirm-sell-price-range").text(this.formatAuctionRangeText(item.type));
        $(".confirm-sell-price-row").show();
        $("#confirm-sell-price-range").show();
        this.updateAuctionPriceValidation();
        this.confirmSellModal.show(true);
        $("#confirm-sell-price-input").trigger("focus");
    }

    renderAuctionBidModal(item: AuctionViewListing, currentInputValue?: string) {
        const currentBid = Math.max(item.highestBid, item.startPrice);
        const nextMinimum = Math.max(item.startPrice, item.highestBid + 1);
        const rarityVisuals = helpers.getRarityVisuals(item.rarity);
        const expiresAt = item.createdAt ? item.createdAt + marketListingDurationMs : 0;
        const isViewOnly = item.action === "auction_live";
        const isCurrentTopBidder = item.highestBidderName === this.account.profile.slug;
        const minimumInput = isCurrentTopBidder ? 1 : nextMinimum;
        $("#auction-bid-item-name").text(item.name);
        $("#auction-bid-seller").text(item.sellerName || "Unknown");
        $("#auction-bid-current").text(this.formatMarketPrice(currentBid));
        $("#auction-bid-start").text(this.formatMarketPrice(item.startPrice));
        $("#auction-bid-reference").text(this.formatMarketPrice(item.referenceValue));
        $("#auction-bid-leader").text(
            item.highestBidderName ||
                this.localization.translate("auction-no-bids-yet") ||
                "No bids yet",
        );
        $("#auction-bid-ends-in")
            .attr("data-expire-at", expiresAt ? String(expiresAt) : "")
            .text(
                expiresAt
                    ? this.formatCountdown(expiresAt - Date.now())
                    : this.localization.translate("market-timer-expired") || "EXPIRED",
            );
        $(".auction-bid-input-row > span:first-child").text(
            isCurrentTopBidder
                ? this.localization.translate("auction-add-more") || "Add More:"
                : this.localization.translate("auction-place-bid") || "Place Bid:",
        );
        $("#auction-bid-activity").empty();
        const itemImage = $("#auction-bid-item-image").empty();
        itemImage
            .css({
                "background-color": rarityVisuals.backgroundColor,
                border: `2px solid ${rarityVisuals.border}`,
            })
            .append(
                this.createMarketItemSprite(item),
                helpers.getItemRarityStyleMarkup(item.type, item.rarity),
            );
        for (const activity of item.activities) {
            $("#auction-bid-activity").append(
                $("<div/>", {
                    class: "auction-bid-activity-item",
                }).append(
                    $("<div/>", {
                        class: "auction-bid-activity-main",
                    }).append(
                        $("<span/>", {
                            class: "auction-bid-activity-bidder",
                            text: activity.bidderSlug,
                        }),
                        $("<span/>", {
                            class: "auction-bid-activity-label",
                            text: "bid",
                        }),
                        $("<span/>", {
                            class: "auction-bid-activity-amount",
                            text: `${this.formatMarketPrice(activity.amount)} GP`,
                        }),
                    ),
                    $("<span/>", {
                        class: "auction-bid-activity-time",
                        "data-relative-time": String(activity.createdAt),
                        text: this.formatRelativeTime(activity.createdAt),
                    }),
                ),
            );
        }
        if (!item.activities.length) {
            $("#auction-bid-activity").append(
                $("<div/>", {
                    class: "auction-bid-activity-item",
                    text:
                        this.localization.translate("auction-no-bids-yet") ||
                        "No bids yet",
                }),
            );
        }
        const preservedValue =
            currentInputValue !== undefined ? Number(currentInputValue) : NaN;
        const nextValue =
            Number.isInteger(preservedValue) && preservedValue >= minimumInput
                ? preservedValue
                : minimumInput;
        $("#auction-bid-input").val(String(nextValue));
        $("#auction-bid-input").attr("min", String(minimumInput));
        $(".auction-bid-input-row").toggle(!isViewOnly);
        $("#auction-bid-submit").closest(".close-footer").toggle(!isViewOnly);
        $("#auction-bid-error").text("").hide();
    }

    submitAuctionBid() {
        const item = this.pendingAuctionItem;
        if (!item?.id) return;
        const rawInput = Number($("#auction-bid-input").val());
        const currentBid = Math.max(item.highestBid, item.startPrice);
        const minimumBid = Math.max(item.startPrice, item.highestBid + 1);
        const isCurrentTopBidder = item.highestBidderName === this.account.profile.slug;
        const amount = isCurrentTopBidder ? currentBid + rawInput : rawInput;
        const minimumInput = isCurrentTopBidder ? 1 : minimumBid;
        if (!Number.isInteger(rawInput) || rawInput < minimumInput) {
            $("#auction-bid-error")
                .text(
                    isCurrentTopBidder
                        ? "You must add at least 1 GP."
                        : (
                              this.localization.translate("auction-bid-minimum") ||
                              "Your bid must be at least {gp} GP."
                          ).replace("{gp}", String(minimumBid)),
                )
                .show();
            return;
        }
        this.account.placeAuctionBid(item.id, amount, (error) => {
            if (error) {
                $("#auction-bid-error")
                    .text(
                        this.localization.translate(`shop-market-error-${error}`) ||
                            this.localization.translate(
                                "shop-market-error-server_error",
                            ) ||
                            "The auction request failed.",
                    )
                    .show();
                return;
            }
            this.auctionBidModal.hide();
            this.setStatus("auction-bid-success");
        });
    }

    handleFeaturedAction(bundle: FeaturedBundleOffer) {
        if (!this.account.loggedIn) {
            this.modal.hide();
            window.requestAnimationFrame(() => {
                $(document).trigger("pass-login-required");
            });
            return;
        }
        this.pendingAction = "bundle";
        this.pendingFeaturedBundle = bundle;
        this.pendingSellItem = null;
        $("#modal-confirm-sell-title").text(
            this.localization.translate("shop-featured-bundle-confirm-title") ||
                "Buy bundle",
        );
        $("#modal-confirm-sell-desc").text(
            this.getActiveTicket()
                ? this.localization.translate("shop-ticket-confirm-bundle")
                : this.localization.translate("shop-featured-bundle-confirm-desc") ||
                      "Spend GP to unlock every item in this bundle?",
        );
        $("#confirm-sell-no span").text(
            this.localization.translate("confirm-buy-modal-no") || "No, cancel.",
        );
        $("#confirm-sell-yes span").text(
            this.localization.translate("shop-featured-bundle-confirm-yes") ||
                "Yes, buy it.",
        );
        $(".confirm-sell-price-row").hide();
        $("#confirm-sell-price-range").hide();
        $("#confirm-sell-price-error").text("").hide();
        this.confirmSellModal.show(true);
    }

    handleLootBoxAction(lootBox: ShopLootBox) {
        this.pendingAction = "lootbox";
        this.pendingLootBox = lootBox;
        this.pendingSellItem = null;
        this.pendingFeaturedBundle = null;
        $("#modal-confirm-sell-title").text(
            this.localization.translate("shop-lootbox-confirm-title") || "Open loot box",
        );
        $("#modal-confirm-sell-desc").text(
            (
                this.localization.translate("shop-lootbox-confirm-desc") ||
                "Spend {gp} GP to open this loot box?"
            ).replace("{gp}", String(lootBox.price)),
        );
        $("#confirm-sell-no span").text(
            this.localization.translate("confirm-buy-modal-no") || "No, cancel.",
        );
        $("#confirm-sell-yes span").text(
            this.localization.translate("shop-lootbox-open") || "Open Loot Box",
        );
        $(".confirm-sell-price-row").hide();
        $("#confirm-sell-price-range").hide();
        $("#confirm-sell-price-error").text("").hide();
        this.confirmSellModal.show(true);
    }

    canUseLootBoxAds(lootBox: ShopLootBox) {
        if (!this.account.loggedIn || !googleH5Ads.enabled()) return false;
        if (!lootBox.adRequirement || lootBox.adRequirement <= 0) return false;
        return this.account.lootBoxAdStates[lootBox.id]?.opened !== true;
    }

    handleLootBoxAdAction(lootBox: ShopLootBox) {
        if (this.openingLootBox || !this.canUseLootBoxAds(lootBox)) return;
        this.openingLootBox = true;
        const state = this.account.lootBoxAdStates[lootBox.id];
        if (state && state.remaining <= 0) {
            this.cratesModal.hide();
            this.crateContainModal.hide();
            this.openLootBox(lootBox, "ads");
            return;
        }

        this.watchLootBoxAd(lootBox, () => {
            const nextState = this.account.lootBoxAdStates[lootBox.id];
            this.renderLootBoxes();

            if (nextState && nextState.remaining <= 0) {
                this.cratesModal.hide();
                this.crateContainModal.hide();
                this.openLootBox(lootBox, "ads");
                return;
            }

            this.openingLootBox = false;
        });
    }

    openLootBox(lootBox: ShopLootBox, payment: "gp" | "ads") {
        this.account.openLootBox(lootBox.id, payment, (error, reward) => {
            this.openingLootBox = false;
            if (error) {
                this.showMarketError(error);
                return;
            }
            const itemType = reward?.itemType;
            if (!itemType) {
                this.showMarketError("server_error");
                return;
            }
            this.pendingLootBoxRewardConfirmation = true;
            this.startLootBoxSpin(lootBox, itemType);
        });
    }

    watchLootBoxAd(lootBox: ShopLootBox, onComplete: () => void) {
        let rewardViewed = false;
        let adStarted = false;
        const timeout = window.setTimeout(() => {
            if (adStarted) return;
            this.openingLootBox = false;
            this.showMarketError("server_error");
        }, 12000);

        googleH5Ads.requestReward("watch-video-lootbox", {
            beforeAd: () => {
                adStarted = true;
                window.clearTimeout(timeout);
            },
            adViewed: () => {
                rewardViewed = true;
                window.clearTimeout(timeout);
                this.account.claimLootBoxAd(lootBox.id, (error) => {
                    if (error) {
                        this.openingLootBox = false;
                        this.showMarketError(error);
                        return;
                    }
                    onComplete();
                });
            },
            adDismissed: () => {
                window.clearTimeout(timeout);
                this.openingLootBox = false;
                this.showMarketError("server_error");
            },
            adBreakDone: () => {
                if (rewardViewed) return;
                window.clearTimeout(timeout);
                this.openingLootBox = false;
                this.showMarketError("server_error");
            },
        });
    }

    showLootBoxContents(lootBox: ShopLootBox) {
        const modalContent = $("#modal-crate-contain > .modal-content");
        const odds = $("#modal-crate-odds");
        const items = $("#modal-crate-items");
        const bodyText = $("#modal-crate-contain .modal-body-text");
        modalContent.removeClass(
            "crate-theme-green crate-theme-blue crate-theme-red crate-theme-ad",
        );
        modalContent.addClass(
            lootBox.id === "loot_box_04"
                ? "crate-theme-ad"
                : lootBox.id === "loot_box_02"
                  ? "crate-theme-blue"
                  : lootBox.id === "loot_box_03"
                    ? "crate-theme-red"
                    : "crate-theme-green",
        );
        $("#modal-crate-contain-title").text(lootBox.name);
        bodyText.text(`Open a ${lootBox.name} for a chance at classic Surviv cosmetics.`);
        odds.empty();
        items.empty();
        for (const rarity of [
            Rarity.Common,
            Rarity.Uncommon,
            Rarity.Rare,
            Rarity.Epic,
            Rarity.Mythic,
        ]) {
            const weight =
                lootBox.chances.find((chance) => chance.rarity === rarity)?.weight ?? 0;
            const rarityKey = rarityL10n[rarity] || "loadout-common";
            const label =
                this.localization.translate(rarityKey) || this.getRarityLabel(rarity);
            odds.append(
                $("<div/>", {
                    class: "shop-lootbox-odds-item",
                    text: `${label} ${weight}%`,
                }),
            );
        }
        for (const itemType of lootBox.itemTypes) {
            items.append(
                this.buildFeaturedBundleItem(itemType).addClass("shop-lootbox-item"),
            );
        }
        this.crateContainModal.show(true);
    }

    showLootBoxOpening() {
        const strip = $("#modal-lootbox-roulette-strip");
        strip.empty();
        strip.css({
            transition: "none",
            transform: "translateX(0px)",
        });
        $("#spin-modal").show();
    }

    startLootBoxSpin(lootBox: ShopLootBox, rewardItemType: string) {
        this.showLootBoxOpening();
        const strip = $("#modal-lootbox-roulette-strip");
        const rouletteContainer = $(".roulette_container");
        const pool = lootBox.itemTypes.length > 0 ? lootBox.itemTypes : [rewardItemType];
        const totalItems = 60;
        const winningIndex = 56;

        for (let i = 0; i < totalItems; i++) {
            const itemType =
                i === winningIndex
                    ? rewardItemType
                    : pool[Math.floor(Math.random() * pool.length)] || rewardItemType;
            strip.append(this.buildRouletteItem(itemType));
        }

        window.setTimeout(() => {
            const containerWidth = rouletteContainer.width() || 760;
            const winningItem = strip.children().eq(winningIndex) as JQuery<HTMLElement>;
            const itemStep = winningItem.outerWidth(true) || 128;
            const itemLeft = winningItem.position()?.left ?? winningIndex * itemStep;
            const targetCenter = itemLeft + itemStep / 2;
            const translateX = containerWidth / 2 - targetCenter;
            strip.css({
                transition: "transform 4.2s cubic-bezier(0.12, 0.8, 0.18, 1)",
                transform: `translateX(${translateX}px)`,
            });
        }, 30);

        if (this.lootBoxRevealTimeoutId !== null) {
            window.clearTimeout(this.lootBoxRevealTimeoutId);
        }
        this.lootBoxRevealTimeoutId = window.setTimeout(() => {
            this.revealLootBoxReward(rewardItemType);
            this.lootBoxRevealTimeoutId = null;
        }, 4600);
    }

    revealLootBoxReward(itemType: string) {
        const def = GameObjectDefs[itemType] as any;
        const rarity = def?.rarity ?? Rarity.Stock;
        const rarityVisuals = helpers.getRarityVisuals(rarity);
        $("#spin-modal").hide();
        $("#reward-item-name").text(
            this.localization.translate(`game-${itemType}`) || def?.name || itemType,
        );
        $("#reward-modal .reward-title").text(
            this.localization.translate("shop-lootbox-reveal-title") || "YOU GOT",
        );
        const rewardImage = $("<div/>", {
            css: {
                border: `4px solid ${rarityVisuals.border}`,
                "background-color": rarityVisuals.backgroundColor,
            },
        });
        rewardImage.append(
            $("<div/>", {
                class: "lootbox-reward-sprite",
                css: {
                    "background-image": `url(${helpers.getSvgFromGameType(itemType)})`,
                    transform: helpers.getCssTransformFromGameType(itemType),
                },
            }),
        );
        rewardImage.append(helpers.getItemRarityStyleMarkup(itemType, rarity));
        $("#reward-item-image").empty().append(rewardImage);
        this.rewardModal.show(true);
    }

    confirmPendingLootBoxReward() {
        if (!this.pendingLootBoxRewardConfirmation) return;
        this.pendingLootBoxRewardConfirmation = false;
        this.account.emit("newItemsAwarded");
    }

    buildRouletteItem(itemType: string) {
        const def = GameObjectDefs[itemType] as any;
        const rarity = def?.rarity ?? Rarity.Stock;
        const rarityVisuals = helpers.getRarityVisuals(rarity);
        return $("<div/>", {
            class: "lootbox-roulette-item",
            css: {
                outline: `solid 4px ${rarityVisuals.border}`,
                background: rarityVisuals.backgroundColor,
            },
        }).append(
            $("<div/>", {
                class: "lootbox-roulette-sprite",
                css: {
                    "background-image": `url(${helpers.getSvgFromGameType(itemType)})`,
                    transform: helpers.getCssTransformFromGameType(itemType),
                },
            }),
        );
    }

    buildFeaturedBundleItem(itemType: string) {
        const def = GameObjectDefs[itemType] as any;
        const rarity = def?.rarity ?? Rarity.Stock;
        const rarityVisuals = helpers.getRarityVisuals(rarity);
        const label =
            this.localization.translate(`game-${itemType}`) || def?.name || itemType;
        const image = $("<div/>", {
            class: "iap-item-img",
            title: label,
            css: {
                "background-color": rarityVisuals.backgroundColor,
                border: `2px solid ${rarityVisuals.border}`,
            },
        });
        image.append(
            createLootPreview(itemType, "iap-item-sprite", {
                outfitScale: 0.8,
                gunSkinScale: 0.82,
            }),
        );
        image.append(helpers.getItemRarityStyleMarkup(itemType, rarity));
        return image;
    }

    startMarketTimers() {
        this.stopMarketTimers();
        this.marketTimerId = window.setInterval(() => this.updateMarketTimers(), 1000);
    }

    stopMarketTimers() {
        if (this.marketTimerId !== null) {
            window.clearInterval(this.marketTimerId);
            this.marketTimerId = null;
        }
    }

    updateMarketTimers() {
        this.updateVaultTimers();
        this.winterGifts.update();
        if (this.activeTab === "gifts" && !this.winterGifts.active) this.setTab("shop");
        this.renderFeatured();
        $(".market-item-timer").each((_, element) => {
            const timer = $(element);
            const timerKind = timer.attr("data-timer-kind");
            if (timerKind === "expires") {
                const expireAt = Number(timer.attr("data-expire-at"));
                if (!expireAt) return;
                timer.text(
                    expireAt > Date.now()
                        ? this.formatCountdown(expireAt - Date.now())
                        : this.localization.translate("market-timer-expired") ||
                              "EXPIRED",
                );
                return;
            }
            const createdAt = Number(timer.attr("data-created-at"));
            if (!createdAt) return;
            timer.text(this.formatListingDuration(Date.now() - createdAt));
        });
        this.updateAuctionBidRelativeTimes();
        this.updateLootBoxAdTimers();
        this.refreshAuctionBidModalLive();
        this.updateMarketRefreshUi();
    }

    updateLootBoxAdTimers() {
        for (const [index, selectorSuffix] of ["1", "2", "3", "4"].entries()) {
            const lootBox = this.getOrderedLootBoxes()[index];
            if (!lootBox) continue;

            const adState = this.account.lootBoxAdStates[lootBox.id];
            if (!adState?.opened) continue;

            $(`#crate-ad-count-${selectorSuffix}`).text(
                this.formatCountdown((adState.resetAt || Date.now()) - Date.now()),
            );
        }
    }

    refreshAuctionBidModalLive() {
        if (!this.auctionBidModal.selector.is(":visible")) return;
        if (!this.pendingAuctionItem?.id) return;
        if (this.auctionBidRefreshInFlight) return;
        if (Date.now() < this.auctionBidRefreshAt) return;

        this.auctionBidRefreshInFlight = true;
        this.auctionBidRefreshAt = Date.now() + this.auctionBidRefreshIntervalMs;
        this.account.loadMarket((success) => {
            this.auctionBidRefreshInFlight = false;
            if (!success) {
                this.auctionBidRefreshAt = Date.now() + this.auctionBidRefreshIntervalMs;
            }
        });
    }

    syncAuctionBidModalFromLatestMarket() {
        if (!this.auctionBidModal.selector.is(":visible")) return;
        const auctionId = this.pendingAuctionItem?.id;
        if (!auctionId) return;

        const latestItem = this.marketAuctionListings.find(
            (item) => item.id === auctionId,
        );
        if (!latestItem) return;

        const currentInputValue = String($("#auction-bid-input").val() ?? "");
        this.pendingAuctionItem = latestItem;
        this.renderAuctionBidModal(latestItem, currentInputValue);
    }

    updateAuctionBidRelativeTimes() {
        $("#auction-bid-activity [data-relative-time]").each((_, element) => {
            const node = $(element);
            const createdAt = Number(node.attr("data-relative-time"));
            if (!createdAt) return;
            node.text(this.formatRelativeTime(createdAt));
        });
    }

    updateMarketRefreshUi() {
        const button = $("#market-btn-search-items");
        const cooldownText = $("#market-search-cooldown-timer");
        const cooldownContainer = $(".market-cooldown-timer-text");
        const remainingMs = Math.max(0, this.marketRefreshCooldownUntil - Date.now());
        const remainingSeconds = Math.ceil(remainingMs / 1000);
        const buttonLabel = this.localization.translate("market-refresh") || "Refresh";
        const loadingLabel =
            this.localization.translate("market-refreshing") || "Refreshing...";
        const isCoolingDown = remainingSeconds > 0;

        button.text(this.marketRefreshInFlight ? loadingLabel : buttonLabel);
        button.toggleClass(
            "market-refresh-disabled",
            this.marketRefreshInFlight || isCoolingDown,
        );
        cooldownText.text(isCoolingDown ? `${remainingSeconds}s` : "");
        cooldownContainer.css("display", isCoolingDown ? "block" : "none");
    }

    formatListingDuration(elapsedMs: number) {
        const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
        const hours = Math.floor(totalSeconds / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;
        return [hours, minutes, seconds]
            .map((value) => String(value).padStart(2, "0"))
            .join(":");
    }

    formatBundleCountdown(remainingMs: number) {
        const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
        const days = Math.floor(totalSeconds / 86400);
        const hours = Math.floor((totalSeconds % 86400) / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;
        return `${days}d ${hours}h ${minutes}m ${seconds}s`;
    }

    formatCountdown(remainingMs: number) {
        const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
        const hours = Math.floor(totalSeconds / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;
        return [hours, minutes, seconds]
            .map((value) => String(value).padStart(2, "0"))
            .join(":");
    }

    formatPriceRangeText(itemType: string) {
        const bounds = getMarketPriceBounds(itemType);
        if (!bounds) return "";

        const template =
            this.localization.translate("market-price-range") || "Min {min} | Max {max}";
        return template
            .replace("{min}", String(bounds.min))
            .replace("{max}", String(bounds.max));
    }

    formatAuctionRangeText(itemType: string) {
        const bounds = getAuctionPriceBounds(itemType);
        if (!bounds) return "";

        const template =
            this.localization.translate("auction-price-range") ||
            "Start {min} | Cap {max} | Worth {worth}";
        return template
            .replace("{min}", String(bounds.min))
            .replace("{max}", String(bounds.max))
            .replace("{worth}", String(bounds.referenceValue));
    }

    formatMarketPrice(price: number) {
        return String(price);
    }

    formatRelativeTime(timestamp: number) {
        const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
        if (diffSeconds < 60) return `${diffSeconds}s ago`;
        if (diffSeconds < 3600) return `${Math.floor(diffSeconds / 60)}m ago`;
        if (diffSeconds < 86400) return `${Math.floor(diffSeconds / 3600)}h ago`;
        return `${Math.floor(diffSeconds / 86400)}d ago`;
    }

    getRarityLabel(rarity: number) {
        return (
            this.localization.translate(rarityL10n[rarity] || "") ||
            {
                [Rarity.Common]: "Common",
                [Rarity.Uncommon]: "Uncommon",
                [Rarity.Rare]: "Rare",
                [Rarity.Epic]: "Epic",
                [Rarity.Mythic]: "Mythic",
                [Rarity.Legendary]: "Legendary",
            }[rarity] ||
            "Unknown"
        );
    }

    getOrderedLootBoxes() {
        const order = ["loot_box_01", "loot_box_02", "loot_box_03", "loot_box_04"];
        return [...(this.account.lootBoxes || [])].sort((a, b) => {
            const aIndex = order.indexOf(a.id);
            const bIndex = order.indexOf(b.id);
            return (
                (aIndex === -1 ? Number.MAX_SAFE_INTEGER : aIndex) -
                    (bIndex === -1 ? Number.MAX_SAFE_INTEGER : bIndex) ||
                a.price - b.price
            );
        });
    }

    getPendingSellPrice() {
        const item =
            this.pendingAction === "auction"
                ? this.pendingAuctionItem
                : this.pendingSellItem;
        if (!item) return null;

        const rawValue = Number($("#confirm-sell-price-input").val());
        const bounds =
            this.pendingAction === "auction"
                ? getAuctionPriceBounds(item.type)
                : getMarketPriceBounds(item.type);
        if (!bounds || !Number.isInteger(rawValue)) {
            this.showSellPriceError("shop-market-error-invalid_price");
            this.setStatus("shop-market-error-invalid_price");
            return null;
        }
        if (rawValue < bounds.min) {
            this.showSellPriceError("shop-market-error-price_too_low");
            this.setStatus("shop-market-error-price_too_low");
            return null;
        }
        if (rawValue > bounds.max) {
            this.showSellPriceError("shop-market-error-price_too_high");
            this.setStatus("shop-market-error-price_too_high");
            return null;
        }

        this.showSellPriceError("");
        return rawValue;
    }

    updateSellPriceValidation() {
        const item = this.pendingSellItem;
        if (!item || this.pendingAction !== "sell") return;

        const rawValue = Number($("#confirm-sell-price-input").val());
        const bounds = getMarketPriceBounds(item.type);
        if (!bounds || !Number.isInteger(rawValue)) {
            this.showSellPriceError("shop-market-error-invalid_price");
            return;
        }
        if (rawValue < bounds.min) {
            this.showSellPriceError("shop-market-error-price_too_low");
            return;
        }
        if (rawValue > bounds.max) {
            this.showSellPriceError("shop-market-error-price_too_high");
            return;
        }

        this.showSellPriceError("");
    }

    updateAuctionPriceValidation() {
        const item = this.pendingAuctionItem;
        if (!item || this.pendingAction !== "auction") return;

        const rawValue = Number($("#confirm-sell-price-input").val());
        const bounds = getAuctionPriceBounds(item.type);
        if (!bounds || !Number.isInteger(rawValue)) {
            this.showSellPriceError("shop-market-error-invalid_price");
            return;
        }
        if (rawValue < bounds.min) {
            this.showSellPriceError("shop-market-error-price_too_low");
            return;
        }
        if (rawValue > bounds.max) {
            this.showSellPriceError("shop-market-error-price_too_high");
            return;
        }

        this.showSellPriceError("");
    }

    showSellPriceError(key: string) {
        const errorEl = $("#confirm-sell-price-error");
        if (!key) {
            errorEl.text("").hide();
            return;
        }

        errorEl.text(this.localization.translate(key) || "That price is invalid.").show();
    }

    showMarketError(error: string) {
        const message =
            this.localization.translate(`shop-market-error-${error}`) ||
            this.localization.translate("shop-market-error-server_error") ||
            "Market error.";

        if (this.marketErrorTimeoutId !== null) {
            window.clearTimeout(this.marketErrorTimeoutId);
            this.marketErrorTimeoutId = null;
        }

        this.marketErrorToast
            .stop(true, true)
            .removeClass("market-error-toast-visible")
            .text(message)
            .css({
                display: "block",
                opacity: 1,
            })
            .addClass("market-error-toast-visible");

        this.marketErrorTimeoutId = window.setTimeout(() => {
            this.marketErrorToast.stop(true, true).animate(
                {
                    opacity: 0,
                },
                150,
                () => {
                    this.marketErrorToast
                        .removeClass("market-error-toast-visible")
                        .css({
                            display: "none",
                        })
                        .text("");
                },
            );
            this.marketErrorTimeoutId = null;
        }, 1800);
    }

    setStatus(key: string) {
        void key;
    }

    enqueueSoldListings(
        soldListings: Array<{
            id: string;
            itemType: string;
            price: number;
        }>,
    ) {
        let added = false;
        for (const sold of soldListings) {
            if (this.pendingSoldListingIds.has(sold.id)) {
                continue;
            }
            const def = GameObjectDefs[sold.itemType] as any;
            if (!def) {
                continue;
            }
            this.pendingSoldListingIds.add(sold.id);
            this.pendingSoldListings.push({
                id: sold.id,
                itemId: sold.id,
                type: sold.itemType,
                category: def.type,
                name:
                    this.localization.translate(`game-${sold.itemType}`) ||
                    def.name ||
                    sold.itemType,
                rarity: def.rarity ?? Rarity.Stock,
                image: helpers.getSvgFromGameType(sold.itemType),
                transform: helpers.getCssTransformFromGameType(sold.itemType),
                price: sold.price,
                action: "buy",
                maker: "Unknown",
                kills: 0,
                wins: 0,
                holders: 1,
            });
            added = true;
        }

        if (!added) {
            return;
        }

        this.pendingGpBalanceTarget = this.gpBalance;
        this.showNextSoldNotification();
    }

    showNextSoldNotification() {
        if (
            this.soldNotificationActive ||
            (this.pendingSoldListings.length === 0 &&
                this.pendingExpiredItems.length === 0)
        ) {
            return;
        }

        const sold = this.pendingSoldListings[0];
        const expired = !sold ? this.pendingExpiredItems[0]! : null;
        const item = sold || expired!;
        const modal = $("#market-modal-notification");
        modal
            .find("#market-modal-notification-title-text")
            .text(
                sold
                    ? this.localization.translate("market-item-sold-title") || "Item Sold"
                    : this.localization.translate("market-item-expired-title") ||
                          "Item Expired",
            );
        modal
            .find("#market-modal-notification-text")
            .text(
                sold
                    ? this.localization.translate("market-item-sold-desc") ||
                          "Your item has been sold."
                    : this.localization.translate("market-item-expired-desc") ||
                          "Your market listing expired.",
            );
        modal.find("#market-item-sell-img").css({
            "background-color": helpers.getRarityVisuals(item.rarity).backgroundColor,
            border: `2px solid ${helpers.getRarityVisuals(item.rarity).border}`,
            "border-radius": "0",
            "box-shadow": "inset 0 0 0 1px rgba(0,0,0,0.35)",
        });
        modal.find("#market-item-sell-img .market-item-sprite").remove();
        modal.find("#market-item-sell-img").prepend(this.createMarketItemSprite(item));
        const rarityBadge = $(helpers.getItemRarityStyleMarkup(item.type, item.rarity));
        modal
            .find("#market-item-sell-type")
            .attr("style", rarityBadge.attr("style") || "")
            .html(rarityBadge.html() || "");
        modal.find("#market-item-name").text(item.name);
        $("#market-modal-price-element").css("display", sold ? "flex" : "none");
        if (sold) {
            modal.find("#market-buy-price").text(String(sold.price));
        }
        modal
            .find("#market-modal-notification-btn-text")
            .text(this.localization.translate("index-confirm") || "Great!");
        this.soldNotificationActive = true;
        this.soldNotificationModal.show(true);
    }

    onSoldNotificationConfirmed() {
        const sold = this.pendingSoldListings.shift();
        this.soldNotificationActive = false;
        if (!sold?.id) {
            if (this.pendingExpiredItems.length > 0) {
                this.pendingExpiredItems.shift();
                this.showNextSoldNotification();
            }
            return;
        }

        this.account.ackSoldMarketListings([sold.id], () => {});
        this.pendingSoldListingIds.delete(sold.id);

        if (this.pendingSoldListings.length === 0) {
            const target = this.pendingGpBalanceTarget ?? this.gpBalance;
            this.pendingGpBalanceTarget = null;
            this.animateDisplayedGpBalance(target);
        } else {
            this.showNextSoldNotification();
        }
    }

    enqueueExpiredItems(expiredItemTypes: string[]) {
        for (const itemType of expiredItemTypes) {
            const def = GameObjectDefs[itemType] as any;
            if (!def) {
                continue;
            }
            this.pendingExpiredItems.push({
                type: itemType,
                category: def.type,
                name:
                    this.localization.translate(`game-${itemType}`) ||
                    def.name ||
                    itemType,
                rarity: def.rarity ?? Rarity.Stock,
                image: helpers.getSvgFromGameType(itemType),
                transform: helpers.getCssTransformFromGameType(itemType),
                price: 0,
                action: "buy",
                maker: "Unknown",
                kills: 0,
                wins: 0,
                holders: 1,
            });
        }
        this.showNextSoldNotification();
    }

    animateDisplayedGpBalance(targetBalance: number) {
        if (this.balanceAnimationId !== null) {
            window.cancelAnimationFrame(this.balanceAnimationId);
            this.balanceAnimationId = null;
        }

        const startBalance = this.displayedGpBalance;
        const delta = targetBalance - startBalance;
        if (delta === 0) {
            this.setDisplayedGpBalance(targetBalance);
            return;
        }

        const startTime = performance.now();
        const duration = Math.min(900, Math.max(300, Math.abs(delta) * 2));
        const step = (now: number) => {
            const progress = Math.min(1, (now - startTime) / duration);
            const eased = 1 - (1 - progress) * (1 - progress);
            const current = Math.round(startBalance + delta * eased);
            this.setDisplayedGpBalance(current);
            if (progress < 1) {
                this.balanceAnimationId = window.requestAnimationFrame(step);
            } else {
                this.balanceAnimationId = null;
                this.setDisplayedGpBalance(targetBalance);
            }
        };

        this.balanceAnimationId = window.requestAnimationFrame(step);
    }

    setDisplayedGpBalance(value: number) {
        this.displayedGpBalance = value;
        $("#shop-gp-balance").text(String(value));
        $("#start-gp-display-amount").text(String(value));
    }
}
