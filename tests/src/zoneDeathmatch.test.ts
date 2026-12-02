import { expect, test } from "vitest";
import {
    getPrivateLobbyMiniGameDef,
    isFreeForAllMiniGame,
    privateLobbyMiniGameUsesRounds,
    privateLobbyMiniGameUsesZone,
} from "../../shared/defs/miniGame";
import * as net from "../../shared/net/net";

test("ZoneDeathmatchMsg survives serialization", () => {
    const stream = new net.MsgStream(new ArrayBuffer(512)).stream;
    const sent = new net.ZoneDeathmatchMsg();
    sent.firstTo = 3;
    sent.roundNumber = 2;
    sent.respawnsClosed = true;
    sent.roundOver = true;
    sent.matchOver = false;
    sent.nextRoundIn = 4.2;
    sent.roundWinner = "alpha";
    sent.firstRoundShown = 1;
    sent.roundResults = [
        { name: "alpha", wins: 1 },
        { name: "", wins: 0 },
        { name: "bravo", wins: 1 },
    ];
    sent.serialize(stream);

    stream.index = 0;
    const received = new net.ZoneDeathmatchMsg();
    received.deserialize(stream);
    expect(received.firstTo).toBe(3);
    expect(received.roundNumber).toBe(2);
    expect(received.respawnsClosed).toBe(true);
    expect(received.roundOver).toBe(true);
    expect(received.matchOver).toBe(false);
    expect(received.nextRoundIn).toBe(5);
    expect(received.roundWinner).toBe("alpha");
    expect(received.firstRoundShown).toBe(1);
    expect(received.roundResults).toEqual(sent.roundResults);
});

test("Zone Deathmatch is a free-for-all round mode with a zone", () => {
    expect(getPrivateLobbyMiniGameDef("zone_deathmatch").singleTeam).toBe(true);
    expect(isFreeForAllMiniGame("zone_deathmatch")).toBe(true);
    expect(privateLobbyMiniGameUsesRounds("zone_deathmatch")).toBe(true);
    expect(privateLobbyMiniGameUsesZone("zone_deathmatch")).toBe(true);
});
