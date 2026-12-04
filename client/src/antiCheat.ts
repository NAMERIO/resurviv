import { api } from "./api";
import type { Game } from "./game";

interface Detection {
    check: string;
    detail: string;
    strong: boolean;
    code?: string;
}

interface ReportContext {
    gameId?: string;
    region?: string;
    playerName?: string;
    teamMode?: number;
    matchStart?: number;
    playerId?: number;
}

const CHEAT_TEXT =
    /aim ?bot|aim ?assist|aim ?lock|trigger ?bot|wall ?hack|x-?ray|\besp\b|tracers?\b|no ?recoil|auto ?loot|zoom ?hack|speed ?hack|unsafeWindow|GM_info|GM_xmlhttpRequest|tampermonkey|greasemonkey|violentmonkey/i;

const CHEAT_GLOBAL =
    /aim ?bot|trigger ?bot|wall ?hack|xray|cheat|hack(?!athon)|unsafeWindow|^GM_|^GM$|^esp$/i;

const USERSCRIPT_STACK =
    /userscript\.html|\.user\.js|chrome-extension:\/\/|moz-extension:\/\/|safari-web-extension:\/\//i;

const ALLOWED_SCRIPT_HOSTS = [
    "sdk.crazygames.com",
    "s3.spellsync.com",
    "pagead2.googlesyndication.com",
    "game-cdn.poki.com",
    "cdn.fuseplatform.net",
    "api.gamemonetize.com",
    "challenges.cloudflare.com",
    "www.googletagmanager.com",
    "www.google-analytics.com",
    "fonts.googleapis.com",
];

const OWN_CANVAS_SELECTOR = "#cvs, .among-us-camera-canvas";

const HOOK_TARGETS: Array<[string, () => unknown, boolean]> = [
    ["WebSocket", () => window.WebSocket, true],
    ["WebSocket.prototype.send", () => WebSocket.prototype.send, true],
    ["Function.prototype.toString", () => Function.prototype.toString, true],
    ["Function.prototype.call", () => Function.prototype.call, true],
    ["Function.prototype.apply", () => Function.prototype.apply, true],
    ["Function.prototype.bind", () => Function.prototype.bind, true],
    ["Array.prototype.push", () => Array.prototype.push, true],
    ["Object.defineProperty", () => Object.defineProperty, true],
    ["Object.keys", () => Object.keys, true],
    ["window.requestAnimationFrame", () => window.requestAnimationFrame, false],
    ["performance.now", () => performance.now, false],
    ["Date.now", () => Date.now, false],
    ["Math.atan2", () => Math.atan2, true],
    [
        "HTMLCanvasElement.prototype.getContext",
        () => HTMLCanvasElement.prototype.getContext,
        false,
    ],
    ...(
        [
            "drawImage",
            "fillRect",
            "strokeRect",
            "fillText",
            "strokeText",
            "arc",
            "lineTo",
            "stroke",
        ] as const
    ).map(
        (name) =>
            [
                `CanvasRenderingContext2D.prototype.${name}`,
                () => CanvasRenderingContext2D.prototype[name],
                false,
            ] as [string, () => unknown, boolean],
    ),
    ...(
        ["drawElements", "drawArrays", "uniformMatrix3fv", "bufferData"] as const
    ).flatMap(
        (name) =>
            [
                [
                    `WebGLRenderingContext.prototype.${name}`,
                    () => window.WebGLRenderingContext?.prototype[name],
                    false,
                ],
                [
                    `WebGL2RenderingContext.prototype.${name}`,
                    () => window.WebGL2RenderingContext?.prototype[name],
                    false,
                ],
            ] as Array<[string, () => unknown, boolean]>,
    ),
    [
        "EventTarget.prototype.addEventListener",
        () => EventTarget.prototype.addEventListener,
        false,
    ],
    [
        "EventTarget.prototype.dispatchEvent",
        () => EventTarget.prototype.dispatchEvent,
        false,
    ],
    ["window.fetch", () => window.fetch, false],
    ["XMLHttpRequest.prototype.send", () => XMLHttpRequest.prototype.send, false],
];

