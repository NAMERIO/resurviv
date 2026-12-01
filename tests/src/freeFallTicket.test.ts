import { describe, expect, test } from "vitest";
import {
    FreeFallTicket,
    isFreeFallTicketLive,
} from "../../shared/defs/gameObjects/freeFallTicketDefs";
import { FreeFallTicketMsg } from "../../shared/net/freeFallTicketMsg";
import * as net from "../../shared/net/net";

describe("Free Fall Ticket expiry", () => {
    test("stops at midnight UTC on Jan 1 2027", () => {
        expect(isFreeFallTicketLive(FreeFallTicket.expiresAt - 1)).toBe(true);
        expect(isFreeFallTicketLive(FreeFallTicket.expiresAt)).toBe(false);
    });
});

test("FreeFallTicketMsg survives serialization", () => {
    const stream = new net.MsgStream(new ArrayBuffer(64)).stream;
    const sent = new FreeFallTicketMsg();
    sent.finderId = 512;
    sent.recipientIds = [512, 7, 65000];
    sent.pos = { x: 512, y: 256 };
    sent.layer = 1;
    sent.serialize(stream);

    stream.index = 0;
    const received = new FreeFallTicketMsg();
    received.deserialize(stream);
    expect(received.finderId).toBe(512);
    expect(received.recipientIds).toEqual([512, 7, 65000]);
    expect(received.pos.x).toBeCloseTo(512, 0);
    expect(received.pos.y).toBeCloseTo(256, 0);
    expect(received.layer).toBe(1);
});
