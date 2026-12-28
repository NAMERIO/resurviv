import { expect, test, vi } from "vitest";
import { GameConfig, GasMode, TeamMode } from "../../shared/gameConfig";
import { JoinMsg } from "../../shared/net/net";
import { v2 } from "../../shared/utils/v2";
import { createGame } from "./gameTestHelpers";

async function setup(
    zoneMode: "classic" | "rapid" | "blitz" = "blitz",
    movingZone = false,
    disableGas = false,
) {
    const game = await createGame(TeamMode.Duo, "main", {
        arenaPrivate: true,
        miniGame: "hide_and_seek",
        zoneMode,
        movingZone,
    });
    const hiders = game.playerBarn.addGroup(false);
    const seekers = game.playerBarn.addGroup(false);
    const prop1 = game.playerBarn.addTestPlayer({ group: hiders });
    const prop2 = game.playerBarn.addTestPlayer({ group: hiders });
    const hunter = game.playerBarn.addTestPlayer({ group: seekers });
    prop1.arenaTeam = prop2.arenaTeam = "A";
    hunter.arenaTeam = "B";
    for (const p of [prop1, prop2, hunter]) p.setLoadout(new JoinMsg().loadout);
    game.started = true;
    game.startedTime = 60;
    if (disableGas) game.gas.disabled = true;
    game.gas.advanceGasStage();
    return { game, prop1, prop2, hunter, hiders, seekers };
}

const zoneCases = [
    ["classic", false, false],
    ["classic", true, false],
    ["rapid", false, false],
    ["rapid", true, false],
    ["blitz", false, false],
    ["blitz", true, false],
    ["classic", false, true],
] as const;

test.each(
    zoneCases,
)("Prop Hunt %s, moving-zone=%s, gas disabled=%s: roles and speed", async (zoneMode, movingZone, disableGas) => {
    const { game, prop1, prop2, hunter } = await setup(zoneMode, movingZone, disableGas);
    expect(prop1.weapons[GameConfig.WeaponSlot.Primary].type).toBe("prop_o_matic");
    expect(prop1.weapons[GameConfig.WeaponSlot.Secondary]).toMatchObject({
        type: "bugle",
        ammo: 1,
    });
    expect(prop1.hideAndSeekPropSwitchesLeft).toBe(20);
    expect(hunter.weapons[GameConfig.WeaponSlot.Primary].type).toBe("awc");
    // Compare the same loadouts in the real waiting and moving stages.
    const speed = (player: typeof prop1) =>
        player.getMoveSpeed(false, false, false, false);
    const initialMode = game.gas.mode;
    expect(initialMode).toBe(disableGas ? GasMode.Inactive : GasMode.Waiting);
    const stationaryHider = speed(prop1);
    const stationaryHunter = speed(hunter);
    prop1.applyHideAndSeekNearMiss();
    expect(speed(prop1)).toBeCloseTo(stationaryHider * 0.7);
    prop1.updateHideAndSeek(3);
    expect(speed(prop1)).toBeCloseTo(stationaryHider);

    if (!disableGas) {
        game.gas.update(game.gas.duration);
        expect(game.gas.mode).toBe(GasMode.Moving);
        expect(stationaryHider).toBeCloseTo(speed(prop1) * 0.8);
        expect(stationaryHunter).toBeCloseTo(speed(hunter) * 0.8);
    } else {
        // For a disabled zone even a stale "moving" state must not restore speed.
        game.gas.mode = GasMode.Moving;
        expect(speed(prop1)).toBeCloseTo(stationaryHider);
        expect(speed(hunter)).toBeCloseTo(stationaryHunter);
        game.gas.disabled = false;
        expect(stationaryHider).toBeCloseTo(speed(prop1) * 0.8);
        expect(stationaryHunter).toBeCloseTo(speed(hunter) * 0.8);
        game.gas.disabled = true;
        game.gas.mode = GasMode.Inactive;
    }
    // Late team assignment must also restore the role rules on update.
    prop2.arenaTeam = undefined;
    hunter.arenaTeam = undefined;
    prop2.boost = 100;
    prop2.invManager.set("bandage", 1);
    hunter.boost = 0;
    prop2.arenaTeam = "A";
    hunter.arenaTeam = "B";
    prop2.updateHideAndSeek(0);
    hunter.updateHideAndSeek(0);
    expect(prop2.boost).toBe(0);
    expect(prop2.invManager.get("bandage")).toBe(0);
    expect(hunter.boost).toBe(100);
    hunter.boost = 12;
    expect(hunter.boost).toBe(100);
    prop1.health = 40;
    prop1.health = 90;
    prop1.boost = 100;
    expect(prop1.health).toBe(40);
    expect(prop1.boost).toBe(0);
    expect(prop1.invManager.get("bandage")).toBe(0);
    expect(prop1.invManager.get("healthkit")).toBe(0);
    expect(prop1.invManager.get("soda")).toBe(0);
    expect(prop1.invManager.get("painkiller")).toBe(0);
    prop1.invManager.set("bandage", 1);
    expect(prop1.invManager.get("bandage")).toBe(0);
    expect(prop1.invManager.give("soda", 1)).toEqual({ added: 0, remaining: 1 });
    prop1.useHealingItem("bandage");
    expect(prop1.actionType).toBe(GameConfig.Action.None);
    hunter.playerStatusDirty = true;
    v2.set(hunter.pos, v2.create(123, 123));
    const statuses = prop1.getPlayerStatus();
    expect(statuses[game.playerBarn.players.indexOf(hunter)]).toMatchObject({
        hasData: true,
        visible: false,
        pos: { x: 0, y: 0 },
    });
    expect(statuses[game.playerBarn.players.indexOf(prop2)].visible).toBe(true);
    prop1.applyHideAndSeekNearMiss();
    expect(prop1.hideAndSeekNearMissTicker).toBe(3);
    prop1.updateHideAndSeek(1);
    prop1.applyHideAndSeekNearMiss();
    expect(prop1.hideAndSeekNearMissTicker).toBe(3);
    prop1.updateHideAndSeek(3);
    expect(prop1.hideAndSeekNearMissTicker).toBe(0);
});