const CODE_LIMIT = 20000;
const TOTAL_CODE_LIMIT = 200000;
const MAX_REPORTS = 4;
const SCAN_INTERVAL = 5000;
const RENDER_CHECK_INTERVAL = 3000;
const MENU_WAIT = 30000;
const MATCH_REPORT_DELAY = 8000;
const IN_MATCH_WINDOW = 2000;
const SCREENSHOT_SIZE = 960;
const SCREENSHOT_MAX_CHARS = 550000;

function visibleText(root: Node) {
    const parts: string[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const tag = node.parentElement?.tagName;
        if (tag === "STYLE" || tag === "SCRIPT") continue;
        parts.push(node.textContent ?? "");
    }
    return parts.join(" ").replace(/\s+/g, " ").trim();
}

const XHTML = "http://www.w3.org/1999/xhtml";
const SKIP_TAGS = new Set([
    "SCRIPT",
    "STYLE",
    "LINK",
    "META",
    "NOSCRIPT",
    "TEMPLATE",
    "IFRAME",
    "OBJECT",
    "EMBED",
    "VIDEO",
    "AUDIO",
]);
const SIDES = ["top", "right", "bottom", "left"];
const STYLE_PROPS = [
    "display",
    "position",
    ...SIDES,
    "z-index",
    "box-sizing",
    "width",
    "height",
    "min-width",
    "min-height",
    "max-width",
    "max-height",
    ...SIDES.map((side) => `margin-${side}`),
    ...SIDES.map((side) => `padding-${side}`),
    ...SIDES.flatMap((side) => [
        `border-${side}-width`,
        `border-${side}-style`,
        `border-${side}-color`,
    ]),
    "border-top-left-radius",
    "border-top-right-radius",
    "border-bottom-left-radius",
    "border-bottom-right-radius",
    "border-collapse",
    "overflow-x",
    "overflow-y",
    "opacity",
    "visibility",
    "transform",
    "transform-origin",
    "background-color",
    "background-image",
    "background-size",
    "background-position",
    "background-repeat",
    "background-clip",
    "color",
    "font-family",
    "font-size",
    "font-weight",
    "font-style",
    "line-height",
    "letter-spacing",
    "text-align",
    "text-transform",
    "text-decoration-line",
    "text-shadow",
    "text-overflow",
    "white-space",
    "word-break",
    "vertical-align",
    "flex-direction",
    "flex-wrap",
    "flex-grow",
    "flex-shrink",
    "flex-basis",
    "justify-content",
    "align-items",
    "align-self",
    "align-content",
    "order",
    "row-gap",
    "column-gap",
    "grid-template-columns",
    "grid-template-rows",
    "grid-column-start",
    "grid-column-end",
    "grid-row-start",
    "grid-row-end",
    "box-shadow",
    "filter",
    "backdrop-filter",
    "clip-path",
    "mask-image",
    "-webkit-mask-image",
    "object-fit",
    "float",
    "clear",
    "list-style-type",
    "outline-width",
    "outline-style",
    "outline-color",
    "image-rendering",
    "mix-blend-mode",
    "-webkit-text-stroke-width",
    "-webkit-text-stroke-color",
];
const earlyShadowRoots = (
    window as unknown as { __shadowRoots?: WeakMap<Element, ShadowRoot> }
).__shadowRoots;
const shadowRoots = earlyShadowRoots ?? new WeakMap<Element, ShadowRoot>();
if (!earlyShadowRoots)
    try {
        const attachShadow = Element.prototype.attachShadow;
        Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit) {
            const root = attachShadow.call(this, init);
            shadowRoots.set(this, root);
            return root;
        };
    } catch {}

function shadowOf(el: Element) {
    return el.shadowRoot ?? shadowRoots.get(el) ?? null;
}

const URL_PATTERN = /url\(\s*["']?([^"')]+)["']?\s*\)/g;
const urlCache = new Map<string, string>();

function styleText(style: CSSStyleDeclaration, urls: Set<string>) {
    let css = "";
    for (const prop of STYLE_PROPS) {
        const value = style.getPropertyValue(prop);
        if (!value) continue;
        css += `${prop}:${value};`;
        if (value.includes("url(")) {
            for (const match of value.matchAll(URL_PATTERN)) urls.add(match[1]);
        }
    }
    return css;
}

