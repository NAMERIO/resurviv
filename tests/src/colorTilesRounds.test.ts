import { expect, test } from "vitest";
import { ColorTilesConfig, ColorTilesPhase } from "../../shared/deathmatch/colorTiles";
import { TeamMode } from "../../shared/gameConfig";
import { createGame } from "./gameTestHelpers";

test("color tiles still scores rounds, resets them and ends the match", async () => {
    const game = await createGame(TeamMode.Solo, "color_tiles", {
        arenaPrivate: true,
        miniGame: "color_tiles",
        deathmatchFirstTo: 3,
    });
    const players = [0, 1].map(() => game.playerBarn.addTestPlayer({}));
    game.started = true;
    const manager = game.colorTilesManager;
    for (let round = 1; round <= 3; round++) {
        expect(manager.roundNumber).toBe(round);
        expect(manager.phase).toBe(ColorTilesPhase.Ready);
        expect(players.every((player) => !player.dead)).toBe(true);
        manager.update(0.02);
        manager["eliminate"](players[1]);
        manager.update(0.02);
        expect(manager.getPoints(players[0])).toBe(round);
        if (round < 3) manager.update(ColorTilesConfig.roundEndDelay);
    }
    expect(manager.isMatchWinner(players[0])).toBe(true);
    expect(game.over).toBe(true);
});
