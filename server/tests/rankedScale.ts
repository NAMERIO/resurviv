import assert from "node:assert/strict";
import { calculateWHR } from "../src/api/competitive/whr";

let seed = 30;
const rand = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
const games = Array.from({ length: 10500 }, (_, i) => {
    const players = new Set<string>();
    while (players.size < 8) players.add(`u${rand(96)}`);
    return {
        teams: [[...players].slice(0, 4), [...players].slice(4)],
        scores: [5, rand(5)],
        playedOn: new Date(Date.UTC(2024, 0, 1 + Math.floor(i / 30)))
            .toISOString()
            .slice(0, 10),
    };
});
const start = performance.now();
const players = await calculateWHR(games);
assert.equal(players.length, 96);
assert.equal(
    players.reduce((total, p) => total + p.games, 0),
    84000,
);
assert.ok(players.every((p) => Number.isFinite(p.rating) && p.rating >= 0));
assert.equal(players[0].userId, "u79");
assert.ok(Math.abs(players[0].rating - 787.2438516770463) < 0.001);
console.log(
    "PASS",
    games.length,
    "mixed 4v4 games across 350 dates in",
    Math.round(performance.now() - start),
    "ms",
);
