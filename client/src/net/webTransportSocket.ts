import {
    encodeFrame,
    FrameReader,
    type NetTransportKind,
    type NetTransportMode,
    type WebTransportInfo,
    WebTransportPath,
} from "../../../shared/net/netcode";

/** the part of the WebSocket API the game uses */
export interface GameSocket {
    readonly readyState: number;
    binaryType: BinaryType;
    onopen: ((ev: Event) => unknown) | null;
    onmessage: ((ev: MessageEvent) => unknown) | null;
    onerror: ((ev: Event) => unknown) | null;
    onclose: ((ev: CloseEvent) => unknown) | null;
    send(data: ArrayBufferLike | ArrayBufferView): void;
    close(): void;
}

export const SocketState = {
    Connecting: 0,
    Open: 1,
    Closing: 2,
    Closed: 3,
} as const;

const MaxServerFrameSize = 4 * 1024 * 1024;

function hexToBytes(hex: string) {
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) {
        out[i] = Number.parseInt(hex.substr(i * 2, 2), 16);
    }
    return out;
}

/** WebSocket shaped: one reliable stream through onmessage, plus datagrams */
export class WebTransportSocket implements GameSocket {
    readonly CONNECTING = 0;
    readonly OPEN = 1;
    readonly CLOSING = 2;
    readonly CLOSED = 3;

    readonly transport: NetTransportKind = "webtransport";
    binaryType: BinaryType = "arraybuffer";
    readyState: number = SocketState.Connecting;

    onopen: ((ev: Event) => unknown) | null = null;
    onmessage: ((ev: MessageEvent) => unknown) | null = null;
    onerror: ((ev: Event) => unknown) | null = null;
    onclose: ((ev: CloseEvent) => unknown) | null = null;
    ondatagram: ((data: Uint8Array) => void) | null = null;

    maxDatagramSize = 1100;

    private wt: WebTransport;
    private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
    private dgramWriter: WritableStreamDefaultWriter<Uint8Array> | null = null;
    private connectTimer = 0;
    private closeFired = false;

    constructor(url: string, certHashes: string[] | undefined, connectTimeoutMs: number) {
        const options: WebTransportOptions = {};
        if (certHashes?.length) {
            options.serverCertificateHashes = certHashes.map((hash) => ({
                algorithm: "sha-256",
                value: hexToBytes(hash),
            }));
        }
        this.wt = new WebTransport(url, options);

        this.connectTimer = window.setTimeout(() => {
            if (this.readyState === SocketState.Connecting) {
                this.fail("connect timeout");
            }
        }, connectTimeoutMs);

        this.wt.ready
            .then(async () => {
                const stream = await this.wt.createBidirectionalStream();
                if (this.readyState !== SocketState.Connecting) return;
                window.clearTimeout(this.connectTimer);
                this.writer = stream.writable.getWriter();

                const datagrams = this.wt.datagrams;
                try {
                    // let the browser drop stale datagrams
                    datagrams.outgoingMaxAge = 100;
                    datagrams.outgoingHighWaterMark = 4;
                } catch {}
                if (datagrams.maxDatagramSize > 0) {
                    this.maxDatagramSize = datagrams.maxDatagramSize;
                }
                this.dgramWriter = datagrams.writable.getWriter();

                this.readyState = SocketState.Open;
                this.onopen?.(new Event("open"));
                void this.readStream(stream.readable);
                void this.readDatagrams(datagrams.readable);
            })
            .catch((err) => {
                this.fail(String(err));
            });

        this.wt.closed.then(
            (info) => this.finish(1000, info?.reason ?? "", true),
            (err) => this.finish(1006, String(err), false),
        );
    }

    send(data: ArrayBufferLike | ArrayBufferView) {
        if (this.readyState !== SocketState.Open || !this.writer) return;
        const bytes = ArrayBuffer.isView(data)
            ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
            : new Uint8Array(data);
        this.writer.write(encodeFrame(bytes)).catch(() => {});
    }

    /** false if not queued */
    sendDatagram(data: Uint8Array) {
        const writer = this.dgramWriter;
        if (this.readyState !== SocketState.Open || !writer) return false;
        if (data.byteLength > this.maxDatagramSize) return false;
        if (writer.desiredSize !== null && writer.desiredSize <= 0) return false;
        writer.write(data).catch(() => {});
        return true;
    }

    close() {
        if (this.readyState >= SocketState.Closing) return;
        this.readyState = SocketState.Closing;
        window.clearTimeout(this.connectTimer);
        try {
            this.wt.close({ closeCode: 0, reason: "" });
        } catch {
            this.finish(1000, "", true);
        }
    }

