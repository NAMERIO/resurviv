import $ from "jquery";
import { GameObjectDefs } from "../../../shared/defs/gameObjectDefs";
import type { WinterGift, WinterGiftReward } from "../../../shared/types/user";
import {
    getWinterGiftSchedule,
    isWinterGiftsActive,
    WINTER_GIFTS_END_AT,
} from "../../../shared/utils/winterGifts";
import type { Account } from "../account";
import { createLootPreview, helpers } from "../helpers";

const OPEN_ANIMATION_MS = 900;
const SECOND_MS = 1000;
const DAY_MS = 24 * 60 * 60 * SECOND_MS;
const GP_REWARD_IMAGE = "/img/gui/currency-potato-sack.svg?v=2";

const giftBoxSvg = `
<svg class="winter-gift-box" viewBox="0 0 120 120" aria-hidden="true">
  <rect class="winter-gift-paper" x="18" y="52" width="84" height="58" rx="5"/>
  <rect class="winter-gift-shade" x="18" y="52" width="84" height="10"/>
  <rect class="winter-gift-ribbon" x="52" y="52" width="16" height="58"/>
  <g class="winter-gift-lid">
    <path class="winter-gift-ribbon" d="M60 34C44 8 20 14 27 27c5 9 22 9 33 7zM60 34c16-26 40-20 33-7-5 9-22 9-33 7z"/>
    <rect class="winter-gift-paper" x="12" y="34" width="96" height="21" rx="5"/>
    <rect class="winter-gift-ribbon" x="50" y="34" width="20" height="21"/>
  </g>
</svg>`;

function formatTimeLeft(ms: number) {
    const total = Math.max(0, Math.ceil(ms / SECOND_MS));
    const days = Math.floor((total * SECOND_MS) / DAY_MS);
    const time = [Math.floor(total / 3600) % 24, Math.floor(total / 60) % 60, total % 60]
        .map((part) => String(part).padStart(2, "0"))
        .join(":");
    return days > 0 ? `${days}d ${time}` : time;
}

export class WinterGifts {
    tab = $("#tab-gifts");
    list = $("#winter-gifts-list");
    timer = $("#winter-gifts-timer");
    openingDay: number | null = null;
    renderedKey = "";

    constructor(
        readonly account: Account,
        readonly getItemName: (itemType: string) => string,
        readonly showError: (error: string) => void,
    ) {
        this.list.on("click", ".winter-gift-open", (e) => {
            this.open(Number($(e.currentTarget).attr("data-day")));
        });
    }

    get active() {
        return isWinterGiftsActive();
    }

    getGifts(): WinterGift[] {
        if (this.account.loggedIn && this.account.winterGifts) {
            return this.account.winterGifts;
        }
        return getWinterGiftSchedule().map((gift) => ({ ...gift, reward: null }));
    }

    canOpen(gift: WinterGift) {
        return (
            this.account.loggedIn &&
            !!this.account.winterGifts &&
            !gift.reward &&
            Date.now() >= gift.unlocksAt
        );
    }

    open(day: number) {
        const gift = this.getGifts().find((entry) => entry.day === day);
        if (this.openingDay !== null || !gift || !this.canOpen(gift)) return;

        this.openingDay = day;
        this.update();
        const startedAt = Date.now();
        this.account.openWinterGift(day, (error) => {
            const delay = error ? 0 : OPEN_ANIMATION_MS - (Date.now() - startedAt);
            window.setTimeout(
                () => {
                    this.openingDay = null;
                    this.update();
                    if (error) {
                        this.showError(error);
                        return;
                    }
                    this.list
                        .find(`[data-gift-day="${day}"]`)
                        .addClass("winter-gift-revealed");
                    this.account.emit("newItemsAwarded");
                },
                Math.max(0, delay),
            );
        });
    }

    update() {
        this.tab.prop("hidden", !this.active);
        if (!this.active) return;

        const now = Date.now();
        const gifts = this.getGifts();
        this.tab.toggleClass(
            "winter-gifts-ready",
            gifts.some((gift) => this.canOpen(gift)),
        );
        this.timer.text(`Event ends in ${formatTimeLeft(WINTER_GIFTS_END_AT - now)}`);

        const key = JSON.stringify([
            this.account.loggedIn,
            this.openingDay,
            gifts.map((gift) => [gift.reward, this.canOpen(gift)]),
        ]);
        if (key !== this.renderedKey) {
            this.renderedKey = key;
            this.list.empty().append(gifts.map((gift) => this.createCard(gift)));
        }

        for (const gift of gifts) {
            if (now >= gift.unlocksAt) continue;
            this.list
                .find(`[data-gift-day="${gift.day}"] .winter-gift-open`)
                .text(formatTimeLeft(gift.unlocksAt - now));
        }
    }

    showReward(stage: JQuery<HTMLElement>, reward: WinterGiftReward) {
        if ("gp" in reward) {
            stage.addClass("winter-gift-stage-gp").append(
                $("<img>", {
                    class: "winter-gift-gp",
                    src: GP_REWARD_IMAGE,
                    alt: "",
                }),
            );
            return;
        }

        const { rarity } = GameObjectDefs[reward.item] as { rarity?: number };
        const visuals = helpers.getRarityVisuals(rarity);
        stage
            .css({
                background: visuals.backgroundColor,
                borderColor: visuals.border,
            })
            .append(
                createLootPreview(reward.item, "winter-gift-reward", { outfitScale: 2 }),
            );
    }

    createCard(gift: WinterGift) {
        const opening = this.openingDay === gift.day;
        const reward = opening ? null : gift.reward;
        const available = this.canOpen(gift);
        const card = $("<div>")
            .addClass("winter-gift")
            .attr("data-gift-day", gift.day)
            .toggleClass("winter-gift-available", available && !opening)
            .toggleClass("winter-gift-opening", opening)
            .toggleClass("winter-gift-opened", !!reward);
        const stage = $("<div>").addClass("winter-gift-stage");
        const name = $("<div>").addClass("winter-gift-name");

        if (reward) {
            this.showReward(stage, reward);
            name.text(
                "gp" in reward
                    ? `${reward.gp.toLocaleString("en-US")} GP`
                    : this.getItemName(reward.item),
            );
        } else {
            stage.html(giftBoxSvg);
            name.text(available ? "Ready to open!" : "Mystery gift");
        }

        const label = reward
            ? "Opened"
            : opening
              ? "Opening..."
              : available
                ? "Open"
                : "Locked";
        return card.append(
            $("<div>").addClass("winter-gift-day").text(`Day ${gift.day}`),
            stage,
            name,
            $("<button>", { type: "button", "data-day": gift.day })
                .addClass("vault-btn winter-gift-open")
                .prop("disabled", !available || this.openingDay !== null)
                .text(label),
        );
    }
}
