import { expect, test } from "vitest";
import type { Player } from "../../server/src/game/objects/player";
import type { PrivateLobbyMiniGame } from "../../shared/defs/miniGame";
import { GameConfig, TeamMode } from "../../shared/gameConfig";
import { InputMsg } from "../../shared/net/inputMsg";
import { v2 } from "../../shared/utils/v2";
import { createGame } from "./gameTestHelpers";

async function setup(
    knockdowns: boolean,
    miniGame: PrivateLobbyMiniGame = "pvp",
    teamMode = TeamMode.Duo,
    arenaPrivate = true,
) {
    const game = await createGame(teamMode, "main", {
        arenaPrivate,
        miniGame,
        knockdowns,
    });
    game.started = true;
    const addPlayer = (arenaTeam: "A" | "B", group?: Player["group"]) => {
        const player = game.playerBarn.addTestPlayer({ group });
        player.arenaTeam = arenaTeam;
        return player;
    };
    const solo = teamMode === TeamMode.Solo;
    const groupA = solo ? undefined : game.playerBarn.addGroup(false);
    const groupB = solo ? undefined : game.playerBarn.addGroup(false);
    const a1 = addPlayer("A", groupA);
    const a2 = addPlayer("A", groupA);
    const b1 = addPlayer("B", groupB);
    v2.set(a2.pos, a1.pos);
    return { game, a1, a2, b1 };
}

function lethalHit(target: Player, source: Player) {
    target.damage({
        amount: 9999,
        damageType: GameConfig.DamageType.Player,
        dir: v2.create(1, 0),
        source,
    });
}

test("knocked option downs a teammate who can be revived", async () => {
    const { game, a1, a2, b1 } = await setup(true);
    lethalHit(a2, b1);
    expect(a2.downed).toBe(true);
    expect(a2.dead).toBe(false);
    expect(b1.kills).toBe(0);

    const msg = new InputMsg();
    msg.addInput(GameConfig.Input.Revive);
    a1.handleInput(msg);
    expect(a1.playerBeingRevived).toBe(a2);
    game.step(GameConfig.player.reviveDuration + 0.1);
    expect(a2.downed).toBe(false);
    expect(a2.dead).toBe(false);
});

test("downing the last standing teammate ends the round and resets everyone", async () => {
    const { game, a1, a2, b1 } = await setup(true);
    game.deathmatchRoundManager.update(0);
    lethalHit(a2, b1);
    lethalHit(a1, b1);
    expect(a1.dead).toBe(true);
    expect(a2.dead).toBe(true);
    expect(b1.kills).toBe(2);

    game.deathmatchRoundManager.update(0);
    expect(game.deathmatchRoundManager.roundOver).toBe(true);
    expect(game.deathmatchRoundManager.winner).toBe("B");
});

test("a round reset stands downed players back up", async () => {
    const { a2, b1 } = await setup(true);
    lethalHit(a2, b1);
    a2.resetEliminationRound();
    expect(a2.downed).toBe(false);
    expect(a2.dead).toBe(false);
    expect(a2.health).toBe(100);
    expect(a2.downedCount).toBe(0);
});

test("downed players are eliminated when their last teammate leaves", async () => {
    const { game, a1, a2, b1 } = await setup(true);
    lethalHit(a2, b1);
    a1.disconnected = true;
    game.deathmatchRoundManager.update(0);
    expect(a2.dead).toBe(true);
    expect(game.deathmatchRoundManager.winner).toBe("B");
});

test("self revive holders are knocked instead of killed", async () => {
    const { a2, b1 } = await setup(true);
    a2.addPerk("self_revive");
    lethalHit(a2, b1);
    expect(a2.downed).toBe(true);
    expect(a2.dead).toBe(false);
});

test.each([
    ["option off", false, "pvp", TeamMode.Duo, true],
    ["respawn deathmatch", true, "zone_deathmatch", TeamMode.Duo, true],
    ["solo deathmatch", true, "pvp", TeamMode.Solo, true],
    ["public deathmatch", true, "pvp", TeamMode.Duo, false],
] as const)("%s still kills outright", async (_, knockdowns, miniGame, mode, priv) => {
    const { a2, b1 } = await setup(knockdowns, miniGame, mode, priv);
    lethalHit(a2, b1);
    expect(a2.downed).toBe(false);
    expect(a2.dead).toBe(true);
});
