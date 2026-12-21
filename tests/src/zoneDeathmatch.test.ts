import { expect, test } from "vitest";
import {
    getArenaTeamCountOptions,
    getPrivateLobbyMiniGameDef,
    isFreeForAllArena,
    isFreeForAllMiniGame,
    normalizeArenaTeamCount,
    privateLobbyMiniGameUsesRounds,
    privateLobbyMiniGameUsesZone,
    privateLobbyUsesTeamCount,
} from "../../shared/defs/miniGame";
import { TeamMode } from "../../shared/gameConfig";
import * as net from "../../shared/net/net";
import { createGame } from "./gameTestHelpers";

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

test("Respawn Deathmatch teams option turns off free-for-all", () => {
    expect(isFreeForAllArena("zone_deathmatch", false)).toBe(true);
    expect(isFreeForAllArena("zone_deathmatch", true)).toBe(false);
    expect(isFreeForAllArena("gun_game", true)).toBe(true);
    expect(privateLobbyUsesTeamCount("zone_deathmatch", true)).toBe(true);
    expect(privateLobbyUsesTeamCount("zone_deathmatch", false)).toBe(false);
    expect(privateLobbyUsesTeamCount("pvp", false)).toBe(true);
});

async function setupZoneGame(teamMode: TeamMode) {
    const game = await createGame(teamMode, "main", {
        arenaPrivate: true,
        miniGame: "zone_deathmatch",
    });
    game.started = true;
    return game;
}

test("Respawn Deathmatch teams combine points per team", async () => {
    const game = await setupZoneGame(TeamMode.Duo);
    const manager = game.zoneDeathmatchManager;
    expect(manager.enabled).toBe(true);
    expect(manager.teamPlay).toBe(true);

    const groupA = game.playerBarn.addGroup(false);
    const groupB = game.playerBarn.addGroup(false);
    const a1 = game.playerBarn.addTestPlayer({ group: groupA });
    const a2 = game.playerBarn.addTestPlayer({ group: groupA });
    const b1 = game.playerBarn.addTestPlayer({ group: groupB });
    a1.arenaTeam = "A";
    a2.arenaTeam = "A";
    b1.arenaTeam = "B";

    manager.onKill(a1);
    manager.onKill(a2);
    manager.onKill(b1);

    expect(manager.getHalfPoints(a1)).toBe(2);
    expect(manager.getHalfPoints(a2)).toBe(2);
    expect(manager.getHalfPoints(b1)).toBe(1);
    expect(manager.getState().standings.slice(0, 2)).toEqual([
        { name: "Team A", halfPoints: 2 },
        { name: "Team B", halfPoints: 1 },
    ]);

    b1.dead = true;
    manager.respawnsClosed = true;
    manager.update(0.1);
    expect(manager.roundOver).toBe(true);
    expect(manager.getState().roundWinner).toBe("Team A");
    expect(manager.getHalfPoints(a1)).toBe(4);
    expect(manager.isMatchWinner(a1)).toBe(true);
    expect(manager.isMatchWinner(a2)).toBe(true);
    expect(manager.isMatchWinner(b1)).toBe(false);
    expect(manager.getStandingRank(a2)).toBe(1);
    expect(manager.getStandingRank(b1)).toBe(2);
});

test("Respawn Deathmatch without teams keeps points per player", async () => {
    const game = await setupZoneGame(TeamMode.Solo);
    const manager = game.zoneDeathmatchManager;
    expect(manager.teamPlay).toBe(false);

    const p1 = game.playerBarn.addTestPlayer({ name: "alpha" });
    const p2 = game.playerBarn.addTestPlayer({ name: "bravo" });
    p1.userId = "alpha-user";
    p2.userId = "bravo-user";
    manager.onKill(p1);

    expect(manager.getHalfPoints(p1)).toBe(1);
    expect(manager.getHalfPoints(p2)).toBe(0);
    expect(manager.getState().standings[0]).toEqual({ name: "alpha", halfPoints: 1 });
});

test("Respawn Deathmatch teams allow up to 15 teams, Deathmatch stays at 4", () => {
    expect(getArenaTeamCountOptions("zone_deathmatch", true).at(-1)).toBe(15);
    expect(getArenaTeamCountOptions("pvp", false).at(-1)).toBe(4);
    expect(normalizeArenaTeamCount(15, 15)).toBe(15);
    expect(normalizeArenaTeamCount(15)).toBe(2);
    expect(normalizeArenaTeamCount(16, 15)).toBe(2);
});
