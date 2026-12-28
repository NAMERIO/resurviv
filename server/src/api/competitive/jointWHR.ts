import { setImmediate } from "node:timers/promises";

// Fallback for nearly identical teammate histories. Per-player Newton sweeps
// can stall in directions in which one teammate offsets the other. Solve the
// same WHR posterior jointly, using Hessian-vector products (no dense N x N).
type Day = { day: number; r: number };
type Observation = { teams: Day[][]; scores?: number[]; repetitions: number };
type Vector = Float64Array;
type Term = { teams: number[][]; weight: number; observed: number[]; p: Vector };
function dot(a: Vector, b: Vector) {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
}
function norm(a: Vector) {
    let largest = 0;
    for (const value of a) largest = Math.max(largest, Math.abs(value));
    return largest;
}
function log1pexp(x: number) {
    return Math.max(0, x) + Math.log1p(Math.exp(-Math.abs(x)));
}

export async function jointWHR(
    histories: { days: Day[] }[],
    observations: Iterable<Observation>,
    prior: number,
    w: number,
) {
    const nodes = histories.flatMap((h) => h.days);
    const index = new Map(nodes.map((d, i) => [d, i]));
    const n = nodes.length;
    if (!n) return;
    const vector = () => new Float64Array(n);
    const x = Float64Array.from(nodes, (d) => d.r);
    // edge[i] couples i-1 to i. A zero starts a player's history.
    const edge = vector(),
        gradient = vector(),
        priorD = vector();
    for (const h of histories)
        for (let i = 1; i < h.days.length; i++) {
            edge[index.get(h.days[i])!] =
                1 / ((h.days[i].day - h.days[i - 1].day) * w * w);
        }
    const terms: Term[] = [];
    for (const game of observations) {
        const all = game.teams.map((team) => team.map((day) => index.get(day)!));
        const steps = game.scores ? 1 : all.length - 1;
        for (let j = 0; j < steps; j++) {
            const teams = all.slice(j);
            const observed = teams.map(
                (_, k) => game.repetitions * (game.scores?.[k] ?? Number(k === 0)),
            );
            terms.push({
                teams,
                observed,
                weight: observed.reduce((a, b) => a + b, 0),
                p: new Float64Array(teams.length),
            });
        }
    }
    // Log posterior, gradient, prior curvature and per-stage softmax probabilities.
    function evaluate(input: Vector) {
        let score = 0;
        gradient.fill(0);
        for (let i = 0; i < n; i++) {
            if (!edge[i]) {
                const p = 1 / (1 + Math.exp(-input[i]));
                score -= prior * (log1pexp(input[i]) + log1pexp(-input[i]));
                gradient[i] += prior * (1 - 2 * p);
                priorD[i] = 2 * prior * p * (1 - p);
            } else {
                const diff = input[i] - input[i - 1];
                score -= 0.5 * edge[i] * diff * diff;
                gradient[i] -= edge[i] * diff;
                gradient[i - 1] += edge[i] * diff;
            }
        }
        for (const { teams, weight, observed, p } of terms) {
            let high = -Infinity;
            for (let i = 0; i < teams.length; i++) {
                let strength = 0;
                for (const k of teams[i]) strength += input[k];
                p[i] = strength;
                high = Math.max(high, strength);
            }
            let sum = 0;
            for (let i = 0; i < p.length; i++) {
                score += observed[i] * (p[i] - high);
                p[i] = Math.exp(p[i] - high);
                sum += p[i];
            }
            score -= weight * Math.log(sum);
            for (let i = 0; i < p.length; i++) {
                p[i] /= sum;
                const value = observed[i] - weight * p[i];
                for (const k of teams[i]) gradient[k] += value;
            }
        }
        return score;
    }

    // Product with negative Hessian: temporal precision + prior + covariance
    // of team strengths. Vanishing numerical damping only affects each step.
    const teamDot = new Float64Array(32);
    function apply(v: Vector, out: Vector) {
        for (let i = 0; i < n; i++) {
            out[i] = (priorD[i] + 1e-10) * v[i];
            if (edge[i]) {
                const d = edge[i] * (v[i] - v[i - 1]);
                out[i] += d;
                out[i - 1] -= d;
            }
        }
        for (const { teams, weight, p } of terms) {
            let mean = 0;
            for (let i = 0; i < teams.length; i++) {
                let t = 0;
                for (const k of teams[i]) t += v[k];
                teamDot[i] = t;
                mean += p[i] * t;
            }
            for (let i = 0; i < teams.length; i++) {
                const value = weight * p[i] * (teamDot[i] - mean);
                for (const k of teams[i]) out[k] += value;
            }
        }
    }
    const diag = vector(),
        ratio = vector();
    function prepare() {
        // Tridiagonal temporal preconditioner. Its shift is not part of the posterior.
        for (let i = 0; i < n; i++) {
            ratio[i] = edge[i] ? edge[i] / diag[i - 1] : 0;
            diag[i] =
                priorD[i] + edge[i] + (edge[i + 1] ?? 0) + 0.002 - edge[i] * ratio[i];
        }
    }
    function precondition(src: Vector, out: Vector) {
        for (let i = 0; i < n; i++)
            out[i] = src[i] + (edge[i] ? ratio[i] * out[i - 1] : 0);
        for (let i = n - 1; i >= 0; i--)
            out[i] = out[i] / diag[i] + (edge[i + 1] ? ratio[i + 1] * out[i + 1] : 0);
    }

    const residual = vector(),
        z = vector(),
        direction = vector(),
        product = vector(),
        change = vector(),
        trial = vector();
    let score = evaluate(x);
    for (let iteration = 0; iteration < 50; iteration++) {
        if (!Number.isFinite(score)) break;
        if (norm(gradient) < 1e-8) {
            nodes.forEach((node, i) => {
                node.r = x[i];
            });
            return;
        }
        prepare();
        change.fill(0);
        residual.set(gradient);
        precondition(residual, z);
        direction.set(z);
        let rz = dot(residual, z);
        const tolerance = Math.max(1e-11, Math.min(1e-5, norm(gradient) * 1e-5));
        for (let i = 0; i < Math.min(2 * n + 8, 2048); i++) {
            apply(direction, product);
            const denominator = dot(direction, product);
            if (!(denominator > 0)) break;
            const alpha = rz / denominator;
            for (let k = 0; k < n; k++) {
                change[k] += alpha * direction[k];
                residual[k] -= alpha * product[k];
            }
            if (norm(residual) < tolerance) break;
            precondition(residual, z);
            const next = dot(residual, z);
            for (let k = 0; k < n; k++) direction[k] = z[k] + (next / rz) * direction[k];
            rz = next;
            if (i % 16 === 0) await setImmediate();
        }
        const ascent = dot(gradient, change);
        if (!(ascent > 0)) break;
        let accepted = false;
        for (let step = Math.min(1, 2 / norm(change)); step > 1e-9; step /= 2) {
            for (let i = 0; i < n; i++) trial[i] = x[i] + step * change[i];
            const candidate = evaluate(trial);
            if (
                candidate >=
                score + 1e-4 * step * ascent - 1e-12 * Math.max(1, Math.abs(score))
            ) {
                x.set(trial);
                score = candidate;
                accepted = true;
                break;
            }
        }
        if (!accepted) break;
        await setImmediate();
    }
    throw new Error("WHR did not converge. No results were saved.");
}
