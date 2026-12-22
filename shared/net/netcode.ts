// Hybrid WebSocket / WebTransport netcode. The reliable channel carries the
// normal game messages, datagrams only carry data that is safe to lose.
import type { Vec2 } from "../utils/v2";
import { InputMsg } from "./inputMsg";
import { BitStream } from "./net";
import {
    deserializePredictionData,
    type PredictionData,
    serializePredictionData,
} from "./updateMsg";

export type NetTransportKind = "websocket" | "webtransport";
export type NetTransportMode = "auto" | NetTransportKind;

/** Sent in the find_game response when WebTransport is enabled. */
export interface WebTransportInfo {
    port: number;
    /** defaults to the WebSocket host */
    host?: string;
    /** self signed certificate hashes, development only */
    certHashes?: string[];
    /** the server accepts movement/aim from input datagrams */
    inputDatagrams?: boolean;
}

export const WebTransportPath = "/play";

/** below the usual ~1200 byte QUIC datagram limit */
export const MaxDatagramSize = 1100;

/** same as the WebSocket maxPayloadLength */
export const MaxClientFrameSize = 1024;

export enum DatagramType {
    Input = 1,
    FastState = 2,
    Ping = 3,
}

export enum NetPingKind {
    ClientRequest = 0,
    ServerEcho = 1,
    ServerRequest = 2,
    ClientEcho = 3,
}

/** > 0 when `a` is newer than `b` (16 bit wrapping counters) */
export function seq16Diff(a: number, b: number) {
    const d = (a - b) & 0xffff;
    return d >= 0x8000 ? d - 0x10000 : d;
}

/** > 0 when `a` is newer than `b` (32 bit wrapping counters) */
export function seq32Diff(a: number, b: number) {
    const d = (a - b) >>> 0;
    return d >= 0x80000000 ? d - 0x100000000 : d;
}

const FrameHeaderSize = 4;

/** u32 little endian length prefix + data */
export function encodeFrame(data: Uint8Array): Uint8Array {
    const out = new Uint8Array(FrameHeaderSize + data.byteLength);
    new DataView(out.buffer).setUint32(0, data.byteLength, true);
    out.set(data, FrameHeaderSize);
    return out;
}

export class FrameReader {
    private buf = new Uint8Array(0);
    private len = 0;

    constructor(readonly maxFrameSize: number) {}

    get bufferedBytes() {
        return this.len;
    }

    /** returns the frames completed by this chunk, throws on oversized frames */
    push(chunk: Uint8Array): Uint8Array[] {
        if (this.len + chunk.byteLength > this.buf.byteLength) {
            const next = new Uint8Array(
                Math.max(this.buf.byteLength * 2, this.len + chunk.byteLength, 256),
            );
            next.set(this.buf.subarray(0, this.len));
            this.buf = next;
        }
        this.buf.set(chunk, this.len);
        this.len += chunk.byteLength;

        const frames: Uint8Array[] = [];
        let offset = 0;
        const view = new DataView(this.buf.buffer, this.buf.byteOffset);
        while (this.len - offset >= FrameHeaderSize) {
            const size = view.getUint32(offset, true);
            if (size > this.maxFrameSize) {
                throw new Error(
                    `frame of ${size} bytes is over the ${this.maxFrameSize} limit`,
                );
            }
            if (this.len - offset - FrameHeaderSize < size) break;
            const start = offset + FrameHeaderSize;
            frames.push(this.buf.slice(start, start + size));
            offset = start + size;
        }
        if (offset > 0) {
            this.buf.copyWithin(0, offset, this.len);
            this.len -= offset;
        }
        return frames;
    }
}

function newStream(size = MaxDatagramSize) {
    return new BitStream(new ArrayBuffer(size));
}

function finish(s: BitStream) {
    s.writeAlignToNextByte();
    return new Uint8Array(s.buffer as ArrayBuffer, 0, s.byteIndex);
}

export function readDatagramType(data: Uint8Array): DatagramType | 0 {
    return data.byteLength > 0 ? (data[0] as DatagramType) : 0;
}

/** InputMsg with only the continuous fields (movement, aim, touch) */
export function encodeInputDatagram(msg: InputMsg): Uint8Array {
    const s = newStream(128);
    s.writeUint8(DatagramType.Input);
    const copy = new InputMsg();
    copy.seq = msg.seq;
    copy.moveLeft = msg.moveLeft;
    copy.moveRight = msg.moveRight;
    copy.moveUp = msg.moveUp;
    copy.moveDown = msg.moveDown;
    copy.vehicleBrake = msg.vehicleBrake;
    copy.portrait = msg.portrait;
    copy.touchMoveActive = msg.touchMoveActive;
    copy.touchMoveDir = msg.touchMoveDir;
    copy.touchMoveLen = msg.touchMoveLen;
    copy.toMouseDir = msg.toMouseDir;
    copy.toMouseLen = msg.toMouseLen;
    copy.amongUsCamerasOpen = msg.amongUsCamerasOpen;
    copy.spectatorFreeCam = msg.spectatorFreeCam;
    copy.spectatorFreeCamZoom = msg.spectatorFreeCamZoom;
    copy.inputId = msg.inputId;
    copy.serialize(s);
    return finish(s);
}

