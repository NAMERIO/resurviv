import type { WebSocket } from "uWebSockets.js";
import * as net from "../../../shared/net/net";
import type { NetTransportKind } from "../../../shared/net/netcode";
import type { GameSocketData } from "../utils/types";

/** A player connection in the main process, WebSocket or WebTransport. */
export interface GameConnection {
    readonly id: string;
    readonly gameId: string;
    readonly ip: string;
    readonly transport: NetTransportKind;
    readonly supportsDatagrams: boolean;
    closed: boolean;
    congested: boolean;
    /** -1 until measured */
    rttMs: number;
    pingStamp: number;
    pingSentAt: number;
    /**
     * Only clients that sent a NetPing get pinged: older clients would misread
     * the ping body as other messages.
     */
    pingCapable: boolean;

    send(data: Uint8Array | ArrayBuffer): void;
    sendDatagram(data: Uint8Array): void;
    bufferedAmount(): number;
    end(reason?: string): void;
}

export function serializeDisconnect(reason: string) {
    const disconnectMsg = new net.DisconnectMsg();
    disconnectMsg.reason = reason;
    const stream = new net.MsgStream(new ArrayBuffer(128));
    stream.serializeMsg(net.MsgType.Disconnect, disconnectMsg);
    return stream.getBuffer();
}

export function updateRtt(conn: GameConnection, sampleMs: number) {
    if (!(sampleMs >= 0) || sampleMs > 5000) return;
    conn.rttMs = conn.rttMs < 0 ? sampleMs : conn.rttMs + (sampleMs - conn.rttMs) * 0.2;
}

export class WsConnection implements GameConnection {
    readonly transport = "websocket";
    readonly supportsDatagrams = false;
    congested = false;
    rttMs = -1;
    pingStamp = 0;
    pingSentAt = 0;
    pingCapable = false;

    constructor(
        readonly socket: WebSocket<GameSocketData>,
        readonly closeOnDrop: boolean,
    ) {}

    get data() {
        return this.socket.getUserData();
    }

    get id() {
        return this.data.id;
    }

    get gameId() {
        return this.data.gameId;
    }

    get ip() {
        return this.data.ip;
    }

    get closed() {
        return this.data.closed;
    }

    set closed(closed: boolean) {
        this.data.closed = closed;
    }

    send(data: Uint8Array | ArrayBuffer) {
        if (this.data.closed) return;
        const status = this.socket.send(data, true, false);
        // 2 = dropped over maxBackpressure, the client would stay desynced
        if (status === 2 && this.closeOnDrop) {
            this.end("index-lost-connection-server");
        }
    }

    sendDatagram(_data: Uint8Array) {}

    bufferedAmount() {
        if (this.data.closed) return 0;
        return this.socket.getBufferedAmount();
    }

    end(reason?: string) {
        if (this.data.closed) return;
        if (reason) {
            this.socket.send(serializeDisconnect(reason), true, false);
        }
        this.socket.end();
        this.data.closed = true;
    }
}
