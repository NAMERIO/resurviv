import { describe, expect, test, vi } from "vitest";
import type { Game } from "../../server/src/game/game";
import { InventoryManager } from "../../server/src/game/inventoryManager";
import { Gas } from "../../server/src/game/objects/gas";
import type { Player } from "../../server/src/game/objects/player";
import { getPrivateLobbyMiniGameWeaponOverride } from "../../server/src/game/privateLobbyMiniGames";
import { choosePrivateZoneCenter } from "../../server/src/game/privateLobbyZone";
import {
    canConvertHider,
    isPropHuntNearMiss,
    propHuntSpeedMultiplier,
} from "../../server/src/game/propHuntRules";
import { WeaponManager } from "../../server/src/game/weaponManager";
import { GameObjectDefs } from "../../shared/defs/gameObjectDefs";
import type { GunDef } from "../../shared/defs/gameObjects/gunDefs";
import { GameConfig, GasMode } from "../../shared/gameConfig";
import { v2 } from "../../shared/utils/v2";

function makeGas(
    arenaPrivate: boolean,
    zoneMode: "classic" | "rapid" | "blitz",
    movingZone = false,
    miniGame = "pvp",
    mapName = "main",
    disabled = false,
) {
    const game = {
        arenaPrivate,
        zoneMode,
        movingZone,
        miniGame,
        mapName,
        map: {
            width: 400,
            height: 360,
            mapDef: {
                gameMode: { disableGas: disabled },
                gameConfig: { planes: { timings: [] } },
            },
        },
        playerBarn: { players: [] },
        updateData() {},
        checkGameOver() {},
    } as unknown as Game;
    return new Gas(game);
}

describe("private lobby moving zones", () => {
    for (const zoneMode of ["classic", "rapid", "blitz"] as const) {
        for (const miniGame of [
            "pvp",
            "hide_and_seek",
            "zone_deathmatch",
            "battle_royale",
        ]) {
            test(`${miniGame} ${zoneMode}: new centers and continuous final closure`, () => {
                const gas = makeGas(
                    true,
                    zoneMode,
                    false,
                    miniGame,
                    miniGame === "battle_royale" ? "br_main" : "main",
                );
                gas.advanceGasStage();
                let moving = 0;
                let waitedAt: ReturnType<typeof v2.create> | undefined;
                let announced: ReturnType<typeof v2.create> | undefined;
                for (let i = 0; i < 30; i++) {
                    const old = v2.copy(gas.currentPos);
                    const oldRad = gas.currentRad;
                    const target = v2.copy(gas.posNew);
                    const targetRad = gas.radNew;
                    const duration = gas.duration;
                    if (gas.mode === GasMode.Waiting) {
                        waitedAt = old;
                        announced = target;
                        gas.update(duration / 2);
                        expect(gas.currentPos).toEqual(old);
                        expect(gas.currentRad).toBe(oldRad);
                        gas.update(duration / 2);
                        continue;
                    }
                    expect(gas.mode).toBe(GasMode.Moving);
                    moving++;
                    if (waitedAt) {
                        expect(old).toEqual(waitedAt);
                        expect(target).toEqual(announced);
                    }
                    waitedAt = announced = undefined;
                    expect(v2.distance(old, target)).toBeGreaterThan(0);
                    expect(v2.distance(old, target) + targetRad).toBeLessThanOrEqual(
                        oldRad + 1e-6,
                    );
                    gas.update(duration / 2);
                    expect(gas.currentPos.x).toBeCloseTo((old.x + target.x) / 2);
                    expect(gas.currentPos.y).toBeCloseTo((old.y + target.y) / 2);
                    expect(gas.currentRad).toBeCloseTo((oldRad + targetRad) / 2);
                    gas.update(duration / 2);
                    expect(gas.currentPos.x).toBeCloseTo(target.x);
                    expect(gas.currentPos.y).toBeCloseTo(target.y);
                    if (!targetRad) {
                        expect(gas.currentRad).toBe(0);
                        break;
                    }
                }
                expect(gas.currentRad).toBe(0);
                expect(moving).toBeGreaterThanOrEqual(2);
            });
        }
    }
    test.each([
        "pvp",
        "hide_and_seek",
    ])("explicit moving-zone profile (%s) displaces every shrink", (miniGame) => {
        const gas = makeGas(true, "classic", true, miniGame);
        gas.advanceGasStage();
        let moves = 0;
        while (gas.currentRad > 0) {
            if (gas.mode === GasMode.Moving) {
                expect(v2.distance(gas.posOld, gas.posNew)).toBeGreaterThan(0);
                moves++;
            }
            gas.update(gas.duration);
        }
        expect(moves).toBe(4);
    });
    test("Classic Prop Hunt without moving-zone profile keeps regular timings", () => {
        const gas = makeGas(true, "classic", false, "hide_and_seek");
        gas.advanceGasStage();
        expect(gas.duration).toBe(360);
        gas.update(gas.duration);
        expect(gas.mode).toBe(GasMode.Moving);
        expect(v2.distance(gas.posOld, gas.posNew)).toBeGreaterThan(0);
    });
    test("public classic preserves its existing stationary centers", () => {
        const gas = makeGas(false, "classic");
        const center = v2.copy(gas.currentPos);
        gas.advanceGasStage();
        gas.update(gas.duration);
        expect(gas.posNew).toEqual(center);
        gas.update(gas.duration);
        expect(gas.currentPos).toEqual(center);
    });
    test("disabled zones remain inactive", () => {
        const gas = makeGas(true, "blitz", false, "pvp", "main", true);
        gas.advanceGasStage();
        gas.update(1000);
        expect(gas.mode).toBe(GasMode.Inactive);
        expect(gas.isInGas(v2.create(0, 0))).toBe(false);
    });
    test("chooses inward movement at map edges, including final collapse", () => {
        const current = v2.create(30, 30);
        const next = choosePrivateZoneCenter(current, 30, 0, 200, 100, () => 0.625);
        expect(v2.distance(current, next)).toBeGreaterThan(0);
        expect(v2.distance(current, next)).toBeLessThanOrEqual(30);
        expect(next.x).toBeGreaterThanOrEqual(0);
        expect(next.y).toBeGreaterThanOrEqual(0);
    });
    test("Prop Hunt cutoff tracks the actual survival deadline, not next stage", () => {
        const gas = makeGas(true, "blitz", false, "hide_and_seek");
        gas.advanceGasStage();
        expect(gas.getTimeUntilFinalClose()).toBe(140);
        gas.update(45);
        gas.update(35);
        expect(gas.getTimeUntilFinalClose()).toBe(60);
        expect(canConvertHider(gas.getTimeUntilFinalClose())).toBe(false);
        gas.update(10);
        gas.update(50);
        expect(gas.getTimeUntilFinalClose()).toBe(0);
        expect(gas.game.hideAndSeekHidersWon).toBe(true);
    });
});

