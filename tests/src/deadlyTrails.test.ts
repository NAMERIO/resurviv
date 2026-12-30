import { expect, test } from "vitest";
import type { Game } from "../../server/src/game/game";
import type { Player } from "../../server/src/game/objects/player";
import {
    DeadlyTrailsColors,
    DeadlyTrailsConfig,
    DeadlyTrailsPhase,
    getDeadlyTrailsSpawnTurn,
    getDeadlyTrailsZoneHalfSize,
    segmentsWithin,
} from "../../shared/deathmatch/deadlyTrails";
import { TeamMode } from "../../shared/gameConfig";
import {
    DeadlyTrailsMsg,
    DeadlyTrailsPointsMsg,
    MsgStream,
    MsgType,
} from "../../shared/net/net";
import { v2 } from "../../shared/utils/v2";
import { createGame } from "./gameTestHelpers";

const dt = 0.02;

async function setup(playerCount: number, deathmatchFirstTo = 1) {
    const game = await createGame(TeamMode.Solo, "deadly_trails", {
        arenaPrivate: true,
        miniGame: "deadly_trails",
        deathmatchFirstTo,
    });
    const players = Array.from({ length: playerCount }, () =>
        game.playerBarn.addTestPlayer({}),
    );
    game.started = true;
    const manager = game.deadlyTrailsManager;
    return { game, manager, players };
}

function run(game: Game, seconds: number, onTick?: () => void) {
    for (let i = 0; i < seconds / dt; i++) {
        onTick?.();
        game.playerBarn.players.forEach((player) => {
            if (!player.dead) player.update(dt);
        });
        game.npcBarn.update(dt);
        game.deadlyTrailsManager.update(dt);
    }
}

function place(player: Player, x: number, y: number, ori: number) {
    const bike = player.vehicle!;
    bike.ori = ori;
    bike.travelDir = v2.create(Math.cos(ori), Math.sin(ori));
    v2.set(player.pos, v2.add(player.game.map.center, v2.create(x, y)));
    bike.syncToDriver(v2.copy(player.pos));
    player.game.deadlyTrailsManager.trails.clear();
}

test("every player gets a unique color and their own bike", async () => {
    const { game, manager, players } = await setup(30);
    run(game, 0.1);
    expect(new Set(players.map((p) => manager.getColor(p))).size).toBe(30);
    expect(new Set(players.map((p) => p.vehicle)).size).toBe(30);
    for (const player of players) {
        expect(player.vehicle?.type).toBe("motorcycle01");
        expect(player.getInteractableVehicle()).toBeUndefined();
    }
    expect(new Set(DeadlyTrailsColors.map(({ color }) => color)).size).toBe(
        DeadlyTrailsColors.length,
    );
});

test("the same account in two tabs still gets two colors, trails and scores", async () => {
    const { game, manager, players } = await setup(3);
    players[0].userId = players[1].userId = "same-account";
    run(game, DeadlyTrailsConfig.readyTime + 0.5);
    expect(manager.getColor(players[0])).not.toBe(manager.getColor(players[1]));
    expect(v2.distance(players[0].pos, players[1].pos)).toBeGreaterThan(10);
    expect(new Set([...manager.trails.values()].map((t) => t.color)).size).toBe(3);
    expect(manager.getState().standings).toHaveLength(3);
    manager["crash"](players[0], 0);
    run(game, dt * 2);
    expect(players[1].dead).toBe(false);
});

test("a player who reconnects keeps their color", async () => {
    const { game, manager, players } = await setup(2);
    players[0].userId = "account";
    run(game, 0.1);
    const color = manager.getColor(players[0]);
    players[0].disconnected = true;
    const returning = game.playerBarn.addTestPlayer({});
    returning.userId = "account";
    run(game, 0.1);
    expect(manager.getColor(returning)).toBe(color);
});

test("spawn slots never share a position", () => {
    const turns = DeadlyTrailsColors.map((_, slot) => getDeadlyTrailsSpawnTurn(slot));
    expect(new Set(turns).size).toBe(turns.length);
    expect(turns.slice(0, 4)).toEqual([0, 0.5, 0.25, 0.75]);
});

test("bikes are held until the round starts and then always roll", async () => {
    const { game, manager, players } = await setup(2);
    run(game, 1);
    expect(game.roundFrozen).toBe(true);
    expect(players[0].vehicle!.speed).toBe(0);
    run(game, DeadlyTrailsConfig.readyTime + 0.5);
    expect(manager.phase).toBe(DeadlyTrailsPhase.Open);
    expect(players[0].vehicle!.speed).toBeGreaterThan(3);
    run(game, 1.5, () => {
        players[0].moveDown = true;
    });
    expect(players[0].vehicle!.speed).toBeCloseTo(DeadlyTrailsConfig.minSpeed, 0);
});