    private fail(reason: string) {
        if (this.readyState >= SocketState.Closing) return;
        this.onerror?.(new Event("error"));
        try {
            this.wt.close({ closeCode: 1, reason: "" });
        } catch {}
        this.finish(1006, reason, false);
    }

    private finish(code: number, reason: string, wasClean: boolean) {
        window.clearTimeout(this.connectTimer);
        this.readyState = SocketState.Closed;
        if (this.closeFired) return;
        this.closeFired = true;
        this.onclose?.(new CloseEvent("close", { code, reason, wasClean }));
    }

    private async readStream(readable: ReadableStream<Uint8Array>) {
        const frames = new FrameReader(MaxServerFrameSize);
        const reader = readable.getReader();
        try {
            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                if (!value) continue;
                for (const frame of frames.push(value)) {
                    if (this.readyState !== SocketState.Open) return;
                    this.onmessage?.(new MessageEvent("message", { data: frame.buffer }));
                }
            }
        } catch {
            // reset or oversized frame
            this.close();
        }
    }

    private async readDatagrams(readable: ReadableStream<Uint8Array>) {
        const reader = readable.getReader();
        try {
            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                if (value && this.readyState === SocketState.Open) {
                    this.ondatagram?.(value);
                }
            }
        } catch {}
    }
}

export function webTransportSupported() {
    return typeof window !== "undefined" && typeof window.WebTransport === "function";
}

export interface GameSocketTarget {
    transport: NetTransportKind;
    url: string;
    certHashes?: string[];
    inputDatagrams?: boolean;
}

/** "host:port" / "[v6]:port" / "host" -> hostname */
function hostnameOf(host: string) {
    if (host.startsWith("[")) return host.slice(0, host.indexOf("]") + 1);
    const idx = host.lastIndexOf(":");
    return idx >= 0 && host.indexOf(":") === idx ? host.slice(0, idx) : host;
}

const WtFailKey = "survev_wt_failed_until";
const WtFailBackoffMs = 10 * 60 * 1000;

/** the next joins skip WebTransport for a while */
export function noteWebTransportFailure() {
    try {
        sessionStorage.setItem(WtFailKey, String(Date.now() + WtFailBackoffMs));
    } catch {}
}

export function noteWebTransportSuccess() {
    try {
        sessionStorage.removeItem(WtFailKey);
    } catch {}
}

function recentWebTransportFailure() {
    try {
        return Number(sessionStorage.getItem(WtFailKey) || 0) > Date.now();
    } catch {
        return false;
    }
}

export function resolveTransportMode(
    configured: NetTransportMode | undefined,
): NetTransportMode {
    const param = new URLSearchParams(window.location.search).get("transport");
    if (param === "websocket" || param === "ws") return "websocket";
    if (param === "webtransport" || param === "wt") return "webtransport";
    if (param === "auto") return "auto";
    return configured ?? "auto";
}

/**
 * Connection attempts in order. auto: WebTransport then WebSocket.
 * webtransport (testing): no fallback if the WebTransport connection fails.
 */
export function buildGameSocketTargets(
    mode: NetTransportMode,
    match: {
        hosts: string[];
        useHttps: boolean;
        gameId: string;
        webTransport?: WebTransportInfo;
    },
): GameSocketTarget[] {
    const ws: GameSocketTarget[] = match.hosts.map((host) => ({
        transport: "websocket",
        url: `ws${match.useHttps ? "s" : ""}://${host}/play?gameId=${match.gameId}`,
    }));
    const info = match.webTransport;
    const wtHosts = info?.host ? [info.host] : match.hosts.map(hostnameOf);
    const wt: GameSocketTarget[] =
        info && webTransportSupported()
            ? wtHosts.map((host) => ({
                  transport: "webtransport",
                  url: `https://${host}:${info.port}${WebTransportPath}?gameId=${match.gameId}`,
                  certHashes: info.certHashes,
                  inputDatagrams: !!info.inputDatagrams,
              }))
            : [];

    switch (mode) {
        case "websocket":
            return ws;
        case "webtransport":
            if (wt.length) return wt;
            console.warn("WebTransport unavailable, using WebSocket");
            return ws;
        default:
            return recentWebTransportFailure() ? ws : [...wt, ...ws];
    }
}

export const WebTransportConnectTimeoutMs = 4000;

export function createGameSocket(target: GameSocketTarget): GameSocket {
    if (target.transport === "webtransport") {
        return new WebTransportSocket(
            target.url,
            target.certHashes,
            WebTransportConnectTimeoutMs,
        );
    }
    const ws = new WebSocket(target.url);
    ws.binaryType = "arraybuffer";
    return ws;
}
