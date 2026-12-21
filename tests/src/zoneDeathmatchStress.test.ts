import { expect, test, vi } from "vitest";
import type { Player } from "../../server/src/game/objects/player";
import {
    ArenaTeamIds,
    capArenaTeamSize,
    MaxArenaLobbyPlayers,
} from "../../shared/defs/miniGame";
import { GameConfig, TeamMode } from "../../shared/gameConfig";
import { v2 } from "../../shared/utils/v2";
import { createGame } from "./gameTestHelpers";

test("Respawn Deathmatch survives 15 full teams through kills, rounds and game over", async () => {
    const game = await createGame(TeamMode.Fifteen, "main", {
        arenaPrivate: true,
        miniGame: "zone_deathmatch",
    });
    const manager = game.zoneDeathmatchManager;
    expect(manager.teamPlay).toBe(true);

    const players: Player[] = [];
    for (const team of ArenaTeamIds) {
        const group = game.playerBarn.addGroup(false, `room-${team}`);
        for (let i = 0; i < 6; i++) {
            const player = game.playerBarn.addTestPlayer({
                group,
                name: `Team${team}Player${i}`.padEnd(16, "x"),
            });
            player.arenaTeam = team;
            players.push(player);
        }
    }
    expect(players).toHaveLength(90);
    for (const player of players) {
        vi.spyOn(player, "sendData").mockImplementation(() => {});
    }

    game.started = true;
    const tick = (count: number) => {
        for (let i = 0; i < count; i++) {
            game.update(0.1);
            game.netSync();
        }
    };
    tick(5);

    for (let round = 0; round < 3; round++) {
        for (let i = 0; i < players.length; i++) {
            const victim = players[i];
            if (victim.dead) continue;
            const killer = players[(i + 15) % players.length];
            victim.damage({
                amount: 999,
                damageType: GameConfig.DamageType.Player,
                source: killer,
                gameSourceType: "m9",
                dir: v2.randomUnit(),
            });
            victim.damage({
                amount: 999,
                damageType: GameConfig.DamageType.Player,
                source: killer,
                gameSourceType: "m9",
                dir: v2.randomUnit(),
            });
        }
        tick(10);
    }

    for (const player of players) {
        if (player.arenaTeam !== "A" && !player.dead) {
            player.damage({
                amount: 999,
                damageType: GameConfig.DamageType.Airdrop,
                dir: v2.randomUnit(),
            });
            player.damage({
                amount: 999,
                damageType: GameConfig.DamageType.Airdrop,
                dir: v2.randomUnit(),
            });
        }
    }
    manager.respawnsClosed = true;
    tick(5);
    manager.matchOver = true;
    expect(() => tick(5)).not.toThrow();
    expect(manager.handleGameEnd()).toBe(true);
    expect(() => game.netSync()).not.toThrow();
    expect(manager.getState().standings.length).toBeLessThanOrEqual(5);
}, 120000);

test("Arena team size is capped so lobbies never pass 80 players", () => {
    expect(capArenaTeamSize(15, 15)).toBe(5);
    expect(capArenaTeamSize(15, 10)).toBe(8);
    expect(capArenaTeamSize(15, 4)).toBe(15);
    expect(capArenaTeamSize(4, 15)).toBe(4);
    expect(capArenaTeamSize(15, 15) * 15).toBeLessThanOrEqual(MaxArenaLobbyPlayers);
});