describe("Prop Hunt rules", () => {
    test("fast projectiles trigger a near miss along their actual travel segment", () => {
        expect(
            isPropHuntNearMiss(v2.create(12, 4), v2.create(0, 0), v2.create(30, 0)),
        ).toBe(true);
        expect(
            isPropHuntNearMiss(v2.create(12, 6), v2.create(0, 0), v2.create(30, 0)),
        ).toBe(false);
        // Segment clipped by a wall, well before the hider.
        expect(
            isPropHuntNearMiss(v2.create(12, 0), v2.create(0, 0), v2.create(5, 0)),
        ).toBe(false);
        expect(
            isPropHuntNearMiss(v2.create(3, 0), v2.create(0, 0), v2.create(0, 0)),
        ).toBe(true);
    });
    test("stationary slowdown and near misses multiply once and recover", () => {
        expect(propHuntSpeedMultiplier(false, GasMode.Inactive, false)).toBeCloseTo(0.8);
        expect(propHuntSpeedMultiplier(false, GasMode.Inactive, true)).toBeCloseTo(0.56);
        expect(propHuntSpeedMultiplier(true, GasMode.Inactive, false)).toBeCloseTo(0.96);
        expect(propHuntSpeedMultiplier(false, GasMode.Waiting, false)).toBeCloseTo(0.8);
        expect(propHuntSpeedMultiplier(false, GasMode.Moving, false)).toBe(1);
        expect(propHuntSpeedMultiplier(false, GasMode.Moving, true)).toBeCloseTo(0.7);
        expect(propHuntSpeedMultiplier(false, GasMode.Waiting, true)).toBeCloseTo(0.56);
        expect(propHuntSpeedMultiplier(true, GasMode.Waiting, true)).toBeCloseTo(0.96);
        expect(propHuntSpeedMultiplier(true, GasMode.Moving, false)).toBeCloseTo(1.2);
    });
    test("exactly 60 seconds remaining is spectate-only", () => {
        expect(canConvertHider(60.001)).toBe(true);
        expect(canConvertHider(60)).toBe(false);
        expect(canConvertHider(59)).toBe(false);
        expect(canConvertHider(0)).toBe(false);
    });
});

