import { randomBytes } from "node:crypto";
import fs from "node:fs";
import type { NetcodeConfig } from "../../../configType";
import {
    DatagramType,
    decodePing,
    encodeFrame,
    encodePing,
    FrameReader,
    MaxClientFrameSize,
    MaxDatagramSize,
    NetPingKind,
    readDatagramType,
    type WebTransportInfo,
    WebTransportPath,
} from "../../../shared/net/netcode";
import type { ServerLogger } from "../utils/logger";
import { type GameConnection, serializeDisconnect, updateRtt } from "./connection";
import { certHash, createSelfSignedCert } from "./selfSignedCert";

// Types for @fails-components/webtransport, an optional dependency loaded at
// runtime so the server still starts (WebSocket only) without it.
interface WtBidiStream {
    readable: ReadableStream<Uint8Array>;
    writable: WritableStream<Uint8Array>;
}

interface WtSession {
    ready: Promise<void>;
    closed: Promise<unknown>;
    close(info?: { closeCode?: number; reason?: string }): void;
    datagrams: {
        readable: ReadableStream<Uint8Array>;
        createWritable?: () => WritableStream<Uint8Array>;
        writable?: WritableStream<Uint8Array>;
        maxDatagramSize?: number;
    };
    incomingBidirectionalStreams: ReadableStream<WtBidiStream>;
    userData?: unknown;
    peerAddress?: string;
}

interface WtRequestArgs {
    header: Record<string, string | undefined>;
    [key: string]: unknown;
}

interface WtHttp3Server {
    onSessionRequest(args: { peerAddress?: string }): void;
    setRequestCallback(cb: (args: WtRequestArgs) => Promise<unknown>): void;
    sessionStream(path: string): ReadableStream<WtSession>;
    startServer(): void;
    stopServer(): void;
    ready: Promise<unknown>;
    address(): { port: number; host: string } | null;
}

interface WtClient {
    ready: Promise<void>;
    closed: Promise<unknown>;
    close(): void;
    createBidirectionalStream(): Promise<WtBidiStream>;
}

interface WtLib {
    Http3Server: new (opts: object) => WtHttp3Server;
    WebTransport: new (url: string, opts?: object) => WtClient;
    quicheLoaded: Promise<unknown>;
}

export async function loadWebTransportLib(): Promise<WtLib> {
    const moduleName = "@fails-components/webtransport";
    const lib: WtLib = await import(moduleName);
    await lib.quicheLoaded;
    return lib;
}

export type JoinCheck =
    | { ok: true; gameId: string; ip: string; disconnectReason: string }
    | { ok: false; status: number };

export interface WebTransportHandlers {
    checkJoin(ip: string, query: string): Promise<JoinCheck>;
    isMsgRateLimited(conn: WtConnection): boolean;
    onOpen(conn: WtConnection): void;
    onMsg(conn: WtConnection, data: ArrayBuffer): void;
    onDatagram(conn: WtConnection, data: Uint8Array): void;
    onDrain(conn: WtConnection): void;
    onClose(conn: WtConnection): void;
}

/** "1.2.3.4:5678", "[::1]:5678", "::ffff:1.2.3.4:5678" -> ip */
export function parsePeerAddress(peer: string): string {
    let host = peer;
    if (host.startsWith("[")) {
        host = host.slice(1, host.indexOf("]"));
    } else if (host.split(":").length === 2) {
        host = host.split(":")[0];
    } else if (/:\d+$/.test(host) && host.includes(".")) {
        host = host.slice(0, host.lastIndexOf(":"));
    }
    if (host.startsWith("::ffff:") && host.includes(".")) {
        host = host.slice(7);
    }
    return host;
}

const StreamOpenTimeoutMs = 10_000;
const MaxClientDatagramsPerSec = 250;

export class WtConnection implements GameConnection {
    readonly transport = "webtransport";
    readonly supportsDatagrams = true;
    closed = false;
    congested = false;
    rttMs = -1;
    pingStamp = 0;
    pingSentAt = 0;
    pingCapable = true;
    rateLimit: Record<symbol, number> = {};

    /** reliable bytes whose write has not completed */
    private pending = 0;
    private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
    private dgramWriter: WritableStreamDefaultWriter<Uint8Array> | null = null;
    private dgramWindowStart = 0;
    private dgramWindowCount = 0;
    maxDatagramSize = MaxDatagramSize;

    constructor(
        readonly id: string,
        readonly gameId: string,
        readonly ip: string,
        readonly disconnectReason: string,
        readonly session: WtSession,
        private readonly onDrain: (conn: WtConnection) => void,
    ) {}

    attachStream(stream: WtBidiStream) {
        this.writer = stream.writable.getWriter();
    }

    attachDatagrams() {
        const d = this.session.datagrams;
        const writable = d.createWritable ? d.createWritable() : d.writable;
        if (writable) this.dgramWriter = writable.getWriter();
        if (d.maxDatagramSize && d.maxDatagramSize > 0) {
            this.maxDatagramSize = Math.min(MaxDatagramSize, d.maxDatagramSize);
        }
    }