test.each([
    "classic",
    "rapid",
    "blitz",
] as const)("Prop Hunt %s: voluntary Bugle reveals only the honker, recharges, and has no haste", async (zoneMode) => {
    const { game, prop1, prop2, hunter } = await setup(zoneMode);
    // No Inspiration perk is needed, even in a lobby with perks disabled.
    prop1.addPerk("inspiration");
    prop1.removePerk("inspiration");
    expect(prop1.hasPerk("inspiration")).toBe(false);
    prop1.addPerk("firepower");
    prop1.addPerk("trick_m9");
    game.disablePerks = true;
    prop1.addPerk("endless_ammo");
    const bugle = prop1.weapons[GameConfig.WeaponSlot.Secondary];
    expect(bugle.type).toBe("bugle");
    expect(bugle.ammo).toBe(1);
    const haste = [prop1, prop2, hunter].map((p) => p.hasteType);
    const switches = prop1.hideAndSeekPropSwitchesLeft;
    const pingsBefore = game.playerBarn.emotes.length;
    const fire = vi.spyOn(game.bulletBarn, "fireBullet");
    const pos = v2.copy(prop1.pos);
    prop1.weaponManager.setCurWeapIndex(
        GameConfig.WeaponSlot.Secondary,
        true,
        true,
        true,
    );
    prop1.weaponManager.fireWeapon(false);
    expect(game.playerBarn.emotes).toHaveLength(pingsBefore + 1);
    expect(game.playerBarn.emotes[pingsBefore]).toMatchObject({
        type: "ping_hide_and_seek_noise",
        isPing: true,
        playerId: prop1.__id,
        pos,
        targetArenaTeams: ["A", "B"],
    });
    expect(fire).toHaveBeenCalledTimes(1);
    expect(fire).toHaveBeenCalledWith(
        expect.objectContaining({
            bulletType: "bullet_invis",
            gameSourceType: "bugle",
            damageMult: 0,
        }),
    );
    expect([prop1, prop2, hunter].map((p) => p.hasteType)).toEqual(haste);
    expect(prop1.hideAndSeekPropSwitchesLeft).toBe(switches);
    expect(bugle.ammo).toBe(0);
    expect(prop1.bugleTickerActive).toBe(true);
    prop1.weaponManager.tryReload();
    prop1.weaponManager.reload(GameConfig.WeaponSlot.Secondary, true);
    expect(prop1.actionType).toBe(GameConfig.Action.None);
    prop1.updateBugle(7);
    expect(bugle.ammo).toBe(0);
    prop1.weaponManager.fireWeapon(false);
    expect(game.playerBarn.emotes).toHaveLength(pingsBefore + 1);
    prop1.updateBugle(1);
    expect(bugle.ammo).toBe(1);
    expect(prop1.bugleTickerActive).toBe(false);
    const newPos = v2.create(123, 123);
    v2.set(prop1.pos, newPos);
    prop1.weaponManager.fireWeapon(false);
    expect(game.playerBarn.emotes).toHaveLength(pingsBefore + 2);
    expect(game.playerBarn.emotes[pingsBefore].pos).toEqual(pos);
    expect(game.playerBarn.emotes[pingsBefore + 1].pos).toEqual(newPos);
    expect(bugle.ammo).toBe(0);
    fire.mockRestore();
});

