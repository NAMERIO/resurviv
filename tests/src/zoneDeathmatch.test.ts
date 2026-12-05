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
    sent.totalGames = 3;
    sent.roundNumber = 2;
    sent.respawnsClosed = true;
    sent.roundOver = true;
    sent.matchOver = false;
    sent.nextRoundIn = 4.2;
    sent.roundWinner = "alpha";
    sent.matchWinner = "";
    sent.standings = [
        { name: "alpha", halfPoints: 5 },
        { name: "bravo", halfPoints: 2 },
        { name: "charlie", halfPoints: 0 },
    ];
    sent.serialize(stream);

    stream.index = 0;
    const received = new net.ZoneDeathmatchMsg();
    received.deserialize(stream);
    expect(received.totalGames).toBe(3);
    expect(received.roundNumber).toBe(2);
    expect(received.respawnsClosed).toBe(true);
    expect(received.roundOver).toBe(true);
    expect(received.matchOver).toBe(false);
    expect(received.nextRoundIn).toBe(5);
    expect(received.roundWinner).toBe("alpha");
    expect(received.matchWinner).toBe("");
    expect(received.standings).toEqual(sent.standings);
});

test("Respawn Deathmatch is a free-for-all round mode with a zone", () => {
    expect(getPrivateLobbyMiniGameDef("zone_deathmatch").singleTeam).toBe(true);
    expect(isFreeForAllMiniGame("zone_deathmatch")).toBe(true);
    expect(privateLobbyMiniGameUsesRounds("zone_deathmatch")).toBe(true);
    expect(privateLobbyMiniGameUsesZone("zone_deathmatch")).toBe(true);
});
