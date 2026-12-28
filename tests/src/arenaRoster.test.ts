import { describe, expect, test } from "vitest";
import {
    applyArenaMmrShuffle,
    applyArenaRosterAction,
} from "../../server/src/utils/arenaRoster";
import type { ArenaTeam, PrivateLobbyMiniGame } from "../../shared/defs/miniGame";
import { zTeamClientMsg } from "../../shared/types/team";

function lobby(count = 7, battleRoyale = false) {
    const players = Array.from({ length: count }, (_, id) => ({
        id,
        userId: String(id) as string | null,
        connected: true,
        isLeader: id === 0,
        inGame: false,
    }));
    type Player = (typeof players)[number];
    let code = 0;
    return {
        players,
        data: {
            arena: true,
            findingGame: false,
            maxPlayers: 80,
            miniGame: "pvp" as PrivateLobbyMiniGame,
        },
        arenaTeams: new Map<Player, ArenaTeam>(
            players.slice(0, 2).map((player) => [player, "A"]),
        ),
        arenaSpectators: new Set(players.slice(2)),
        battleRoyaleTeams: new Map<Player, string>([[players[0], "OLD1"]]),
        isBattleRoyaleArena: () => battleRoyale,
        getActiveArenaTeams: (): ArenaTeam[] => ["A", "B", "C"],
        getArenaTeamCapacity: () => 2,
        getBattleRoyaleTeamCapacity: () => 3,
        generateBattleRoyaleTeamCode: () => `NEW${++code}`,
    };
}

describe("private lobby roster controls", () => {
    test.each([
        "spectateAll",
        "shuffleTeams",
    ] as const)("%s rejects nonowners, outsiders, public rooms and active matches", (action) => {
        for (const condition of [
            "nonowner",
            "outsider",
            "public",
            "starting",
            "playing",
        ]) {
            const room = lobby();
            let actor = room.players[0];
            if (condition === "nonowner") actor = room.players[1];
            if (condition === "outsider")
                actor = {
                    id: 99,
                    userId: "99",
                    connected: true,
                    isLeader: true,
                    inGame: false,
                };
            if (condition === "public") room.data.arena = false;
            if (condition === "starting") room.data.findingGame = true;
            if (condition === "playing") room.players[3].inGame = true;
            const before = {
                teams: [...room.arenaTeams],
                spectators: [...room.arenaSpectators],
                br: [...room.battleRoyaleTeams],
            };
            expect(applyArenaRosterAction(room, actor, action)).toBe(false);
            expect({
                teams: [...room.arenaTeams],
                spectators: [...room.arenaSpectators],
                br: [...room.battleRoyaleTeams],
            }).toEqual(before);
        }
    });
    test.each([
        false,
        true,
    ])("Spectate All clears team assignments and includes the owner (BR=%s)", (br) => {
        const room = lobby(7, br);
        expect(applyArenaRosterAction(room, room.players[0], "spectateAll")).toBe(true);
        expect(room.arenaSpectators).toEqual(new Set(room.players));
        expect(room.arenaTeams.size).toBe(0);
        expect(room.battleRoyaleTeams.size).toBe(0);
    });
    test.each([
        2, 5, 6, 9,
    ])("shuffle balances teams, respects capacity and leaves overflow spectating (%s players)", (count) => {
        const room = lobby(count);
        const originalOrder = [...room.players];
        applyArenaRosterAction(room, room.players[0], "spectateAll");
        expect(applyArenaRosterAction(room, room.players[0], "shuffleTeams")).toBe(true);
        const sizes = room
            .getActiveArenaTeams()
            .map(
                (team) =>
                    [...room.arenaTeams.values()].filter((value) => value === team)
                        .length,
            );
        expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
        expect(Math.max(...sizes)).toBeLessThanOrEqual(2);
        expect(room.arenaTeams.size).toBe(Math.min(count, 6));
        expect(room.arenaSpectators.size).toBe(Math.max(0, count - 6));
        expect(
            [...room.arenaTeams.keys()].every((p) => !room.arenaSpectators.has(p)),
        ).toBe(true);
        expect(new Set([...room.arenaTeams.keys(), ...room.arenaSpectators])).toEqual(
            new Set(room.players),
        );
        expect(room.players).toEqual(originalOrder);
        expect(room.battleRoyaleTeams.size).toBe(0);
    });
    test("single-team minigames only fill their available team", () => {
        const room = lobby();
        room.getActiveArenaTeams = () => ["A"];
        applyArenaRosterAction(room, room.players[0], "shuffleTeams");
        expect([...room.arenaTeams.values()]).toEqual(["A", "A"]);
        expect(room.arenaSpectators.size).toBe(5);
    });
    test("Battle Royale shuffle creates balanced new party codes within the player and team limits", () => {
        const room = lobby(9, true);
        room.data.maxPlayers = 8;
        applyArenaRosterAction(room, room.players[0], "shuffleTeams");
        const codes = [...room.battleRoyaleTeams.values()];
        expect(codes).not.toContain("OLD1");
        const counts = [...new Set(codes)]
            .map((code) => codes.filter((v) => v === code).length)
            .sort();
        expect(counts).toEqual([2, 3, 3]);
        expect(room.arenaTeams.size).toBe(0);
        expect(room.arenaSpectators.size).toBe(1);
        expect(
            new Set([...room.battleRoyaleTeams.keys(), ...room.arenaSpectators]),
        ).toEqual(new Set(room.players));
    });
    test("the websocket schema accepts only supported roster actions", () => {
        expect(
            zTeamClientMsg.safeParse({
                type: "rosterAction",
                data: { action: "shuffleTeams" },
            }).success,
        ).toBe(true);
        expect(
            zTeamClientMsg.safeParse({
                type: "rosterAction",
                data: { action: "spectateAll" },
            }).success,
        ).toBe(true);
        expect(
            zTeamClientMsg.safeParse({
                type: "rosterAction",
                data: { action: "kickAll" },
            }).success,
        ).toBe(false);
    });
});

