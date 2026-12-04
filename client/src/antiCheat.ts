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
    ["window.requestAnimationFrame", () => window.requestAnimationFrame, true],
    ["performance.now", () => performance.now, true],
    ["Date.now", () => Date.now, true],
    ["Math.atan2", () => Math.atan2, true],
    [
        "HTMLCanvasElement.prototype.getContext",
        () => HTMLCanvasElement.prototype.getContext,
        true,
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
                true,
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
                    true,
                ],
                [
                    `WebGL2RenderingContext.prototype.${name}`,
                    () => window.WebGL2RenderingContext?.prototype[name],
                    true,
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

        this.scan();
        setInterval(() => this.scan(), SCAN_INTERVAL);
    }

    setMatch(context: ReportContext) {
        this.context = { ...this.context, ...context };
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

        for (const canvas of Array.from(document.querySelectorAll("canvas"))) {
            this.inspectCanvas(canvas);
        }

        for (const el of Array.from(document.body?.children ?? [])) {
            if (el.shadowRoot) {
                const text = visibleText(el.shadowRoot);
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

    private snapshot(game: Game) {
        try {
            const width = window.innerWidth;
            const height = window.innerHeight;
            const scale = Math.min(1, SCREENSHOT_SIZE / Math.max(width, height, 1));
            const copy = document.createElement("canvas");
            copy.width = Math.max(1, Math.round(width * scale));
            copy.height = Math.max(1, Math.round(height * scale));
            const ctx = copy.getContext("2d");
            if (!ctx) return undefined;
            ctx.fillStyle = "#1b1b1f";
            ctx.fillRect(0, 0, copy.width, copy.height);

            const drawAt = (source: HTMLCanvasElement) => {
                const rect = source.getBoundingClientRect();
                ctx.drawImage(
                    source,
                    rect.left * scale,
                    rect.top * scale,
                    rect.width * scale,
                    rect.height * scale,
                );
            };

            const view = game.m_pixi.view as HTMLCanvasElement;
            try {
                game.m_pixi.renderer.render(game.m_pixi.stage);
                drawAt(view);
            } catch {}
            for (const canvas of Array.from(document.querySelectorAll("canvas"))) {
                if (canvas === view || canvas.matches(OWN_CANVAS_SELECTOR)) continue;
                if (!canvas.isConnected || canvas.width === 0 || canvas.height === 0)
                    continue;
                const style = getComputedStyle(canvas);
                if (style.display === "none" || style.visibility === "hidden") continue;
                try {
                    drawAt(canvas);
                } catch {}
            }

            for (const quality of [0.8, 0.6, 0.4]) {
                const url = copy.toDataURL("image/jpeg", quality);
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
        const screenshot = inMatch && this.game ? this.snapshot(this.game) : undefined;

        this.detections.clear();
        for (const [key] of pending) this.reported.add(key);
        this.reportsSent++;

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