export function decodeInputDatagram(data: Uint8Array): InputMsg {
    const s = new BitStream(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength);
    if (s.readUint8() !== DatagramType.Input) throw new Error("not an input datagram");
    const msg = new InputMsg();
    msg.deserialize(s);
    return msg;
}

/** shooting and discrete actions are never copied, they stay reliable only */
export function copyContinuousInput(dst: InputMsg, src: InputMsg) {
    dst.moveLeft = src.moveLeft;
    dst.moveRight = src.moveRight;
    dst.moveUp = src.moveUp;
    dst.moveDown = src.moveDown;
    dst.vehicleBrake = src.vehicleBrake;
    dst.portrait = src.portrait;
    dst.touchMoveActive = src.touchMoveActive;
    dst.touchMoveDir = src.touchMoveDir;
    dst.touchMoveLen = src.touchMoveLen;
    dst.toMouseDir = src.toMouseDir;
    dst.toMouseLen = src.toMouseLen;
    dst.amongUsCamerasOpen = src.amongUsCamerasOpen;
    dst.spectatorFreeCam = src.spectatorFreeCam;
    dst.spectatorFreeCamZoom = src.spectatorFreeCamZoom;
}

export interface FastStatePlayer {
    id: number;
    pos: Vec2;
    dir: Vec2;
}

export interface FastState {
    seq: number;
    serverTime: number;
    ack: number;
    activeId: number;
    activePos: Vec2 | null;
    activeLayer: number;
    prediction: PredictionData | null;
    players: FastStatePlayer[];
}

/** same position quantization as the player part update */
export function encodeFastState(state: FastState, maxSize = MaxDatagramSize) {
    const s = newStream(maxSize);
    s.writeUint8(DatagramType.FastState);
    s.writeUint16(state.seq);
    s.writeUint32(state.serverTime);
    s.writeUint8(state.ack);
    s.writeUint16(state.activeId);
    s.writeBoolean(!!state.activePos);
    if (state.activePos) {
        s.writeMapPos(state.activePos);
        s.writeBits(state.activeLayer, 2);
    }
    s.writeBoolean(!!state.prediction);
    if (state.prediction) {
        serializePredictionData(s, state.prediction);
    }
    s.writeAlignToNextByte();

    // 2 bytes id + 4 bytes pos + 2 bytes dir per player
    const room = Math.floor((maxSize - s.byteIndex - 1) / 8);
    const count = Math.min(state.players.length, room, 255);
    s.writeUint8(count);
    for (let i = 0; i < count; i++) {
        const p = state.players[i];
        s.writeUint16(p.id);
        s.writeMapPos(p.pos);
        s.writeUnitVec(p.dir, 8);
    }
    return finish(s);
}

export function decodeFastState(data: Uint8Array): FastState {
    const s = new BitStream(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength);
    if (s.readUint8() !== DatagramType.FastState) throw new Error("not a fast state");
    const seq = s.readUint16();
    const serverTime = s.readUint32();
    const ack = s.readUint8();
    const activeId = s.readUint16();
    let activePos: Vec2 | null = null;
    let activeLayer = 0;
    if (s.readBoolean()) {
        activePos = s.readMapPos();
        activeLayer = s.readBits(2);
    }
    let prediction: PredictionData | null = null;
    if (s.readBoolean()) {
        prediction = deserializePredictionData(s);
    }
    s.readAlignToNextByte();
    const count = s.readUint8();
    const players: FastStatePlayer[] = [];
    for (let i = 0; i < count; i++) {
        const id = s.readUint16();
        const pos = s.readMapPos();
        const dir = s.readUnitVec(8);
        players.push({ id, pos, dir });
    }
    return {
        seq,
        serverTime,
        ack,
        activeId,
        activePos,
        activeLayer,
        prediction,
        players,
    };
}

/** prefix is DatagramType.Ping or MsgType.NetPing */
export function encodePing(prefix: number, kind: NetPingKind, stamp: number) {
    const out = new Uint8Array(6);
    out[0] = prefix;
    out[1] = kind;
    new DataView(out.buffer).setUint32(2, stamp >>> 0, true);
    return out;
}

export function decodePing(
    data: Uint8Array,
): { kind: NetPingKind; stamp: number } | null {
    if (data.byteLength !== 6) return null;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    return { kind: data[1] as NetPingKind, stamp: view.getUint32(2, true) };
}