    /** false once the client goes over the datagram rate */
    countDatagram(now: number) {
        if (now - this.dgramWindowStart >= 1000) {
            this.dgramWindowStart = now;
            this.dgramWindowCount = 0;
        }
        return ++this.dgramWindowCount <= MaxClientDatagramsPerSec;
    }

    send(data: Uint8Array | ArrayBuffer) {
        if (this.closed || !this.writer) return;
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        const frame = encodeFrame(bytes);
        const size = frame.byteLength;
        this.pending += size;
        this.writer.write(frame).then(
            () => {
                this.pending -= size;
                if (this.congested) this.onDrain(this);
            },
            () => {
                this.pending -= size;
            },
        );
    }

    sendDatagram(data: Uint8Array) {
        const writer = this.dgramWriter;
        if (this.closed || !writer) return;
        if (data.byteLength > this.maxDatagramSize) return;
        // drop instead of queueing stale data
        if (writer.desiredSize !== null && writer.desiredSize <= 0) return;
        writer.write(data).catch(() => {});
    }

    bufferedAmount() {
        return this.pending;
    }

    end(reason?: string) {
        if (this.closed) return;
        this.closed = true;
        const writer = this.writer;
        const close = () => {
            try {
                this.session.close({ closeCode: 0, reason: reason ?? "" });
            } catch {}
        };
        if (!writer) {
            close();
            return;
        }
        const done = reason
            ? writer
                  .write(encodeFrame(serializeDisconnect(reason)))
                  .then(() => writer.close())
            : writer.close();
        // let the disconnect reason flush before closing the session
        const timeout = new Promise((resolve) => setTimeout(resolve, 1000));
        Promise.race([done, timeout]).then(close, close);
    }
}

export class WebTransportGameServer {
    private server: WtHttp3Server | null = null;
    private certHashes: string[] | undefined;
    private nextId = 0;

    constructor(
        readonly config: NetcodeConfig["webTransport"],
        readonly inputDatagrams: boolean,
        readonly fallbackSsl: { keyFile: string; certFile: string } | undefined,
        readonly handlers: WebTransportHandlers,
        readonly logger: ServerLogger,
    ) {}

    /** null until started */
    get info(): WebTransportInfo | null {
        if (!this.server) return null;
        return {
            port: this.config.publicPort ?? this.config.port,
            host: this.config.publicHost || undefined,
            certHashes: this.certHashes,
            inputDatagrams: this.inputDatagrams,
        };
    }

    async start(): Promise<boolean> {
        let cert: string;
        let key: string;
        if (this.config.selfSigned) {
            const generated = createSelfSignedCert();
            cert = generated.cert;
            key = generated.key;
            this.certHashes = [generated.hash];
            this.logger.warn(
                `WebTransport: using a generated self signed certificate (development only), valid until ${generated.notAfter.toISOString()}`,
            );
        } else {
            const certFile = this.config.certFile ?? this.fallbackSsl?.certFile;
            const keyFile = this.config.keyFile ?? this.fallbackSsl?.keyFile;
            if (!certFile || !keyFile) {
                this.logger.error(
                    "WebTransport: no certificate configured (netcode.webTransport.certFile/keyFile or gameServer.ssl), not starting",
                );
                return false;
            }
            cert = fs.readFileSync(certFile, "utf8");
            key = fs.readFileSync(keyFile, "utf8");
            this.logger.info(`WebTransport: certificate sha-256 ${certHash(cert)}`);
        }

        let lib: WtLib;
        try {
            lib = await loadWebTransportLib();
        } catch (err) {
            this.logger.error(
                "WebTransport: failed to load @fails-components/webtransport, staying WebSocket only:",
                err,
            );
            return false;
        }

        const server = new lib.Http3Server({
            port: this.config.port,
            host: this.config.host,
            secret: randomBytes(32).toString("hex"),
            cert,
            privKey: key,
        });

        let requestPeer = "";
        const onSessionRequest = server.onSessionRequest.bind(server);
        server.onSessionRequest = (args) => {
            requestPeer = args.peerAddress ?? "";
            try {
                onSessionRequest(args);
            } finally {
                requestPeer = "";
            }
        };

        server.setRequestCallback(async (args: WtRequestArgs) => {
            const ip = parsePeerAddress(requestPeer);
            const path = args.header[":path"] ?? "";
            const queryIdx = path.indexOf("?");
            const pathname = queryIdx >= 0 ? path.slice(0, queryIdx) : path;
            const query = queryIdx >= 0 ? path.slice(queryIdx + 1) : "";
            if (pathname !== WebTransportPath) {
                return { ...args, path: WebTransportPath, status: 404 };
            }
            if (!ip) {
                this.logger.error("WebTransport: no peer address, refusing session");
                return { ...args, path: WebTransportPath, status: 500 };
            }
            let check: JoinCheck;
            try {
                check = await this.handlers.checkJoin(ip, query);
            } catch (err) {
                this.logger.warn("WebTransport: join check failed", err);
                check = { ok: false, status: 500 };
            }
            if (!check.ok) {
                return { ...args, path: WebTransportPath, status: check.status };
            }
            return {
                ...args,
                path: WebTransportPath,
                status: 200,
                userData: check,
            };
        });

        const sessions = server.sessionStream(WebTransportPath);
        server.startServer();
        await server.ready;
        this.server = server;

        void this.acceptLoop(sessions);

        const addr = server.address();
        this.logger.info(
            `WebTransport (HTTP/3, UDP) listening on ${addr?.host ?? this.config.host}:${addr?.port ?? this.config.port}`,
        );
        return true;
    }