test("touching another player's trail kills the rider and credits its owner", async () => {
    const { game, manager, players } = await setup(3);
    const [owner, victim, bystander] = players;
    run(game, DeadlyTrailsConfig.readyTime + 0.1);
    place(owner, -30, 0, 0);
    place(victim, -20, -30, Math.PI / 2);
    place(bystander, 60, 60, Math.PI);
    run(game, 3.2);
    expect(victim.dead).toBe(true);
    expect(victim.killedBy).toBe(owner);
    expect(owner.kills).toBe(1);
    expect(owner.dead).toBe(false);
    expect(manager.roundOver).toBe(false);
    expect(game.npcBarn.npcs.filter((npc) => !npc.destroyed)).toHaveLength(2);
});

test("a rider can turn sharply without hitting the trail being laid", async () => {
    const { game, players } = await setup(2);
    run(game, DeadlyTrailsConfig.readyTime + 0.1);
    place(players[0], 0, 0, 0);
    place(players[1], 60, 60, Math.PI);
    const start = players[0].vehicle!.ori;
    run(game, 0.8, () => {
        players[0].moveLeft = true;
    });
    expect(players[0].vehicle!.ori).not.toBeCloseTo(start, 1);
    expect(players[0].dead).toBe(false);
});

test("circling into your own trail kills you without a kill credit", async () => {
    const { game, manager, players } = await setup(2);
    run(game, DeadlyTrailsConfig.readyTime + 0.1);
    place(players[0], 0, 0, 0);
    place(players[1], 60, 60, Math.PI);
    run(game, 4.5, () => {
        if (!players[0].dead) players[0].moveLeft = true;
    });
    expect(players[0].dead).toBe(true);
    expect(players[0].killedBy).toBe(players[0]);
    expect(players[0].kills).toBe(0);
    expect(manager.roundWinnerName).toBe(players[1].name);
});

test("trails fade out completely", async () => {
    const { game, manager, players } = await setup(2);
    run(game, DeadlyTrailsConfig.readyTime + 1);
    const trail = manager.trails.get(players[0])!;
    const first = trail.points[0];
    for (let i = 0; i < (DeadlyTrailsConfig.trailLifetime + 0.2) / dt; i++) {
        manager["clock"] += dt;
    }
    manager["expireTrails"]();
    expect(trail.points).not.toContain(first);
});

test("the zone waits, shrinks, pauses and shrinks again", async () => {
    const { manager } = await setup(2);
    const step = (seconds: number) => {
        manager.timeLeft = Math.max(0, manager.timeLeft - seconds);
        if (manager.timeLeft === 0) manager["advancePhase"]();
    };
    step(DeadlyTrailsConfig.readyTime);
    expect(manager.phase).toBe(DeadlyTrailsPhase.Open);
    expect(manager.timeLeft).toBe(60);
    step(59);
    expect(manager.zoneHalfSize).toBe(DeadlyTrailsConfig.arenaHalfSize);
    step(1);
    expect(manager.phase).toBe(DeadlyTrailsPhase.Shrink);
    step(DeadlyTrailsConfig.shrinkTime / 2);
    expect(manager.zoneHalfSize).toBeCloseTo(
        (DeadlyTrailsConfig.arenaHalfSize + DeadlyTrailsConfig.zoneHalfSizes[0]) / 2,
    );
    for (const size of DeadlyTrailsConfig.zoneHalfSizes) {
        step(DeadlyTrailsConfig.shrinkTime);
        expect(manager.phase).toBe(DeadlyTrailsPhase.Hold);
        expect(manager.zoneHalfSize).toBe(size);
        step(DeadlyTrailsConfig.holdTime);
    }
    expect(manager.phase).toBe(DeadlyTrailsPhase.Hold);
    expect(manager.zoneHalfSize).toBe(0);
});

test("staying outside the zone kills after a short warning", async () => {
    const { game, manager, players } = await setup(3);
    run(game, DeadlyTrailsConfig.readyTime + 0.1);
    place(players[0], 0, 70, 0);
    place(players[1], -10, -10, 0);
    place(players[2], -10, 10, 0);
    manager.zoneFrom = manager.zoneTo = 40;
    run(game, 1);
    expect(players[0].dead).toBe(false);
    run(game, DeadlyTrailsConfig.outsideTime);
    expect(players[0].dead).toBe(true);
    expect(players[1].dead).toBe(false);
});

