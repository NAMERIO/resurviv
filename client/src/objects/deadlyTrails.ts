import $ from "jquery";
import * as PIXI from "pixi.js-legacy";
import {
    DeadlyTrailsColors,
    DeadlyTrailsConfig,
    DeadlyTrailsPhase,
    getDeadlyTrailsZoneHalfSize,
    isOutsideDeadlyTrailsZone,
} from "../../../shared/deathmatch/deadlyTrails";
import type {
    DeadlyTrailsMsg,
    DeadlyTrailsPointsMsg,
} from "../../../shared/net/deadlyTrailsMsg";
import { math } from "../../../shared/utils/math";
import { type Vec2, v2 } from "../../../shared/utils/v2";
import type { Camera } from "../camera";
import { helpers } from "../helpers";
import type { Map } from "../map";
import type { PlayerBarn } from "./player";

const FloorColor = 0x14171f;
const GridColor = 0x232838;
const WallColor = 0x3a3f4b;
const WallEdgeColor = 0x5b6272;
const DangerColor = 0xff2436;
const NextZoneColor = 0xffffff;
const GridSpacing = 10;
const FadeBands = 16;
const MinHeadDistance = 0.6;
const MaxHeadDistance = 14;
const MaxPointGap = 10;

interface TrailPoint {
    pos: Vec2;
    age: number;
}

interface TrailRun {
    band: number;
    points: Vec2[];
    normals: Vec2[];
}

export class DeadlyTrailsRenderer {
    display = new PIXI.Graphics();
    private state: DeadlyTrailsMsg | null = null;
    private timeLeft = 0;
    private trails: Record<number, TrailPoint[]> = {};
    private hud = $("<div>", { id: "ui-deadly-trails" }).hide();
    private hudName = $("<div>", { class: "color-tiles-name" });
    private hudTimer = $("<div>", { class: "color-tiles-timer-fill" });

    constructor() {
        this.hud
            .append(
                this.hudName,
                $("<div>", { class: "color-tiles-timer" }).append(this.hudTimer),
            )
            .appendTo("#ui-game");
    }

    setState(msg: DeadlyTrailsMsg) {
        if (this.state && this.state.roundNumber !== msg.roundNumber) this.trails = {};
        this.state = msg;
        this.timeLeft = msg.timeLeft;
    }

    addPoints(msg: DeadlyTrailsPointsMsg) {
        for (const { color, points } of msg.trails) {
            const trail = (this.trails[color] ??= []);
            for (const pos of points) trail.push({ pos, age: 0 });
        }
    }

    m_free() {
        this.state = null;
        this.trails = {};
        this.hud.remove();
    }

    m_update(dt: number, playerBarn: PlayerBarn) {
        const state = this.state;
        if (!state) return;
        if (!state.roundOver) this.timeLeft = math.max(0, this.timeLeft - dt);
        for (const key of Object.keys(this.trails)) {
            const trail = this.trails[Number(key)];
            for (const point of trail) point.age += dt;
            while (trail.length && trail[0].age > DeadlyTrailsConfig.trailLifetime) {
                trail.shift();
            }
        }
        for (const { playerId, color } of state.riders) {
            const bike = playerBarn.getPlayerById(playerId)?.riddenVehicle;
            bike?.setPaintTint(DeadlyTrailsColors[color].color);
        }
    }

    getZoneHalfSize(): number {
        if (!this.state) return 0;
        return getDeadlyTrailsZoneHalfSize({
            phase: this.state.phase,
            timeLeft: this.timeLeft,
            phaseTime: this.state.phaseTime,
            zoneFrom: this.state.zoneFrom,
            zoneTo: this.state.zoneTo,
        });
    }

    get zoneTarget(): number {
        return this.state?.zoneTo ?? 0;
    }

    get visible(): boolean {
        return !!this.state;
    }

    private renderHud(localId: number, activePos: Vec2, activeDead: boolean, map: Map) {
        const state = this.state!;
        this.hud.toggle(!state.roundOver);
        if (state.roundOver) return;

        const rider = state.riders.find(({ playerId }) => playerId === localId);
        const color = rider ? DeadlyTrailsColors[rider.color] : undefined;
        const center = v2.create(map.width / 2, map.height / 2);
        const outside =
            !activeDead &&
            state.phase !== DeadlyTrailsPhase.Ready &&
            isOutsideDeadlyTrailsZone(activePos, center, this.getZoneHalfSize());
        const seconds = Math.ceil(this.timeLeft);
        let text = "";
        if (outside) text = "Get back in!";
        else if (state.phase === DeadlyTrailsPhase.Ready) {
            text = color ? `You are ${color.name}` : "Get ready";
        } else if (state.phase === DeadlyTrailsPhase.Shrink) text = "Zone closing";
        else if (state.zoneFrom === state.zoneTo) text = "Zone closed";
        else text = `Zone in ${seconds}s`;

        const background = helpers.colorToHexString(
            outside ? DangerColor : (color?.color ?? WallColor),
        );
        this.hudName
            .text(text)
            .css({ background, color: !outside && color ? "#111" : "#fff" });
        const progress = state.phaseTime > 0 ? this.timeLeft / state.phaseTime : 0;
        this.hudTimer.css({
            background,
            width: `${math.clamp(progress, 0, 1) * 100}%`,
        });
    }