function ratedLobby(count: number, capacity: number) {
    const room = lobby(count);
    room.getActiveArenaTeams = () => ["A", "B"];
    room.getArenaTeamCapacity = () => capacity;
    return room;
}
function snapshot(room: ReturnType<typeof ratedLobby>) {
    return {
        teams: [...room.arenaTeams],
        spectators: [...room.arenaSpectators],
        br: [...room.battleRoyaleTeams],
    };
}

describe("Ranked season MMR Shuffle", () => {
    test("WebSocket recognizes MMR Shuffle as a separate action", () => {
        expect(
            zTeamClientMsg.safeParse({
                type: "rosterAction",
                data: { action: "mmrShuffle" },
            }).success,
        ).toBe(true);
    });
    test.each([
        { size: 2, ratings: [1200, 1000, 600, 400], expected: 1600 },
        { size: 4, ratings: [1500, 1300, 1100, 900, 700, 500, 300, 100], expected: 3200 },
    ])("minimizes rating difference in $size-player teams", async ({
        size,
        ratings,
        expected,
    }) => {
        const room = ratedLobby(ratings.length, size);
        const original = [...room.players];
        const values = new Map(ratings.map((r, i) => [String(i), r]));
        const read = (ids: readonly string[]) => {
            expect(new Set(ids)).toEqual(new Set(values.keys()));
            return Promise.resolve(values);
        };
        expect(await applyArenaMmrShuffle(room, room.players[0], read, () => 0)).toBe(
            true,
        );
        for (const side of ["A", "B"]) {
            const members = [...room.arenaTeams].filter(([, team]) => team === side);
            expect(members).toHaveLength(size);
            expect(
                members.reduce((sum, [player]) => sum + values.get(player.userId!)!, 0),
            ).toBe(expected);
        }
        expect(room.arenaSpectators.size).toBe(0);
        expect(room.players).toEqual(original);
        expect(room.battleRoyaleTeams.size).toBe(0);
    });
    test("uses zero MMR, exact permanent ratings and fallback 750 for guests/new players", async () => {
        const room = ratedLobby(4, 2);
        room.players[3].userId = null;
        const values = new Map([
            ["0", 0],
            ["1", 1500.75],
            ["2", 750.75],
        ]);
        expect(
            await applyArenaMmrShuffle(
                room,
                room.players[0],
                (ids) => {
                    expect(ids).not.toContain(null);
                    return Promise.resolve(values);
                },
                () => 0,
            ),
        ).toBe(true);
        const totals = ["A", "B"].map((side) =>
            [...room.arenaTeams]
                .filter(([, team]) => team === side)
                .reduce((sum, [p]) => sum + (values.get(p.userId!) ?? 750), 0),
        );
        expect(totals).toEqual([1500.75, 1500.75]);
    });
    test.each([
        3, 7, 11,
    ])("includes spectators but leaves odd/overflow players and disconnected players out (%s)", async (count) => {
        const room = ratedLobby(count + 1, 4);
        const disconnected = room.players.at(-1)!;
        disconnected.connected = false;
        const before = [...room.players];
        expect(
            await applyArenaMmrShuffle(
                room,
                room.players[0],
                () => Promise.resolve(new Map()),
                () => 0,
            ),
        ).toBe(true);
        const entrants = Math.min(8, count - (count % 2));
        for (const side of ["A", "B"])
            expect([...room.arenaTeams.values()].filter((s) => s === side)).toHaveLength(
                entrants / 2,
            );
        expect(room.arenaSpectators.has(disconnected)).toBe(true);
        expect(room.arenaSpectators.size).toBe(count + 1 - entrants);
        expect(room.players).toEqual(before);
    });
    test("chooses randomly among equally balanced assignments and team sides", async () => {
        const left = ratedLobby(4, 2);
        const right = ratedLobby(4, 2);
        const ratings = () => Promise.resolve(new Map<string, number>());
        await applyArenaMmrShuffle(
            left,
            left.players[0],
            ratings,
            () => 0,
            () => 0,
        );
        await applyArenaMmrShuffle(
            right,
            right.players[0],
            ratings,
            () => 0,
            (n) => n - 1,
        );
        const teamA = (room: ReturnType<typeof ratedLobby>) =>
            [...room.arenaTeams]
                .filter(([, team]) => team === "A")
                .map(([p]) => p.id)
                .sort();
        expect(teamA(left)).not.toEqual(teamA(right));
    });
    test.each([
        "nonowner",
        "public",
        "prop",
        "1v1",
        "3team",
        "br",
        "starting",
        "playing",
        "disconnected",
        "one player",
    ])("rejects %s before reading any ratings", async (condition) => {
        const room = ratedLobby(4, 2);
        let actor = room.players[0];
        if (condition === "nonowner") actor = room.players[1];
        if (condition === "public") room.data.arena = false;
        if (condition === "prop") room.data.miniGame = "hide_and_seek";
        if (condition === "1v1") room.getArenaTeamCapacity = () => 1;
        if (condition === "3team") room.getActiveArenaTeams = () => ["A", "B", "C"];
        if (condition === "br") room.isBattleRoyaleArena = () => true;
        if (condition === "starting") room.data.findingGame = true;
        if (condition === "playing") room.players[3].inGame = true;
        if (condition === "disconnected") actor.connected = false;
        if (condition === "one player") room.players.splice(1);
        const before = snapshot(room);
        expect(
            await applyArenaMmrShuffle(
                room,
                actor,
                () => {
                    throw new Error("Must not read");
                },
                () => 0,
            ),
        ).toBe(false);
        expect(snapshot(room)).toEqual(before);
    });
    test("closed Ranked season, failed lookup and stale replies do not change the roster", async () => {
        const room = ratedLobby(4, 2);
        const before = snapshot(room);
        expect(
            await applyArenaMmrShuffle(
                room,
                room.players[0],
                () => Promise.resolve(null),
                () => 0,
            ),
        ).toBe(false);
        await expect(
            applyArenaMmrShuffle(
                room,
                room.players[0],
                () => Promise.reject(new Error("DB down")),
                () => 0,
            ),
        ).rejects.toThrow("DB down");
        let rev = 0;
        expect(
            await applyArenaMmrShuffle(
                room,
                room.players[0],
                () => {
                    ++rev; // a roster/mode/season update arrived while the DB was reading
                    return Promise.resolve(new Map());
                },
                () => rev,
            ),
        ).toBe(false);
        expect(
            await applyArenaMmrShuffle(
                room,
                room.players[0],
                () => {
                    room.data.findingGame = true;
                    return Promise.resolve(new Map());
                },
                () => rev,
            ),
        ).toBe(false);
        expect(snapshot(room)).toEqual(before);
    });
});
