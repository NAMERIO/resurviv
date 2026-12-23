import { GameConfig } from "../../../shared/gameConfig";
import { ObjectType } from "../../../shared/net/objectSerializeFns";
import { coldet } from "../../../shared/utils/coldet";
import { collider } from "../../../shared/utils/collider";
import { util } from "../../../shared/utils/util";
import { type Vec2, v2 } from "../../../shared/utils/v2";
import type { Game } from "./game";
import type { Obstacle } from "./objects/obstacle";
import type { Player } from "./objects/player";

type CanWalk = (from: Vec2, to: Vec2) => boolean;
const diagonal = Math.SQRT2;
const directions = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, diagonal],
    [1, -1, diagonal],
    [-1, 1, diagonal],
    [-1, -1, diagonal],
] as const;
const angles = [0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.85, -1.85, 2.4, -2.4, Math.PI];
const normalMargin = 0.16;
const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

export function inDuelView(offset: Vec2, zoom: number, portrait = false) {
    const short = (zoom * 9) / 16;
    return (
        Math.abs(offset.x) <= (portrait ? short : zoom) &&
        Math.abs(offset.y) <= (portrait ? zoom : short)
    );
}

// A short local detour is enough to get past a container or a cluster of rocks.
// Keep the budget bounded even if the goal is flush against a solid collider.
export function findDuelRoute(
    start: Vec2,
    goal: Vec2,
    width: number,
    height: number,
    canWalk: CanWalk,
    canLeaveStart: CanWalk = canWalk,
    step = 2,
    budget = 144,
): Vec2[] {
    if (canWalk(start, goal)) return [goal];
    type Node = { p: Vec2; cost: number; score: number; previous?: Node };
    const open: Node[] = [];
    const stride = Math.ceil(width / step) + 1;
    const costs = new Map<number, number>();
    const add = (x: number, y: number, cost: number, previous?: Node) => {
        if (x <= 0 || y <= 0 || x >= width || y >= height) return;
        const id = y * stride + x;
        if ((costs.get(id) ?? Infinity) <= cost + 0.00001) return;
        const p = { x, y };
        if (!(previous ? canWalk(previous.p, p) : canLeaveStart(start, p))) return;
        costs.set(id, cost);
        open.push({ p, cost, score: cost + distance(p, goal) * 1.15, previous });
    };
    const sx = Math.round(start.x / step) * step;
    const sy = Math.round(start.y / step) * step;
    for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
            const x = sx + dx * step;
            const y = sy + dy * step;
            add(x, y, Math.hypot(x - start.x, y - start.y));
        }
    }
    let best: Node | undefined;
    for (let count = 0; open.length && count < budget; count++) {
        let index = 0;
        for (let i = 1; i < open.length; i++) {
            if (open[i].score < open[index].score) index = i;
        }
        const node = open[index];
        open[index] = open[open.length - 1];
        open.pop();
        if (node.cost !== costs.get(node.p.y * stride + node.p.x)) continue;
        const remaining = distance(node.p, goal);
        if (!best || remaining < distance(best.p, goal)) best = node;
        if (remaining <= 6 && canWalk(node.p, goal)) {
            best = { p: goal, cost: node.cost, score: 0, previous: node };
            break;
        }
        if (remaining < 1.6) break;
        for (const [dx, dy, length] of directions) {
            add(
                node.p.x + dx * step,
                node.p.y + dy * step,
                node.cost + length * step,
                node,
            );
        }
    }
    const route: Vec2[] = [];
    for (let node = best; node; node = node.previous) route.push(node.p);
    return route.reverse();
}

export class DuelNavigation {
    private nearby: Obstacle[] = [];
    private center?: Vec2;
    private layer = -1;
    private route: Vec2[] = [];
    private nextPlan = 0;
    private anchor?: Vec2;
    private stalled = 0;
    private radius = 1;
    private lastGoal?: Vec2;
    private escapeSide = 1;

    constructor(private readonly game: Game) {}

    reset() {
        this.center = this.anchor = this.lastGoal = undefined;
        this.route.length = this.nearby.length = 0;
        this.nextPlan = this.stalled = 0;
    }

    private refresh(bot: Player) {
        this.radius = bot.rad;
        if (this.center && this.layer === bot.layer && distance(this.center, bot.pos) < 7)
            return;
        this.center = v2.copy(bot.pos);
        this.layer = bot.layer;
        // One broad-phase query serves steering and the entire local search.
        // Objects are live references. Destroyed cover is ignored immediately.
        const area = collider.createAabbExtents(bot.pos, v2.create(44));
        this.nearby.length = 0;
        for (const obj of this.game.grid.intersectCollider(area)) {
            if (
                obj.__type === ObjectType.Obstacle &&
                !obj.isSkin &&
                !obj.dead &&
                obj.collidable &&
                util.sameLayer(obj.layer, bot.layer)
            )
                this.nearby.push(obj);
        }
    }