describe("Prop Hunt item restrictions", () => {
    test.each([
        "classic",
        "rapid",
        "blitz",
    ] as const)("%s hiders cannot retain, receive or carry heals/boosts", (zoneMode) => {
        const player = {
            game: {
                miniGame: "hide_and_seek",
                zoneMode,
                movingZone: false,
                playerBarn: { bagSizes: GameConfig.bagSizes },
            },
            arenaTeam: "B",
            backpack: "backpack03",
            getGearLevel: () => 3,
            inventoryDirty: false,
        } as unknown as Player;
        const inventory = new InventoryManager(player);

        // A role change can happen after initial spawn items were granted.
        inventory.set("bandage", 3);
        inventory.set("soda", 2);
        player.arenaTeam = "A";
        inventory.clearHealingItems();
        for (const item of [
            "bandage",
            "healthkit",
            "soda",
            "painkiller",
            "nitroLace",
        ] as const) {
            expect(inventory.get(item)).toBe(0);
            expect(inventory.getMaxCapacity(item)).toBe(0);
            inventory.set(item, 1);
            expect(inventory.get(item)).toBe(0);
            expect(inventory.give(item, 1)).toEqual({ added: 0, remaining: 1 });
        }

        // Seekers and unrelated modes keep their normal inventory capacity.
        player.arenaTeam = "B";
        expect(inventory.give("bandage", 1)).toEqual({ added: 1, remaining: 0 });
        player.arenaTeam = "A";
        player.game.miniGame = "pvp";
        expect(inventory.give("soda", 1)).toEqual({ added: 1, remaining: 0 });
    });
});

test("Prop Hunt hiders spawn with their disguise tool and a Bugle; seekers retain their weapon", () => {
    expect(getPrivateLobbyMiniGameWeaponOverride("hide_and_seek", "A")).toEqual({
        primary: "prop_o_matic",
        secondary: "bugle",
    });
    expect(getPrivateLobbyMiniGameWeaponOverride("hide_and_seek", "B")).toEqual({
        primary: "awc",
        secondary: undefined,
    });
    expect(getPrivateLobbyMiniGameWeaponOverride("pvp", "A")).toBeUndefined();
});

test("hider Bugle fire bypasses the normal gun and perk paths, with no manual reload", () => {
    const player = {
        game: { miniGame: "hide_and_seek" },
        arenaTeam: "A",
        debug: { shootFast: true },
        dead: false,
        bugleTickerActive: false,
        hasPerk: (type: string) => ["firepower", "endless_ammo"].includes(type),
        cancelAction: vi.fn(),
        cancelAnim: vi.fn(),
        setDirty: vi.fn(),
        playBugle: vi.fn(),
        weapsDirty: false,
    };
    player.playBugle.mockImplementation(() => {
        player.bugleTickerActive = true;
    });
    const manager = new WeaponManager(player as unknown as Player);
    const slot = GameConfig.WeaponSlot.Secondary;
    const bugle = manager.weapons[slot];
    bugle.type = "bugle";
    bugle.ammo = 1;
    manager.setCurWeapIndex(slot, true, true, true, false);
    expect(manager.getAmmoStats(GameObjectDefs.bugle as GunDef).maxClip).toBe(1);
    manager.fireWeapon(false);
    expect(player.playBugle).toHaveBeenCalledTimes(1);
    expect(bugle.ammo).toBe(0);
    manager.tryReload();
    manager.reload(slot, true);
    manager.fireWeapon(false);
    expect(bugle.ammo).toBe(0);
    expect(player.playBugle).toHaveBeenCalledTimes(1);
    expect(player.weapsDirty).toBe(true);

    player.dead = true;
    player.bugleTickerActive = false;
    bugle.ammo = 1;
    manager.fireWeapon(false);
    expect(bugle.ammo).toBe(1);
    expect(player.playBugle).toHaveBeenCalledTimes(1);
    player.dead = false;
    manager.fireWeapon(false);
    expect(player.playBugle).toHaveBeenCalledTimes(2);
    expect(bugle.ammo).toBe(0);
    player.arenaTeam = "B";
    expect(manager.getAmmoStats(GameObjectDefs.bugle as GunDef).maxClip).toBe(4);
});
