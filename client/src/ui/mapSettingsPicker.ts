import {
    defaultMapSettings,
    getMapSizeName,
    hasCustomMapSettings,
    isBattleRoyaleMapSize,
    normalizeMapSettings,
    type PrivateLobbyMapSettings,
    PrivateLobbyMapSizes,
} from "../../../shared/defs/privateLobbyMap";

function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    text?: string,
) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

export function describeMapSettings(settings: PrivateLobbyMapSettings | undefined) {
    return `Map: ${getMapSizeName(settings?.size)}`;
}

export class MapSettingsPicker {
    private root: HTMLDivElement;
    private panel: HTMLDivElement;
    private sizesEl: HTMLDivElement;
    private lockedEl: HTMLDivElement;
    private resetBtn: HTMLButtonElement;
    private settings = defaultMapSettings();

    constructor(
        private readonly opts: {
            getSettings: () => PrivateLobbyMapSettings | undefined;
            canEdit: () => boolean;
            onChange: (settings: PrivateLobbyMapSettings) => void;
        },
    ) {
        this.root = el("div", "map-settings-overlay");
        this.root.setAttribute("role", "dialog");
        this.root.setAttribute("aria-modal", "true");
        this.root.setAttribute("aria-label", "Map size");

        this.panel = el("div", "map-settings-panel");

        const header = el("div", "modal-header map-settings-header");
        const closeBtn = el("span", "close close-corner");
        closeBtn.setAttribute("role", "button");
        closeBtn.setAttribute("aria-label", "Close");
        closeBtn.addEventListener("click", () => this.close());
        header.append(closeBtn, el("h2", undefined, "Map Size"));

        const body = el("div", "modal-body map-settings-body");

        const sizeSection = el("section", "map-settings-section");
        const sizeHead = el("div", "map-settings-section-head");
        sizeHead.append(el("span", "map-settings-section-title", "Map Size"));
        this.sizesEl = el("div", "map-settings-sizes");
        sizeSection.append(sizeHead, this.sizesEl);

        this.lockedEl = el(
            "div",
            "map-settings-locked",
            "Only the lobby owner can change the map size.",
        );

        body.append(sizeSection, this.lockedEl);

        const footer = el("div", "modal-footer modal-footer-round map-settings-footer");
        this.resetBtn = el("button", "map-settings-reset btn-darken", "Reset");
        this.resetBtn.type = "button";
        this.resetBtn.addEventListener("click", () => this.commit(defaultMapSettings()));
        const doneBtn = el("button", "map-settings-done btn-green btn-darken", "Done");
        doneBtn.type = "button";
        doneBtn.addEventListener("click", () => this.close());
        footer.append(this.resetBtn, doneBtn);

        this.panel.append(header, body, footer);
        this.root.append(this.panel);

        this.root.addEventListener("mousedown", (e) => {
            if (e.target === this.root) this.close();
        });
        window.addEventListener(
            "keydown",
            (e) => {
                if (e.key === "Escape" && this.isOpen) {
                    e.stopImmediatePropagation();
                    e.preventDefault();
                    this.close();
                }
            },
            true,
        );

        document.body.append(this.root);
    }

    get isOpen() {
        return this.root.classList.contains("open");
    }

    open() {
        this.load();
        this.render();
        this.root.classList.add("open");
    }

    close() {
        this.root.classList.remove("open");
    }

    refresh() {
        if (!this.isOpen) return;
        this.load();
        this.render();
    }

    private load() {
        this.settings = normalizeMapSettings(this.opts.getSettings());
    }

    private commit(settings: PrivateLobbyMapSettings) {
        if (!this.opts.canEdit()) return;
        this.settings = normalizeMapSettings(settings);
        this.opts.onChange(this.settings);
        this.render();
    }

    private render() {
        const canEdit = this.opts.canEdit();
        this.panel.classList.toggle("read-only", !canEdit);
        this.lockedEl.hidden = canEdit;
        this.resetBtn.hidden = !canEdit;
        this.resetBtn.disabled = !hasCustomMapSettings(this.settings);
        this.renderSizes(canEdit);
    }

    private renderSizes(canEdit: boolean) {
        this.sizesEl.replaceChildren();
        for (const size of PrivateLobbyMapSizes) {
            const card = el("button", "map-settings-size");
            card.type = "button";
            card.disabled = !canEdit;
            card.classList.toggle("active", size.id === this.settings.size);
            card.setAttribute("aria-pressed", String(size.id === this.settings.size));

            const isBr = isBattleRoyaleMapSize(size.id);
            const landPct = isBr ? 100 : size.scale * 80;
            const frame = el("div", "map-settings-size-frame");
            const land = el("div", "map-settings-size-land");
            land.style.width = `${landPct}%`;
            land.style.height = `${landPct}%`;
            frame.append(land);

            card.append(
                frame,
                el("span", "map-settings-size-name", size.name),
                el(
                    "span",
                    "map-settings-size-pct",
                    isBr ? "Full BR" : `${Math.round(size.scale * 100)}%`,
                ),
            );
            card.addEventListener("click", () => {
                if (size.id === this.settings.size) return;
                this.commit({ ...this.settings, size: size.id });
            });
            this.sizesEl.append(card);
        }
    }
}