    stop() {
        this.server?.stopServer();
        this.server = null;
    }

    private async acceptLoop(sessions: ReadableStream<WtSession>) {
        const reader = sessions.getReader();
        while (true) {
            let result: ReadableStreamReadResult<WtSession>;
            try {
                result = await reader.read();
            } catch (err) {
                this.logger.warn("WebTransport: session stream ended", err);
                return;
            }
            if (result.done) return;
            this.handleSession(result.value).catch((err) => {
                this.logger.warn("WebTransport: session error", err);
            });
        }
    }

    private async handleSession(session: WtSession) {
        const check = session.userData as JoinCheck | undefined;
        if (!check || !check.ok) {
            session.close({ closeCode: 1, reason: "forbidden" });
            return;
        }
        await session.ready;

        const conn = new WtConnection(
            `wt-${++this.nextId}-${randomBytes(8).toString("hex")}`,
            check.gameId,
            check.ip,
            check.disconnectReason,
            session,
            (c) => this.handlers.onDrain(c),
        );

        // the client opens one bidirectional stream for the reliable channel
        const streamReader = session.incomingBidirectionalStreams.getReader();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), StreamOpenTimeoutMs);
        });
        const first = await Promise.race([
            streamReader.read().then((r) => (r.done ? null : r.value)),
            timeout,
        ]).catch(() => null);
        clearTimeout(timer);
        try {
            streamReader.releaseLock();
        } catch {}
        if (!first) {
            try {
                session.close({ closeCode: 1, reason: "no stream" });
            } catch {}
            return;
        }

        conn.attachStream(first);
        conn.attachDatagrams();

        let closedHandled = false;
        const onClosed = () => {
            if (closedHandled) return;
            closedHandled = true;
            conn.closed = true;
            this.handlers.onClose(conn);
        };
        session.closed.then(onClosed, onClosed);

        this.handlers.onOpen(conn);
        if (conn.closed) return;

        void this.readStream(conn, first.readable);
        void this.readDatagrams(conn);
    }

    private async readStream(conn: WtConnection, readable: ReadableStream<Uint8Array>) {
        const frames = new FrameReader(MaxClientFrameSize);
        const reader = readable.getReader();
        try {
            while (!conn.closed) {
                const { value, done } = await reader.read();
                if (done) break;
                if (!value) continue;
                let complete: Uint8Array[];
                try {
                    complete = frames.push(value);
                } catch {
                    // oversized frame, like a WebSocket message over maxPayloadLength
                    conn.end();
                    break;
                }
                for (const frame of complete) {
                    if (conn.closed) break;
                    if (this.handlers.isMsgRateLimited(conn)) {
                        this.logger.warn("Game WebTransport rate limited, closing.");
                        conn.end();
                        break;
                    }
                    this.handlers.onMsg(conn, frame.buffer as ArrayBuffer);
                }
            }
        } catch {}
        if (!conn.closed) conn.end();
    }

    private async readDatagrams(conn: WtConnection) {
        const reader = conn.session.datagrams.readable.getReader();
        try {
            while (!conn.closed) {
                const { value, done } = await reader.read();
                if (done) break;
                if (!value || value.byteLength === 0) continue;
                if (!conn.countDatagram(Date.now())) continue;
                this.handleDatagram(conn, value);
            }
        } catch {}
    }

    private handleDatagram(conn: WtConnection, data: Uint8Array) {
        switch (readDatagramType(data)) {
            case DatagramType.Ping: {
                const ping = decodePing(data);
                if (!ping) return;
                if (ping.kind === NetPingKind.ClientRequest) {
                    conn.sendDatagram(
                        encodePing(DatagramType.Ping, NetPingKind.ServerEcho, ping.stamp),
                    );
                } else if (
                    ping.kind === NetPingKind.ClientEcho &&
                    ping.stamp === conn.pingStamp
                ) {
                    updateRtt(conn, performance.now() - conn.pingSentAt);
                }
                return;
            }
            case DatagramType.Input:
                if (data.byteLength > 128) return;
                this.handlers.onDatagram(conn, data);
                return;
            default:
                return;
        }
    }
}