    private renderArena(camera: Camera, center: Vec2) {
        const { arenaHalfSize, wallThickness } = DeadlyTrailsConfig;
        const drawSquare = (halfSize: number, color: number) => {
            const pos = camera.m_pointToScreen(
                v2.add(center, v2.create(-halfSize, halfSize)),
            );
            const size = camera.m_scaleToScreen(halfSize * 2);
            this.display.beginFill(color).drawRect(pos.x, pos.y, size, size).endFill();
        };
        drawSquare(arenaHalfSize + wallThickness * 2, WallColor);
        drawSquare(arenaHalfSize + wallThickness, WallEdgeColor);
        drawSquare(arenaHalfSize, FloorColor);

        this.display.lineStyle(math.max(1, camera.m_scaleToScreen(0.12)), GridColor);
        for (
            let offset = -arenaHalfSize + GridSpacing;
            offset < arenaHalfSize;
            offset += GridSpacing
        ) {
            for (const [from, to] of [
                [v2.create(offset, -arenaHalfSize), v2.create(offset, arenaHalfSize)],
                [v2.create(-arenaHalfSize, offset), v2.create(arenaHalfSize, offset)],
            ]) {
                const a = camera.m_pointToScreen(v2.add(center, from));
                const b = camera.m_pointToScreen(v2.add(center, to));
                this.display.moveTo(a.x, a.y).lineTo(b.x, b.y);
            }
        }
        this.display.lineStyle(0);
    }

    private renderZone(camera: Camera, center: Vec2) {
        const state = this.state!;
        const arena = DeadlyTrailsConfig.arenaHalfSize;
        const zone = this.getZoneHalfSize();
        const topLeft = (x: number, y: number) =>
            camera.m_pointToScreen(v2.add(center, v2.create(x, y)));
        const outline = (halfSize: number, color: number, width: number, alpha = 1) => {
            const pos = topLeft(-halfSize, halfSize);
            const size = camera.m_scaleToScreen(halfSize * 2);
            this.display
                .lineStyle(math.max(1, camera.m_scaleToScreen(width)), color, alpha)
                .drawRect(pos.x, pos.y, size, size)
                .lineStyle(0);
        };

        const warnTime = 10;
        const announced =
            state.phase === DeadlyTrailsPhase.Shrink ||
            state.phase === DeadlyTrailsPhase.Hold ||
            (state.phase === DeadlyTrailsPhase.Open && this.timeLeft <= warnTime);
        if (announced && state.zoneTo > 0 && state.zoneTo < zone) {
            outline(state.zoneTo, NextZoneColor, 0.25, 0.5);
        }

        if (zone >= arena - 0.1) return;
        const band = arena - zone;
        this.display.beginFill(DangerColor, 0.28);
        for (const [x, y, width, height] of [
            [-arena, arena, arena * 2, band],
            [-arena, -zone, arena * 2, band],
            [-arena, zone, band, zone * 2],
            [zone, zone, band, zone * 2],
        ]) {
            const pos = topLeft(x, y);
            this.display.drawRect(
                pos.x,
                pos.y,
                camera.m_scaleToScreen(width),
                camera.m_scaleToScreen(height),
            );
        }
        this.display.endFill();
        if (zone > 0) outline(zone, DangerColor, 0.6);
    }

    private getTrailPath(
        trail: TrailPoint[],
        playerId: number | undefined,
        playerBarn: PlayerBarn,
    ): TrailPoint[] {
        const bike =
            playerId === undefined
                ? undefined
                : playerBarn.getPlayerById(playerId)?.riddenVehicle;
        if (!bike || !trail.length) return trail;

        const forward = v2.create(
            Math.cos(bike.vehicleVisualRot),
            Math.sin(bike.vehicleVisualRot),
        );
        const tail = v2.sub(
            bike.visualPos,
            v2.mul(forward, DeadlyTrailsConfig.trailTailOffset),
        );
        let end = trail.length;
        while (
            end > 0 &&
            trail[end - 1].age < DeadlyTrailsConfig.ownTrailGraceTime &&
            v2.dot(v2.sub(trail[end - 1].pos, tail), forward) > 0
        ) {
            end--;
        }
        while (end > 1 && v2.distance(trail[end - 1].pos, tail) < MinHeadDistance) end--;
        const path = trail.slice(0, end);
        const last = path[path.length - 1];
        if (last && v2.distance(last.pos, tail) < MaxHeadDistance) {
            path.push({ pos: tail, age: 0 });
        }
        return path;
    }

