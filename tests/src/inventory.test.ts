import { expect, test } from "vitest";
import { GameConfig, TeamMode } from "../../shared/gameConfig";
import { v2 } from "../../shared/utils/v2";
import { createGame } from "./gameTestHelpers";

test("Battle royale switches to 1x when dropping equipped high scope", async () => {
    const game = await createGame(TeamMode.Solo, "br_main");
    const player = game.playerBarn.addTestPlayer({});

    expect(player.invManager.get("1xscope")).toBe(1);

    player.invManager.give("8xscope", 1);
    expect(player.scope).toBe("8xscope");

    player.dropInventoryItem("8xscope");

    expect(player.invManager.get("8xscope")).toBe(0);
    expect(player.scope).toBe("1xscope");
});

test("1x scope does not drop on death", async () => {
    const game = await createGame(TeamMode.Solo, "br_main");
    const player = game.playerBarn.addTestPlayer({});

    expect(player.invManager.get("1xscope")).toBe(1);

    player.kill({
        amount: 100,
        damageType: GameConfig.DamageType.Player,
        dir: v2.create(1, 0),
        source: player,
        gameSourceType: "m9",
    });

    expect(game.lootBarn.loots.some((loot) => loot.type === "1xscope")).toBe(false);
});

test("Picked up fist skins stay on the hands while holding a gun", async () => {
    const game = await createGame(TeamMode.Solo, "br_main");
    const player = game.playerBarn.addTestPlayer({});
    const { Melee, Primary } = GameConfig.WeaponSlot;
    player.loadout.melee = "bat_harley";
    player.meleeSkin = "bat_harley";

    player.weaponManager.setWeapon(Melee, "fist_gingerbread", 0);
    player.weaponManager.setWeapon(Primary, "mosin", 5);
    player.weaponManager.setCurWeapIndex(Primary);
    expect(player.activeWeapon).toBe("mosin");
    expect(player.meleeSkin).toBe("fist_gingerbread");

    player.weaponManager.setWeapon(Melee, "katana", 0);
    expect(player.meleeSkin).toBe("bat_harley");
});

test("An equipped fist skin stays on the hands after picking up a melee", async () => {
    const game = await createGame(TeamMode.Solo, "br_main");
    const player = game.playerBarn.addTestPlayer({});
    const { Melee } = GameConfig.WeaponSlot;
    player.loadout.melee = "fist_gingerbread";
    player.weaponManager.setWeapon(Melee, "fist_gingerbread", 0);

    player.weaponManager.setWeapon(Melee, "katana", 0);
    expect(player.meleeSkin).toBe("fist_gingerbread");
});
