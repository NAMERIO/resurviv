// Adapted from StarCubey/whr-rating-calculator, revision
// cfc01ad5ac1e798b5d708d816cde769c41c7a0c3. See LICENSE-StarCubey.
// Whole History Rating: https://www.remi-coulom.fr/WHR/WHR.pdf
import { setImmediate } from "node:timers/promises";
import {
    type CompetitiveGame,
    type CompetitiveRating,
    WHR_SETTINGS,
} from "../../../../shared/types/competitive";
import { jointWHR } from "./jointWHR";

interface RatingDay {
    day: number;
    r: number;
    games: ModelGame[];
}
interface ModelGame {
    teams: RatingDay[][];
    repetitions: number;
    scores?: number[];
}

/** Fits the full dated history; input teams without scores are ordered best to worst.
 * Equal scores represent draws. UTC days, summed team strengths, score likelihood,
 * and ordered-placement likelihood follow StarCubey's implementation.
 * No browser globals, rolling deletion, or mutations of the supplied results.
 */
export async function calculateWHR(
    games: CompetitiveGame[],
): Promise<CompetitiveRating[]> {
    const players = new Map<string, Map<number, RatingDay>>();
    const counts = new Map<string, number>();
    // Likelihood, gradient and curvature are additive for identical observations.
    // Share nodes without removing observations from histories or game counts.
    const repeats = new Map<string, ModelGame>();
    for (const game of [...games].sort((a, b) => a.playedOn.localeCompare(b.playedOn))) {
        const day = Date.parse(`${game.playedOn}T00:00:00Z`) / 86400000;
        const key = JSON.stringify([day, game.teams, game.scores]);
        const existing = repeats.get(key);
        if (existing) {
            existing.repetitions++;
            for (const team of game.teams)
                for (const id of team) counts.set(id, counts.get(id)! + 1);
            continue;
        }
        const model: ModelGame = { teams: [], scores: game.scores, repetitions: 1 };
        repeats.set(key, model);
        for (const team of game.teams) {
            model.teams.push(
                team.map((id) => {
                    let history = players.get(id);
                    if (!history) players.set(id, (history = new Map()));
                    let ratingDay = history.get(day);
                    if (!ratingDay)
                        history.set(day, (ratingDay = { day, r: 0, games: [] }));
                    ratingDay.games.push(model);
                    counts.set(id, (counts.get(id) ?? 0) + 1);
                    return ratingDay;
                }),
            );
        }
    }
    const histories = [...players.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([id, days]) => ({ id, days: [...days.values()] }));
    const { prior, w, mean, scale } = WHR_SETTINGS;
    const parent = new Map(histories.map(({ id }) => [id, id]));
    const root = (id: string): string => {
        let current = id;
        while (parent.get(current) !== current) {
            const next = parent.get(current)!;
            parent.set(current, parent.get(next)!);
            current = next;
        }
        return current;
    };
    const signatures = new Map<string, string[]>();
    games.forEach((game, gameIndex) => {
        const first = root(game.teams[0][0]);
        game.teams.forEach((team, teamIndex) =>
            team.forEach((id) => {
                parent.set(root(id), first);
                const signature = signatures.get(id) ?? [];
                signature.push(`${gameIndex}:${teamIndex}`);
                signatures.set(id, signature);
            }),
        );
    });
    const components = new Map<string, typeof histories>();
    const identicalTeammates = new Map<string, typeof histories>();
    for (const history of histories) {
        const component = root(history.id);
        const members = components.get(component) ?? [];
        members.push(history);
        components.set(component, members);
        const signature = signatures.get(history.id)!.join(",");
        const teammates = identicalTeammates.get(signature) ?? [];
        teammates.push(history);
        identicalTeammates.set(signature, teammates);
    }
    let converged = histories.length === 0;
    for (let iteration = 0; iteration < 1000 && !converged; iteration++) {
        const before = histories.map(({ days }) => days.map((day) => day.r));
        for (const { days } of histories) {
            const gradient = days.map(() => 0);
            const diagonal = days.map(() => 0.001); // Original Newton damping.
            const off = days.map(() => 0);
            for (let i = 0; i < days.length; i++) {
                const current = days[i];
                if (i === 0) {
                    const probability = 1 / (1 + Math.exp(-current.r));
                    gradient[i] += prior * (1 - 2 * probability);
                    diagonal[i] += 2 * prior * probability * (1 - probability);
                }
                if (i + 1 < days.length) {
                    const precision = 1 / ((days[i + 1].day - current.day) * w * w);
                    const difference = current.r - days[i + 1].r;
                    gradient[i] -= difference * precision;
                    gradient[i + 1] += difference * precision;
                    diagonal[i] += precision;
                    diagonal[i + 1] += precision;
                    off[i] = -precision;
                }
                for (const game of current.games) {
                    // Most games have two teams. This is the same two-term softmax
                    // as below, without allocating arrays on every player/day sweep.
                    if (game.teams.length === 2) {
                        let left = 0;
                        let right = 0;
                        let first = false;
                        for (const node of game.teams[0]) {
                            if (node === current) first = true;
                            left += node.r;
                        }
                        for (const node of game.teams[1]) right += node.r;
                        const probability =
                            1 / (1 + Math.exp(first ? right - left : left - right));
                        const weight = game.scores ? game.scores[0] + game.scores[1] : 1;
                        const observed = game.scores
                            ? game.scores[first ? 0 : 1]
                            : Number(first);
                        gradient[i] +=
                            game.repetitions * (observed - weight * probability);
                        diagonal[i] +=
                            game.repetitions * weight * probability * (1 - probability);
                        continue;
                    }
                    const strengths = game.teams.map((team) =>
                        team.reduce((sum, node) => sum + node.r, 0),
                    );
                    const own = game.teams.findIndex((team) => team.includes(current));
                    const steps = game.scores
                        ? 1
                        : Math.min(own + 1, game.teams.length - 1);
                    for (let start = 0; start < steps; start++) {
                        const max = Math.max(...strengths.slice(start));
                        const total = strengths
                            .slice(start)
                            .reduce((sum, r) => sum + Math.exp(r - max), 0);
                        const probability = Math.exp(strengths[own] - max) / total;
                        const weight = game.scores
                            ? game.scores.reduce((sum, score) => sum + score, 0)
                            : 1;
                        const observed = game.scores
                            ? game.scores[own]
                            : Number(own === start);
                        gradient[i] +=
                            game.repetitions * (observed - weight * probability);
                        diagonal[i] +=
                            game.repetitions * weight * probability * (1 - probability);
                    }
                }
            }
            // Solve the tridiagonal positive precision matrix, then take a Newton step.
            for (let i = 1; i < days.length; i++) {
                const factor = off[i - 1] / diagonal[i - 1];
                diagonal[i] -= factor * off[i - 1];
                gradient[i] -= factor * gradient[i - 1];
            }
            const changes = days.map(() => 0);
            for (let i = days.length - 1; i >= 0; i--) {
                changes[i] =
                    (gradient[i] - (i + 1 < days.length ? off[i] * changes[i + 1] : 0)) /
                    diagonal[i];
            }
            // Scale the entire step together so temporal coupling remains intact.
            const stepScale = Math.min(
                1,
                2 / changes.reduce((largest, x) => Math.max(largest, Math.abs(x)), 0),
            );
            for (let i = 0; i < days.length; i++) {
                const change = changes[i] * stepScale;
                if (!Number.isFinite(change))
                    throw new Error("WHR calculation produced a non-finite rating.");
                days[i].r += change;
            }
        }
        // Identical teammates have identical optimal histories by symmetry.
        // Averaging removes a flat likelihood direction without changing outcomes.
        for (const teammates of identicalTeammates.values()) {
            if (teammates.length < 2) continue;
            for (let i = 0; i < teammates[0].days.length; i++) {
                const mean =
                    teammates.reduce((sum, player) => sum + player.days[i].r, 0) /
                    teammates.length;
                for (const player of teammates) player.days[i].r = mean;
            }
        }
        // A common shift within a connected component leaves all equal-sized-team
        // likelihoods and temporal differences unchanged. Optimize its prior
        // exactly, avoiding very slow drift after hundreds of repeated matches.
        for (const component of components.values()) {
            let low = -100;
            let high = 100;
            for (let i = 0; i < 45; i++) {
                const shift = (low + high) / 2;
                const sum = component.reduce(
                    (total, player) =>
                        total + 1 / (1 + Math.exp(-player.days[0].r - shift)),
                    0,
                );
                if (sum > component.length / 2) high = shift;
                else low = shift;
            }
            const shift = (low + high) / 2;
            for (const { days } of component) for (const day of days) day.r += shift;
        }
        let maxChange = 0;
        histories.forEach(({ days }, p) =>
            days.forEach((day, d) => {
                maxChange = Math.max(maxChange, Math.abs(day.r - before[p][d]));
            }),
        );
        converged = maxChange < 1e-7;
        // Yield between sweeps so reads and other API work can continue.
        if (iteration % 5 === 0) await setImmediate();
    }
    if (!converged) await jointWHR(histories, repeats.values(), prior, w);
    return histories
        .map(({ id, days }) => ({
            userId: id,
            rating: Math.max(0, mean + scale * days[days.length - 1].r),
            games: counts.get(id)!,
        }))
        .sort((a, b) => b.rating - a.rating || a.userId.localeCompare(b.userId));
}