    private smoothPath(path: TrailPoint[]): TrailPoint[] {
        const smooth: TrailPoint[] = [];
        for (let i = 0; i < path.length; i++) {
            smooth.push(path[i]);
            if (i === path.length - 1) break;
            const before = path[Math.max(0, i - 1)].pos;
            const from = path[i];
            const to = path[i + 1];
            const after = path[Math.min(path.length - 1, i + 2)].pos;
            if (v2.distance(from.pos, to.pos) > MaxPointGap) continue;
            smooth.push({
                pos: v2.create(
                    (9 * (from.pos.x + to.pos.x) - before.x - after.x) / 16,
                    (9 * (from.pos.y + to.pos.y) - before.y - after.y) / 16,
                ),
                age: (from.age + to.age) / 2,
            });
        }
        return smooth;
    }

    private getRuns(path: TrailPoint[], camera: Camera): TrailRun[] {
        const margin = camera.m_scaleToScreen(4);
        const isVisible = (a: Vec2, b: Vec2) =>
            math.max(a.x, b.x) > -margin &&
            math.max(a.y, b.y) > -margin &&
            math.min(a.x, b.x) < camera.m_screenWidth + margin &&
            math.min(a.y, b.y) < camera.m_screenHeight + margin;
        const points = path.map(({ pos }) => camera.m_pointToScreen(pos));
        const normals = points.map((_, i) => {
            const from = points[Math.max(0, i - 1)];
            const to = points[Math.min(points.length - 1, i + 1)];
            const dir = v2.normalizeSafe(v2.sub(to, from), v2.create(1, 0));
            return v2.create(-dir.y, dir.x);
        });
        const runs: TrailRun[] = [];
        let run: TrailRun | undefined;
        for (let i = 1; i < path.length; i++) {
            const gap = v2.distance(path[i - 1].pos, path[i].pos);
            if (gap > MaxHeadDistance || !isVisible(points[i - 1], points[i])) {
                run = undefined;
                continue;
            }
            const band = math.clamp(
                Math.floor(
                    (path[i - 1].age / DeadlyTrailsConfig.trailLifetime) * FadeBands,
                ),
                0,
                FadeBands - 1,
            );
            if (!run || run.band !== band) {
                run = { band, points: [points[i - 1]], normals: [normals[i - 1]] };
                runs.push(run);
            }
            run.points.push(points[i]);
            run.normals.push(normals[i]);
        }
        return runs;
    }

    private renderTrails(camera: Camera, playerBarn: PlayerBarn) {
        const riders = this.state!.riders;
        const width = DeadlyTrailsConfig.trailHalfWidth * 2;
        for (const key of Object.keys(this.trails)) {
            const color = Number(key);
            const playerId = riders.find((rider) => rider.color === color)?.playerId;
            const path = this.getTrailPath(this.trails[color], playerId, playerBarn);
            const runs = this.getRuns(this.smoothPath(path), camera);
            const tint = DeadlyTrailsColors[color].color;
            for (const [lineWidth, lineColor, opacity] of [
                [width * 2.6, tint, 0.25],
                [width, tint, 1],
                [width * 0.35, 0xffffff, 0.8],
            ]) {
                const halfWidth = camera.m_scaleToScreen(lineWidth) / 2;
                for (const { band, points, normals } of runs) {
                    const fade = 1 - (band / FadeBands) * 0.8;
                    const outline: number[] = [];
                    for (let i = 0; i < points.length; i++) {
                        outline.push(
                            points[i].x + normals[i].x * halfWidth,
                            points[i].y + normals[i].y * halfWidth,
                        );
                    }
                    for (let i = points.length - 1; i >= 0; i--) {
                        outline.push(
                            points[i].x - normals[i].x * halfWidth,
                            points[i].y - normals[i].y * halfWidth,
                        );
                    }
                    this.display
                        .beginFill(lineColor, opacity * fade)
                        .drawPolygon(outline)
                        .endFill();
                }
            }
        }
    }

    m_render(
        camera: Camera,
        map: Map,
        playerBarn: PlayerBarn,
        localId: number,
        activePos: Vec2,
        activeDead: boolean,
    ) {
        this.display.clear();
        if (!this.state || !map.mapLoaded) return;
        const center = v2.create(map.width / 2, map.height / 2);
        this.renderHud(localId, activePos, activeDead, map);
        this.renderArena(camera, center);
        this.renderZone(camera, center);
        this.renderTrails(camera, playerBarn);
    }
}