test("eliminated hider changes sides and respawns once; final-minute death stays dead", async () => {
    const { game, prop1, prop2, hunter, hiders, seekers } = await setup();
    prop1.weaponManager.setCurWeapIndex(
        GameConfig.WeaponSlot.Secondary,
        true,
        true,
        true,
    );
    prop1.weaponManager.fireWeapon(false);
    expect(prop1.bugleTickerActive).toBe(true);
    game.modeManager.handlePlayerDeath(prop1, {
        amount: 100,
        damageType: GameConfig.DamageType.Player,
        source: hunter,
        dir: v2.create(1, 0),
    });
    expect(prop1.dead).toBe(true);
    expect(prop1.arenaTeam).toBe("B");
    expect(prop1.captureTheFlagRespawnTicker).toBe(3);
    expect(hiders.players).not.toContain(prop1);
    expect(seekers.players).toContain(prop1);
    expect(game.over).toBe(false);
    prop1.update(3.1);
    expect(prop1.dead).toBe(false);
    expect(prop1.health).toBe(100);
    expect(prop1.boost).toBe(100);
    expect(prop1.weapons[GameConfig.WeaponSlot.Primary].type).toBe("awc");
    expect(prop1.weapons[GameConfig.WeaponSlot.Secondary].type).not.toBe("bugle");
    expect(prop1.bugleTickerActive).toBe(false);
    expect(game.playerBarn.livingPlayers.filter((p) => p === prop1)).toHaveLength(1);
    expect(prop1.captureTheFlagRespawnTicker).toBe(0);
    expect(prop1.getPlayerStatus()[game.playerBarn.players.indexOf(prop2)].visible).toBe(
        false,
    );

    game.gas.update(45);
    game.gas.update(35);
    expect(game.gas.getTimeUntilFinalClose()).toBe(60);
    game.modeManager.handlePlayerDeath(prop2, {
        amount: 100,
        damageType: GameConfig.DamageType.Player,
        source: hunter,
        dir: v2.create(1, 0),
    });
    expect(prop2.dead).toBe(true);
    expect(prop2.arenaTeam).toBe("A");
    expect(prop2.captureTheFlagRespawnTicker).toBe(0);
    expect(game.over).toBe(true);
    expect(game.hideAndSeekWinningTeam).toBe("B");
});