test("rounds award points and the match ends after the chosen number of games", async () => {
    const { game, manager, players } = await setup(2, 3);
    const eliminate = () => {
        run(game, DeadlyTrailsConfig.readyTime + 0.1);
        manager["crash"](players[1], 0);
        run(game, dt);
    };
    for (let round = 1; round <= 3; round++) {
        expect(manager.roundNumber).toBe(round);
        eliminate();
        expect(manager.roundOver).toBe(true);
        expect(manager.getPoints(players[0])).toBe(round);
        if (round < 3) {
            expect(manager.matchOver).toBe(false);
            run(game, DeadlyTrailsConfig.roundEndDelay + 0.05);
            expect(players.every((p) => !p.dead && p.vehicle)).toBe(true);
            expect(manager.trails.size).toBe(0);
            expect(manager.zoneHalfSize).toBe(DeadlyTrailsConfig.arenaHalfSize);
        }
    }
    expect(manager.matchOver).toBe(true);
    expect(manager.isMatchWinner(players[0])).toBe(true);
    expect(game.over).toBe(true);
});

test("a rider who disconnects is removed from the round", async () => {
    const { game, manager, players } = await setup(3);
    run(game, DeadlyTrailsConfig.readyTime + 0.1);
    players[0].vehicle?.dismount(players[0], false);
    players[0].disconnected = true;
    run(game, dt * 2);
    expect(players[0].dead).toBe(true);
    expect(manager.bikes.size).toBe(2);
    expect(manager.roundOver).toBe(false);
});

test("the arena has nothing in it except its walls", async () => {
    const { game } = await setup(2);
    expect(game.map.obstacles.map((o) => o.type).sort()).toEqual([
        "deadly_trails_wall_h",
        "deadly_trails_wall_h",
        "deadly_trails_wall_v",
        "deadly_trails_wall_v",
    ]);
    expect(game.map.buildings).toHaveLength(0);
    expect(game.lootBarn.loots).toHaveLength(0);
});

test("a rider driving at a wall stays inside the arena", async () => {
    const { game, players } = await setup(2);
    run(game, DeadlyTrailsConfig.readyTime + 0.1);
    place(players[0], 70, 0, 0);
    run(game, 3, () => {
        players[0].moveUp = true;
    });
    const offset = players[0].pos.x - game.map.center.x;
    expect(offset).toBeGreaterThan(70);
    expect(offset).toBeLessThan(DeadlyTrailsConfig.arenaHalfSize);
});

test("both messages survive the network with a full lobby", async () => {
    const { game, manager, players } = await setup(30, 5);
    run(game, DeadlyTrailsConfig.readyTime + 0.5);
    const state = manager.getState();
    const points = new DeadlyTrailsPointsMsg();
    points.trails = players.map((player) => ({
        color: manager.getColor(player),
        points: [v2.copy(player.pos), v2.copy(player.pos)],
    }));
    const stream = new MsgStream(new ArrayBuffer(4096));
    stream.serializeMsg(MsgType.DeadlyTrails, state);
    stream.serializeMsg(MsgType.DeadlyTrailsPoints, points);

    const reader = new MsgStream(stream.getBuffer());
    expect(reader.deserializeMsgType()).toBe(MsgType.DeadlyTrails);
    const readState = new DeadlyTrailsMsg();
    readState.deserialize(reader.getStream());
    reader.getStream().readAlignToNextByte();
    expect(readState.riders).toEqual(state.riders);
    expect(readState.standings).toEqual(state.standings);
    expect(getDeadlyTrailsZoneHalfSize(readState)).toBeCloseTo(80, 1);
    expect(reader.deserializeMsgType()).toBe(MsgType.DeadlyTrailsPoints);
    const readPoints = new DeadlyTrailsPointsMsg();
    readPoints.deserialize(reader.getStream());
    expect(readPoints.trails).toHaveLength(30);
    expect(readPoints.trails[7].points[1].x).toBeCloseTo(players[7].pos.x, 1);
});

test("segment distance checks handle crossing, near and far segments", () => {
    const at = v2.create;
    expect(segmentsWithin(at(0, 0), at(4, 0), at(2, -2), at(2, 2), 0.1)).toBe(true);
    expect(segmentsWithin(at(0, 0), at(4, 0), at(0, 0.5), at(4, 0.5), 0.6)).toBe(true);
    expect(segmentsWithin(at(0, 0), at(4, 0), at(0, 0.7), at(4, 0.7), 0.6)).toBe(false);
});

test("a full game ticks and syncs without errors", async () => {
    const { game, manager } = await setup(30);
    for (let i = 0; i < 400; i++) {
        game.update(dt);
        if (i % 2) game.netSync();
    }
    expect(manager.trails.size).toBeGreaterThan(0);
});