function canvasImage(canvas: HTMLCanvasElement) {
    try {
        return canvas.toDataURL("image/png");
    } catch {
        return "";
    }
}

function clonePseudo(el: Element, pseudo: "::before" | "::after", urls: Set<string>) {
    const style = getComputedStyle(el, pseudo);
    const content = style.content;
    if (!content || content === "none" || content === "normal") return null;
    if (style.display === "none") return null;
    const span = document.createElementNS(XHTML, "span");
    span.setAttribute("style", styleText(style, urls));
    const text = /^"(.*)"$/s.exec(content)?.[1];
    if (text) span.textContent = text.replace(/\\(.)/g, "$1");
    return span;
}

function clonePage(
    node: Node,
    urls: Set<string>,
    replace: Map<Element, string>,
): Node | null {
    if (node.nodeType === Node.TEXT_NODE) {
        return document.createTextNode(node.textContent ?? "");
    }
    if (!(node instanceof Element) || SKIP_TAGS.has(node.tagName)) return null;
    const style = getComputedStyle(node);
    if (style.display === "none") return null;
    const css = styleText(style, urls);

    if (node instanceof SVGElement) {
        const svg = node.cloneNode(true) as Element;
        svg.setAttribute("style", css);
        return svg;
    }

    let out: Element;
    if (node instanceof HTMLCanvasElement || node instanceof HTMLImageElement) {
        out = document.createElementNS(XHTML, "img");
        const src =
            replace.get(node) ??
            (node instanceof HTMLCanvasElement
                ? canvasImage(node)
                : node.currentSrc || node.src);
        if (src) {
            out.setAttribute("src", src);
            if (!src.startsWith("data:")) urls.add(src);
        }
        out.setAttribute("style", css);
        return out;
    }

    out = document.createElementNS(XHTML, node.tagName.toLowerCase());
    out.setAttribute("style", css);
    if (node instanceof HTMLInputElement) out.setAttribute("value", node.value);
    const before = clonePseudo(node, "::before", urls);
    if (before) out.appendChild(before);
    const shadow = shadowOf(node);
    const children = shadow ? shadow.childNodes : node.childNodes;
    for (const child of Array.from(children)) {
        const nodes =
            child instanceof HTMLSlotElement
                ? child.assignedNodes({ flatten: true })
                : [child];
        for (const item of nodes) {
            const copy = clonePage(item, urls, replace);
            if (copy) out.appendChild(copy);
        }
    }
    const after = clonePseudo(node, "::after", urls);
    if (after) out.appendChild(after);
    return out;
}

async function inlineUrl(url: string) {
    const cached = urlCache.get(url);
    if (cached !== undefined) return cached;
    let data = "";
    try {
        const absolute = new URL(url, location.href);
        if (absolute.origin === location.origin) {
            const res = await fetch(absolute.href);
            const blob = await res.blob();
            if (res.ok && blob.size < 400000) {
                data = await new Promise<string>((resolve) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(String(reader.result));
                    reader.onerror = () => resolve("");
                    reader.readAsDataURL(blob);
                });
            }
        }
    } catch {}
    urlCache.set(url, data);
    return data;
}