    // Sweep a player-sized circle over the move. Trees and rocks have circular
    // colliders, and a container is made of axis-aligned wall segments.
    private clear(from: Vec2, to: Vec2, margin = normalMargin) {
        const r = this.radius + margin;
        if (
            to.x < r ||
            to.y < r ||
            to.x > this.game.map.width - r ||
            to.y > this.game.map.height - r
        )
            return false;
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const lengthSq = dx * dx + dy * dy;
        const minX = Math.min(from.x, to.x) - r;
        const maxX = Math.max(from.x, to.x) + r;
        const minY = Math.min(from.y, to.y) - r;
        const maxY = Math.max(from.y, to.y) + r;
        for (const obj of this.nearby) {
            if (obj.dead || !obj.collidable || obj.destroyed) continue;
            const c = obj.collider;
            if (c.type === collider.Type.Circle) {
                if (
                    c.pos.x + c.rad < minX ||
                    c.pos.x - c.rad > maxX ||
                    c.pos.y + c.rad < minY ||
                    c.pos.y - c.rad > maxY
                )
                    continue;
                const x = c.pos.x - from.x;
                const y = c.pos.y - from.y;
                const t = lengthSq
                    ? Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSq))
                    : 0;
                const gapX = x - dx * t;
                const gapY = y - dy * t;
                if (gapX * gapX + gapY * gapY < (r + c.rad) ** 2) return false;
            } else if (c.type === collider.Type.Aabb) {
                if (c.max.x < minX || c.min.x > maxX || c.max.y < minY || c.min.y > maxY)
                    continue;
                if (
                    coldet.intersectSegmentAabb(
                        from,
                        to,
                        v2.create(c.min.x - r, c.min.y - r),
                        v2.create(c.max.x + r, c.max.y + r),
                    )
                ) {
                    // Allow escape when already touching a rounded outside corner.
                    if (margin > 0 || collider.intersectCircle(c, from, r + 0.001))
                        return false;
                    const n = Math.max(1, Math.ceil(Math.sqrt(lengthSq) / 0.25));
                    for (let i = 1; i <= n; i++) {
                        if (
                            collider.intersectCircle(
                                c,
                                v2.create(from.x + (dx * i) / n, from.y + (dy * i) / n),
                                r,
                            )
                        )
                            return false;
                    }
                }
            } else {
                const n = Math.max(1, Math.ceil(Math.sqrt(lengthSq) / 0.4));
                for (let i = 1; i <= n; i++) {
                    if (
                        collider.intersectCircle(
                            c,
                            v2.create(from.x + (dx * i) / n, from.y + (dy * i) / n),
                            r,
                        )
                    )
                        return false;
                }
            }
        }
        return true;
    }

    flee(bot: Player, away: Vec2): Vec2 {
        this.refresh(bot);
        // Prefer outward paths; never use the normal strafe fallback which
        // can reverse toward the hazard when the preferred route is blocked.
        const dir = v2.normalizeSafe(away);
        for (const reach of [3, 1.2]) {
            for (const angle of [0, 0.45, -0.45, 0.9, -0.9, Math.PI / 2, -Math.PI / 2]) {
                const candidate = v2.rotate(dir, angle);
                if (
                    this.clear(
                        bot.pos,
                        v2.add(bot.pos, v2.mul(candidate, reach)),
                        reach === 3 ? normalMargin : -0.002,
                    )
                ) {
                    return candidate;
                }
            }
        }
        return v2.create(0, 0);
    }

    isCovered(bot: Player, spot: Vec2, opponent: Vec2): boolean {
        this.refresh(bot);
        return this.nearby.some(
            (obj) =>
                !obj.dead &&
                !obj.destroyed &&
                obj.collidable &&
                obj.height >= GameConfig.bullet.height &&
                collider.intersectSegment(obj.collider, spot, opponent),
        );
    }

    findCover(bot: Player, opponent: Vec2): Vec2 | undefined {
        this.refresh(bot);
        let best: Vec2 | undefined;
        let bestDistance = 16;
        // Bound the search to local, directly reachable spots, never force a
        // route through an obstacle. A destroyed obstacle stops being cover.
        for (const obj of this.nearby) {
            if (
                obj.dead ||
                obj.destroyed ||
                !obj.collidable ||
                obj.height < GameConfig.bullet.height
            )
                continue;
            const bounds = collider.toAabb(obj.collider);
            const center = v2.mul(v2.add(bounds.min, bounds.max), 0.5);
            if (distance(bot.pos, center) > 18) continue;
            const away = v2.normalizeSafe(v2.sub(center, opponent));
            if (v2.lengthSqr(away) < 0.01) continue;
            const extent = v2.mul(v2.sub(bounds.max, bounds.min), 0.5);
            for (const angle of [0, 0.35, -0.35, 0.65, -0.65]) {
                const dir = v2.rotate(away, angle);
                const support =
                    obj.collider.type === collider.Type.Circle
                        ? obj.collider.rad
                        : Math.abs(dir.x) * extent.x + Math.abs(dir.y) * extent.y;
                const spot = v2.add(center, v2.mul(dir, support + bot.rad + 0.7));
                const d = distance(bot.pos, spot);
                if (d >= bestDistance || !this.clear(bot.pos, spot, -0.002)) continue;
                if (!this.isCovered(bot, spot, opponent)) continue;
                best = spot;
                bestDistance = d;
            }
        }
        return best;
    }

    move(
        bot: Player,
        target: Vec2,
        desired: Vec2,
        chase: boolean,
        side: number,
        elapsed: number,
    ): Vec2 {
        this.refresh(bot);
        this.nextPlan -= elapsed;
        const pos = bot.pos;
        if (!this.anchor || distance(this.anchor, pos) > 1.8) {
            this.anchor = v2.copy(pos);
            this.stalled = 0;
        } else {
            this.stalled += elapsed;
        }
        const stuck = this.stalled >= 0.55;
        if (stuck) {
            this.escapeSide *= -1;
            this.stalled = 0;
            this.route.length = 0;
            this.nextPlan = 0;
        }
        const direction = v2.normalizeSafe(desired);
        const ahead = v2.add(pos, v2.mul(direction, 3.4));
        if (!chase || (this.lastGoal && distance(this.lastGoal, target) > 8)) {
            this.route.length = 0;
        }
        if (!this.route.length && !stuck && this.clear(pos, ahead)) return direction;
        if (!this.route.length && chase && this.nextPlan <= 0) {
            this.nextPlan = 0.42;
            this.lastGoal = v2.copy(target);
            const delta = v2.sub(target, pos);
            const length = v2.length(delta);
            // Aim short of the opponent, especially if they're right against a rock.
            const goal = v2.add(
                pos,
                v2.mul(v2.normalizeSafe(delta), Math.min(22, Math.max(0, length - 1.4))),
            );
            const walk: CanWalk = (a, b) =>
                Math.abs(b.x - pos.x) <= 34 &&
                Math.abs(b.y - pos.y) <= 34 &&
                this.clear(a, b);
            const leave: CanWalk = (a, b) => this.clear(a, b, -0.002);
            const plan = (step: number, budget: number) =>
                findDuelRoute(
                    pos,
                    goal,
                    this.game.map.width,
                    this.game.map.height,
                    walk,
                    leave,
                    step,
                    budget,
                );
            this.route = plan(2, 144);
            // Only widen the search when the short detour makes no progress.
            // Use a coarser grid so long walls and U-shaped gaps stay affordable.
            const end = this.route[this.route.length - 1] ?? pos;
            if (length > 5 && distance(end, goal) + 2 >= distance(pos, goal)) {
                const detour = plan(3, 360);
                const last = detour[detour.length - 1];
                if (last && distance(last, goal) < distance(end, goal))
                    this.route = detour;
            }
        }
        while (this.route.length && distance(pos, this.route[0]) < 0.85)
            this.route.shift();
        for (let i = Math.min(5, this.route.length - 1); i >= 0; i--) {
            if (this.clear(pos, this.route[i], i ? normalMargin : -0.002)) {
                if (i) this.route.splice(0, i);
                return v2.directionNormalized(pos, this.route[0]);
            }
        }
        this.route.length = 0;
        // For strafing and dodging, try the other side before turning back.
        if (!chase && this.clear(pos, v2.sub(pos, v2.mul(direction, 3))))
            return v2.neg(direction);
        for (const reach of [3, 1.4]) {
            for (const angle of angles) {
                const candidate = v2.rotate(direction, angle * side * this.escapeSide);
                if (
                    this.clear(
                        pos,
                        v2.add(pos, v2.mul(candidate, reach)),
                        reach === 3 ? normalMargin : -0.002,
                    )
                ) {
                    return candidate;
                }
            }
        }
        return v2.create(0, 0);
    }
}
