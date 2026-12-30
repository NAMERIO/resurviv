import { expect, test } from "vitest";
import { getVehicleGear, VehicleDefs } from "../../shared/defs/vehicleDefs";
import { TeamMode } from "../../shared/gameConfig";
import { v2 } from "../../shared/utils/v2";
import { createGame } from "./gameTestHelpers";

async function setup() {
    const game = await createGame(TeamMode.Solo, "test_normal");
    const player = game.playerBarn.addTestPlayer({});
    game.npcBarn.addNpc("motorcycle01", v2.copy(player.pos), player.layer);
    const bike = game.npcBarn.npcs.find((npc) => npc.type === "motorcycle01")!;
    return { game, player, bike };
}

test("a player can mount and dismount a motorcycle", async () => {
    const { player, bike } = await setup();
    expect(player.getInteractableVehicle()).toBe(bike);
    player.interactWith(bike);
    expect(player.vehicle).toBe(bike);
    expect(bike.state).toBe("drive");
    player.interactWith(bike);
    expect(player.vehicle).toBeUndefined();
    expect(bike.state).toBe("idle");
});

test("a motorcycle accelerates up to its top speed and shifts through every gear", async () => {
    const { player, bike } = await setup();
    const def = VehicleDefs.motorcycle01;
    player.interactWith(bike);
    const gears = new Set<number>();
    for (let i = 0; i < 1500; i++) {
        bike.drive(0.02, {
            accelerate: true,
            brake: false,
            steerLeft: false,
            steerRight: false,
            handbrake: false,
        });
        gears.add(getVehicleGear(def, bike.speed));
    }
    expect(bike.speed).toBeCloseTo(def.maxForwardSpeed, 0);
    for (let gear = 1; gear <= def.transmission.gearSpeeds.length; gear++) {
        expect(gears.has(gear)).toBe(true);
    }
});
