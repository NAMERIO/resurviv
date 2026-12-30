import {
    getPrivateLobbyMiniGameDef,
    isBotDuelMiniGame,
    type PrivateLobbyMiniGame,
} from "../../../shared/defs/miniGame";
import { el } from "./startingGunsPicker";

const MiniGameTabs: { name: string; miniGames: PrivateLobbyMiniGame[] }[] = [
    {
        name: "Action",
        miniGames: ["pvp", "gun_game", "zone_deathmatch", "battle_royale"],
    },
    {
        name: "Objective",
        miniGames: [
            "capture_the_flag",
            "king_of_the_hill",
            "domination",
            "bed_war",
            "plant_the_bomb",
        ],
    },
    {
        name: "Fun",
        miniGames: [
            "deadly_trails",
            "color_tiles",
            "hide_and_seek",
            "infected",
            "among_us",
        ],
    },
    { name: "Practice", miniGames: ["bot_duel_easy"] },
];
MiniGameTabs.unshift({
    name: "All",
    miniGames: MiniGameTabs.flatMap(({ miniGames }) => miniGames),
});

export class MiniGamePicker {
    private root = el("div", "starting-guns-overlay");
    private tabsEl = el("div", "starting-guns-tabs");
    private gridEl = el("div", "mode-picker-grid");
    private activeTab = MiniGameTabs[0];

    constructor(
        private readonly opts: {
            getSelected: () => PrivateLobbyMiniGame;
            onSelect: (miniGame: PrivateLobbyMiniGame) => void;
        },
    ) {
        this.root.setAttribute("role", "dialog");
        this.root.setAttribute("aria-modal", "true");
        this.root.setAttribute("aria-label", "Choose a mode");

        const closeBtn = el("span", "close close-corner");
        closeBtn.setAttribute("role", "button");
        closeBtn.setAttribute("aria-label", "Close");
        closeBtn.addEventListener("click", () => this.close());
        const header = el("div", "modal-header starting-guns-header");
        header.append(closeBtn, el("h2", undefined, "Choose a Mode"));

        const body = el("div", "modal-body starting-guns-body");
        const picker = el("div", "starting-guns-picker");
        picker.append(this.tabsEl, this.gridEl);
        body.append(picker);

        const doneBtn = el("button", "starting-guns-done btn-green btn-darken", "Done");
        doneBtn.type = "button";
        doneBtn.addEventListener("click", () => this.close());
        const footer = el("div", "modal-footer modal-footer-round starting-guns-footer");
        footer.append(doneBtn);

        const panel = el("div", "starting-guns-panel");
        panel.append(header, body, footer);
        this.root.append(panel);

        this.root.addEventListener("mousedown", (e) => {
            if (e.target === this.root) this.close();
        });
        window.addEventListener(
            "keydown",
            (e) => {
                if (e.key !== "Escape" || !this.isOpen) return;
                e.stopImmediatePropagation();
                e.preventDefault();
                this.close();
            },
            true,
        );
        document.body.append(this.root);
    }

    get isOpen() {
        return this.root.classList.contains("open");
    }

    open() {
        this.activeTab = MiniGameTabs[0];
        this.render();
        this.root.classList.add("open");
        this.gridEl.scrollTop = 0;
    }

    close() {
        this.root.classList.remove("open");
    }

    refresh() {
        if (this.isOpen) this.render();
    }

    private render() {
        this.tabsEl.replaceChildren(
            ...MiniGameTabs.map((entry) => {
                const tab = el("button", "starting-guns-tab", entry.name);
                tab.type = "button";
                tab.classList.toggle("active", entry === this.activeTab);
                tab.setAttribute("aria-pressed", String(entry === this.activeTab));
                tab.addEventListener("click", () => {
                    this.activeTab = entry;
                    this.render();
                    this.gridEl.scrollTop = 0;
                });
                return tab;
            }),
        );

        const current = this.opts.getSelected();
        const selected = isBotDuelMiniGame(current) ? "bot_duel_easy" : current;
        this.gridEl.replaceChildren(
            ...this.activeTab.miniGames.map((id) => this.createTile(id, id === selected)),
        );
    }

    private createTile(id: PrivateLobbyMiniGame, active: boolean) {
        const { name, icon } = getPrivateLobbyMiniGameDef(id);
        const tile = el("button", "map-settings-size mode-picker-tile");
        tile.type = "button";
        tile.dataset.minigame = id;
        tile.classList.toggle("active", active);
        tile.setAttribute("aria-pressed", String(active));
        const img = el("img");
        img.src = icon;
        img.alt = "";
        img.draggable = false;
        tile.append(img, el("span", "map-settings-size-name", name));
        tile.addEventListener("click", () => {
            if (active) return;
            this.opts.onSelect(id);
            this.render();
        });
        return tile;
    }
}