function escapeXml(text: string) {
    return text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function allCanvases() {
    const found: HTMLCanvasElement[] = [];
    const visit = (root: Document | ShadowRoot) => {
        for (const el of Array.from(root.querySelectorAll("*"))) {
            if (el instanceof HTMLCanvasElement) found.push(el);
            const shadow = shadowOf(el);
            if (shadow) visit(shadow);
        }
    };
    visit(document);
    return found;
}

function drawCursor(ctx: CanvasRenderingContext2D, x: number, y: number) {
    ctx.save();
    ctx.lineCap = "round";
    for (const [color, width] of [
        ["rgba(0,0,0,0.85)", 4],
        ["#ffffff", 2],
    ] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.arc(x, y, 9, 0, Math.PI * 2);
        ctx.moveTo(x - 15, y);
        ctx.lineTo(x - 5, y);
        ctx.moveTo(x + 5, y);
        ctx.lineTo(x + 15, y);
        ctx.moveTo(x, y - 15);
        ctx.lineTo(x, y - 5);
        ctx.moveTo(x, y + 5);
        ctx.lineTo(x, y + 15);
        ctx.stroke();
    }
    ctx.fillStyle = "#ff2d2d";
    ctx.beginPath();
    ctx.arc(x, y, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

function cheatWords(text: string) {
    const words = new Set<string>();
    for (const match of text.matchAll(new RegExp(CHEAT_TEXT.source, "gi"))) {
        words.add(match[0].toLowerCase());
    }
    return [...words].sort().slice(0, 12);
}

function clip(text: string, limit: number) {
    return text.length > limit
        ? `${text.slice(0, limit)}\n/* ...truncated ${text.length - limit} chars */`
        : text;
}

class AntiCheat {
    private frame: HTMLIFrameElement | null = null;
    private toSource: (fn: unknown) => string = (fn) =>
        Function.prototype.toString.call(fn);
    private sendFetch: typeof fetch = (...args) => window.fetch(...args);
    private detections = new Map<string, Detection>();
    private history = new Map<string, Detection>();
    private reported = new Set<string>();
    private reportsSent = 0;
    private sendTimer = 0;
    private context: ReportContext = {};
    private socket: WebSocket | null = null;
    private socketHandlers: Partial<Record<"send" | "onmessage" | "onclose", unknown>> =
        {};
    private lastRenderCheck = 0;
    private renderStrikes = 0;
    private knownScripts = new WeakSet<Node>();
    private started = false;
    private game: Game | null = null;
    private lastGameFrame = 0;
    private firstPendingAt = 0;
    private mouse: { x: number; y: number } | null = null;

    start() {
        if (this.started) return;
        this.started = true;
        this.createPristineRealm();

        for (const script of Array.from(document.scripts)) {
            this.knownScripts.add(script);
            if (!script.src && CHEAT_TEXT.test(script.textContent ?? "")) {
                this.add({
                    check: "injected_script",
                    detail: "Inline script with cheat keywords present at startup",
                    strong: true,
                    code: clip(script.textContent ?? "", CODE_LIMIT),
                });
            }
        }

        new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                for (const node of Array.from(mutation.addedNodes)) {
                    this.inspectNode(node);
                }
            }
        }).observe(document.documentElement, { childList: true, subtree: true });

        window.addEventListener(
            "error",
            (e) => {
                this.inspectStack(
                    `${e.filename ?? ""}\n${(e.error as Error | undefined)?.stack ?? ""}`,
                    "error",
                );
            },
            true,
        );
        window.addEventListener("unhandledrejection", (e) => {
            const reason = e.reason as Error | undefined;
            this.inspectStack(reason?.stack ?? "", "rejection");
        });

        window.addEventListener(
            "pointermove",
            (e) => {
                if (e.isTrusted) this.mouse = { x: e.clientX, y: e.clientY };
            },
            { capture: true, passive: true },
        );

        this.scan();
        setInterval(() => this.scan(), SCAN_INTERVAL);
    }

    setMatch(context: ReportContext) {
        this.context = { ...this.context, ...context };
        if (context.matchStart) this.newMatch();
    }

    private newMatch() {
        this.reported.clear();
        this.reportsSent = 0;
        for (const [key, detection] of this.history) {
            if (!this.detections.has(key)) this.detections.set(key, { ...detection });
        }
        if (![...this.detections.values()].some((d) => d.strong)) return;
        this.firstPendingAt = Date.now();
        window.clearTimeout(this.sendTimer);
        this.sendTimer = window.setTimeout(() => {
            this.sendTimer = 0;
            this.flush();
        }, MATCH_REPORT_DELAY);
    }

    watchSocket(ws: WebSocket) {
        this.socket = ws;
        this.socketHandlers = {
            send: ws.send,
            onmessage: ws.onmessage,
            onclose: ws.onclose,
        };
    }

    checkRender(game: Game) {
        this.game = game;
        this.lastGameFrame = Date.now();
        if (this.context.playerId !== undefined) {
            const name = game.m_playerBarn.getPlayerInfo(this.context.playerId)?.name;
            if (name) this.context.playerName = name;
        }
        const now = performance.timeOrigin + performance.now();
        if (now - this.lastRenderCheck < RENDER_CHECK_INTERVAL) return;
        this.lastRenderCheck = now;
        if (!game.m_map?.m_buildingPool) return;

        const findings: string[] = [];

        for (const building of game.m_map.m_buildingPool.m_getPool()) {
            if (!building.active) continue;
            for (const img of building.imgs) {
                if (!img.isCeiling || (img.removeOnDamaged && building.ceilingDamaged))
                    continue;
                const sprite = img.sprite;
                const expected = sprite.imgAlpha * building.ceiling.fadeAlpha;
                if (!sprite.visible || sprite.renderable === false) {
                    findings.push(`ceiling hidden on ${building.type}`);
                } else if (Math.abs(sprite.alpha - expected) > 0.02) {
                    findings.push(
                        `ceiling alpha ${sprite.alpha.toFixed(2)} expected ${expected.toFixed(2)} on ${building.type}`,
                    );
                }
            }
        }

        let obstacleMismatches = 0;
        let obstacleExample = "";
        for (const obstacle of game.m_map.m_obstaclePool.m_getPool()) {
            if (!obstacle.active || !obstacle.img) continue;
            const sprite = obstacle.sprite;
            if (!sprite.visible || Math.abs(sprite.alpha - sprite.imgAlpha) > 0.02) {
                obstacleMismatches++;
                obstacleExample ||= `${obstacle.type} visible=${sprite.visible} alpha=${sprite.alpha.toFixed(2)} expected=${sprite.imgAlpha.toFixed(2)}`;
            }
        }
        if (obstacleMismatches >= 3) {
            findings.push(
                `${obstacleMismatches} obstacles see-through, e.g. ${obstacleExample}`,
            );
        }

        for (const p of game.m_smokeBarn?.m_particles ?? []) {
            if (!p.active || p.isPoison || p.fade) continue;
            const expected = p.isFoam ? 0.4 : 0.9;
            if (!p.sprite.visible || p.sprite.alpha < expected - 0.05) {
                findings.push(
                    `smoke hidden visible=${p.sprite.visible} alpha=${p.sprite.alpha.toFixed(2)}`,
                );
                break;
            }
        }

        this.renderStrikes = findings.length ? this.renderStrikes + 1 : 0;
        if (this.renderStrikes >= 2) {
            this.add({
                check: "xray",
                detail: findings.slice(0, 6).join("; "),
                strong: true,
            });
        }
    }

    private createPristineRealm() {
        try {
            const frame = document.createElement("iframe");
            frame.style.display = "none";
            frame.setAttribute("aria-hidden", "true");
            frame.tabIndex = -1;
            document.documentElement.appendChild(frame);
            const realm = frame.contentWindow as (Window & typeof globalThis) | null;
            if (!realm) return;
            this.frame = frame;
            this.knownScripts.add(frame);
            const pristineToString = realm.Function.prototype.toString;
            this.toSource = (fn) => pristineToString.call(fn as () => void);
            const pristineFetch = realm.fetch;
            this.sendFetch = (...args) => pristineFetch.apply(realm, args);
        } catch {}
    }

    private isNative(fn: unknown) {
        if (typeof fn !== "function") return true;
        try {
            return /\{\s*\[native code\]\s*\}\s*$/.test(this.toSource(fn));
        } catch {
            return true;
        }
    }

    private sourceOf(fn: unknown) {
        try {
            return clip(this.toSource(fn), CODE_LIMIT);
        } catch {
            return "";
        }
    }

    private scan() {
        if (!this.frame?.isConnected) {
            this.add({
                check: "tamper",
                detail: "Anti-cheat probe frame was removed from the page",
                strong: true,
            });
            this.createPristineRealm();
        }

        for (const [name, get, strong] of HOOK_TARGETS) {
            let fn: unknown;
            try {
                fn = get();
            } catch {
                continue;
            }
            if (fn !== undefined && !this.isNative(fn)) {
                const code = this.sourceOf(fn);
                this.add({
                    check: "hooked_function",
                    detail: name,
                    strong: strong || CHEAT_TEXT.test(code),
                    code,
                });
            }
        }

        if (this.socket && this.socket.readyState <= WebSocket.OPEN) {
            for (const key of ["send", "onmessage", "onclose"] as const) {
                const current = this.socket[key];
                if (current !== this.socketHandlers[key]) {
                    this.add({
                        check: "hooked_socket",
                        detail: `game socket ${key} replaced`,
                        strong: true,
                        code: this.sourceOf(current),
                    });
                }
            }
        }

        const globals: string[] = [];
        for (const key of Object.getOwnPropertyNames(window)) {
            if (CHEAT_GLOBAL.test(key)) globals.push(key);
        }
        if (globals.length) {
            const samples = globals
                .slice(0, 10)
                .map((key) => {
                    let value: unknown;
                    try {
                        value = (window as unknown as Record<string, unknown>)[key];
                    } catch {
                        return `// ${key}: <unreadable>`;
                    }
                    if (typeof value === "function")
                        return `// ${key}\n${this.sourceOf(value)}`;
                    try {
                        return `// ${key}\n${clip(JSON.stringify(value) ?? String(value), 2000)}`;
                    } catch {
                        return `// ${key}: ${typeof value}`;
                    }
                })
                .join("\n\n");
            this.add({
                check: "cheat_globals",
                detail: globals.slice(0, 20).join(", "),
                strong: true,
                code: samples,
            });
        }

        for (const canvas of allCanvases()) {
            this.inspectCanvas(canvas);
        }

        for (const el of Array.from(document.body?.children ?? [])) {
            const shadow = shadowOf(el);
            if (shadow) {
                const text = visibleText(shadow);
                const words = cheatWords(text);
                if (words.length) {
                    this.add({
                        check: "cheat_menu",
                        detail: `Hidden cheat menu mentioning: ${words.join(", ")}`,
                        strong: true,
                        code: clip(text, 6000),
                    });
                }
            }
        }
    }

    private inspectNode(node: Node) {
        if (node instanceof HTMLScriptElement) {
            if (this.knownScripts.has(node)) return;
            this.knownScripts.add(node);
            this.inspectScript(node);
            return;
        }
        if (node instanceof HTMLCanvasElement) {
            this.inspectCanvas(node);
            return;
        }
        if (
            !(node instanceof HTMLElement) ||
            node.tagName === "STYLE" ||
            node.tagName === "LINK"
        )
            return;
        const topLevel =
            node.parentElement === document.body ||
            node.parentElement === document.documentElement;
        if (!topLevel) return;
        const text = `${node.id} ${node.className} ${visibleText(node).slice(0, 6000)}`;
        const words = cheatWords(text);
        if (words.length) {
            this.add({
                check: "cheat_menu",
                detail: `Cheat menu <${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ""}> mentioning: ${words.join(", ")}`,
                strong: true,
                code: clip(text, 6000),
            });
        }
        for (const script of Array.from(node.querySelectorAll("script"))) {
            this.inspectNode(script);
        }
    }

    private inspectScript(script: HTMLScriptElement) {
        const src = script.getAttribute("src");
        if (!src) {
            const code = script.textContent ?? "";
            if (!code.trim()) return;
            this.add({
                check: "injected_script",
                detail: "Inline script injected into the page",
                strong: true,
                code: clip(code, CODE_LIMIT),
            });
            return;
        }
        let url: URL;
        try {
            url = new URL(src, location.href);
        } catch {
            return;
        }
        if (url.origin === location.origin) return;
        if (ALLOWED_SCRIPT_HOSTS.includes(url.hostname)) return;
        const isBlob = url.protocol === "blob:" || url.protocol === "data:";
        const isExtension = /-extension:$/.test(url.protocol);
        this.add({
            check: "injected_script",
            detail: `Script loaded from ${isBlob ? url.protocol : url.href.slice(0, 200)}`,
            strong:
                isBlob ||
                CHEAT_TEXT.test(url.href) ||
                (!isExtension && /userscript|cheat|hack/i.test(url.href)),
        });
        if (isBlob) {
            this.sendFetch(url.href)
                .then((res) => res.text())
                .then((code) => {
                    const key = `injected_script|Script loaded from ${url.protocol}`;
                    const existing = this.detections.get(key);
                    if (existing && !existing.code)
                        existing.code = clip(code, CODE_LIMIT);
                })
                .catch(() => {});
        }
    }

    private inspectCanvas(canvas: HTMLCanvasElement) {
        if (canvas.matches(OWN_CANVAS_SELECTOR) || !canvas.isConnected) return;
        const rect = canvas.getBoundingClientRect();
        const area = rect.width * rect.height;
        const viewArea = window.innerWidth * window.innerHeight;
        if (viewArea <= 0 || area < viewArea * 0.3) return;
        const style = getComputedStyle(canvas);
        if (
            style.display === "none" ||
            style.visibility === "hidden" ||
            style.position === "static"
        ) {
            return;
        }
        const detail = `Overlay canvas ${Math.round(rect.width)}x${Math.round(rect.height)} position=${style.position} z-index=${style.zIndex} pointer-events=${style.pointerEvents}`;
        const key = `overlay_canvas|${detail}`;
        if (this.detections.has(key) || this.reported.has(key)) return;
        this.add({ check: "overlay_canvas", detail, strong: true });
    }

    private async snapshot(game: Game | null) {
        try {
            const width = window.innerWidth;
            const height = window.innerHeight;
            const scale = Math.min(1, SCREENSHOT_SIZE / Math.max(width, height, 1));
            const outWidth = Math.max(1, Math.round(width * scale));
            const outHeight = Math.max(1, Math.round(height * scale));
            const makeCanvas = () => {
                const canvas = document.createElement("canvas");
                canvas.width = outWidth;
                canvas.height = outHeight;
                const ctx = canvas.getContext("2d")!;
                ctx.fillStyle = "#1b1b1f";
                ctx.fillRect(0, 0, outWidth, outHeight);
                return { canvas, ctx };
            };

            const fallback = makeCanvas();
            const drawAt = (source: HTMLCanvasElement) => {
                const rect = source.getBoundingClientRect();
                fallback.ctx.drawImage(
                    source,
                    rect.left * scale,
                    rect.top * scale,
                    rect.width * scale,
                    rect.height * scale,
                );
            };

            const replace = new Map<Element, string>();
            const view = game?.m_pixi.view as HTMLCanvasElement | undefined;
            if (game && view) {
                try {
                    game.m_pixi.renderer.render(game.m_pixi.stage);
                    drawAt(view);
                    const rect = view.getBoundingClientRect();
                    const frame = document.createElement("canvas");
                    frame.width = Math.max(1, Math.round(rect.width * scale));
                    frame.height = Math.max(1, Math.round(rect.height * scale));
                    frame
                        .getContext("2d")!
                        .drawImage(view, 0, 0, frame.width, frame.height);
                    replace.set(view, frame.toDataURL("image/jpeg", 0.9));
                } catch {}
            }
            for (const canvas of allCanvases()) {
                if (canvas === view || canvas.matches(OWN_CANVAS_SELECTOR)) continue;
                if (!canvas.isConnected || canvas.width === 0 || canvas.height === 0)
                    continue;
                const style = getComputedStyle(canvas);
                if (style.display === "none" || style.visibility === "hidden") continue;
                try {
                    drawAt(canvas);
                } catch {}
            }

            const urls = new Set<string>();
            let page: Node | null = null;
            try {
                page = clonePage(document.body, urls, replace);
            } catch {}
            const mouse = this.mouse;

            let result = fallback;
            if (page) {
                try {
                    const inlined = new Map<string, string>();
                    await Promise.race([
                        Promise.all(
                            [...urls].slice(0, 150).map(async (url) => {
                                inlined.set(url, await inlineUrl(url));
                            }),
                        ),
                        new Promise((resolve) => setTimeout(resolve, 4000)),
                    ]);
                    const root = document.createElementNS(XHTML, "div");
                    root.setAttribute(
                        "style",
                        `position:relative;overflow:hidden;width:${width}px;height:${height}px;background:#1b1b1f;`,
                    );
                    root.appendChild(page);
                    let markup = new XMLSerializer().serializeToString(root);
                    for (const [url, data] of inlined) {
                        if (!data) continue;
                        markup = markup.split(escapeXml(url)).join(data);
                    }
                    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject x="0" y="0" width="100%" height="100%">${markup}</foreignObject></svg>`;
                    const img = new Image();
                    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
                    await img.decode();
                    const rendered = makeCanvas();
                    rendered.ctx.drawImage(img, 0, 0, outWidth, outHeight);
                    rendered.ctx.getImageData(0, 0, 1, 1);
                    result = rendered;
                } catch {}
            }

            if (mouse) drawCursor(result.ctx, mouse.x * scale, mouse.y * scale);

            for (const quality of [0.8, 0.6, 0.4]) {
                const url = result.canvas.toDataURL("image/jpeg", quality);
                if (url.length < SCREENSHOT_MAX_CHARS) return url;
            }
            return undefined;
        } catch {
            return undefined;
        }
    }

    private inspectStack(stack: string, source: string) {
        if (!stack || !USERSCRIPT_STACK.test(stack)) return;
        const name = /userscript\.html\?name=([^&\s:]+)/i.exec(stack)?.[1];
        let scriptName = "";
        try {
            scriptName = name ? decodeURIComponent(name) : "";
        } catch {
            scriptName = name ?? "";
        }
        const isUserscript = /userscript\.html|\.user\.js/i.test(stack);
        this.add({
            check: "userscript_stack",
            detail: scriptName
                ? `Tampermonkey script "${scriptName}" (${source})`
                : `Extension code in stack (${source})`,
            strong: isUserscript || CHEAT_TEXT.test(stack),
            code: clip(stack, 4000),
        });
    }

    private add(detection: Detection) {
        detection.detail = detection.detail.slice(0, 500);
        if (detection.code) detection.code = clip(detection.code, CODE_LIMIT);
        const key = `${detection.check}|${detection.detail}`;
        if (!this.history.has(key)) this.history.set(key, { ...detection });
        if (this.detections.has(key) || this.reported.has(key)) return;
        if (!this.detections.size) this.firstPendingAt = Date.now();
        this.detections.set(key, detection);
        if (!this.sendTimer) {
            this.sendTimer = window.setTimeout(() => {
                this.sendTimer = 0;
                this.flush();
            }, 4000);
        }
    }

    private budgetCode(detections: Detection[]) {
        let budget = TOTAL_CODE_LIMIT;
        return detections
            .sort((a, b) => Number(b.strong) - Number(a.strong))
            .map((d) => {
                if (!d.code) return d;
                if (d.code.length > budget) return { ...d, code: undefined };
                budget -= d.code.length;
                return d;
            });
    }

    private flush() {
        if (this.reportsSent >= MAX_REPORTS) return;
        const pending = [...this.detections.entries()];
        if (!pending.some(([, d]) => d.strong)) return;

        const inMatch = !!this.game && Date.now() - this.lastGameFrame < IN_MATCH_WINDOW;
        if (!inMatch && Date.now() - this.firstPendingAt < MENU_WAIT) {
            this.sendTimer = window.setTimeout(() => {
                this.sendTimer = 0;
                this.flush();
            }, 1000);
            return;
        }
        const snapshot = this.snapshot(inMatch ? this.game : null);

        this.detections.clear();
        for (const [key] of pending) this.reported.add(key);
        this.reportsSent++;

        void snapshot.then((screenshot) => this.send(pending, screenshot));
    }

    private send(pending: Array<[string, Detection]>, screenshot: string | undefined) {
        const body = {
            context: {
                ...this.context,
                matchSeconds: this.context.matchStart
                    ? Math.round((Date.now() - this.context.matchStart) / 1000)
                    : undefined,
            },
            detections: this.budgetCode(pending.map(([, d]) => d).slice(0, 25)),
            screenshot,
        };

        this.sendFetch(new URL(api.resolveUrl("/api/report_cheat"), location.href).href, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify(body),
            keepalive: JSON.stringify(body).length < 60000,
        }).catch(() => {});
    }
}

export const antiCheat = new AntiCheat();
