import $ from "jquery";
import * as PIXI from "pixi.js-legacy";
import {
    ColorTilesArenaHalfSize,
    ColorTilesColors,
    ColorTilesConfig,
    ColorTilesPhase,
} from "../../../shared/deathmatch/colorTiles";
import type { ColorTilesMsg } from "../../../shared/net/colorTilesMsg";
import { math } from "../../../shared/utils/math";
import { v2 } from "../../../shared/utils/v2";
import type { Camera } from "../camera";
import { helpers } from "../helpers";
import type { Map } from "../map";

const WallColor = 0x3a3f4b;
const WallEdgeColor = 0x5b6272;
const VoidColor = 0x0d0f14;

export class ColorTilesRenderer {
    display = new PIXI.Graphics();
    private state: ColorTilesMsg | null = null;
    private timeLeft = 0;
    private hud = $("<div>", { id: "ui-color-tiles" }).hide();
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

    setState(msg: ColorTilesMsg) {
        this.state = msg;
        this.timeLeft = msg.timeLeft;
        const showCall = msg.phase !== ColorTilesPhase.Ready && !msg.roundOver;
        const showReady = msg.phase === ColorTilesPhase.Ready && !msg.roundOver;
        this.hud.toggle(showCall || showReady);

        const target = ColorTilesColors[msg.targetColor];
        const background = showCall
            ? helpers.colorToHexString(target.color)
            : helpers.colorToHexString(WallColor);
        this.hudName
            .text(showCall ? target.name : "Get ready")
            .css({ background, color: showCall ? "#111" : "#fff" });
        this.hudTimer.css("background", background);
    }

    m_free() {
        this.state = null;
        this.hud.remove();
    }

    m_render(dt: number, camera: Camera, map: Map) {
        this.display.clear();
        const state = this.state;
        if (!state || !map.mapLoaded) return;

        if (!state.roundOver) this.timeLeft = math.max(0, this.timeLeft - dt);
        const progress = state.phaseTime > 0 ? this.timeLeft / state.phaseTime : 0;
        this.hudTimer.css("width", `${math.clamp(progress, 0, 1) * 100}%`);

        const { gridSize, tileSize, wallThickness } = ColorTilesConfig;
        const center = v2.create(map.width / 2, map.height / 2);
        const drawSquare = (halfSize: number, color: number) => {
            const pos = camera.m_pointToScreen(
                v2.add(center, v2.create(-halfSize, halfSize)),
            );
            const size = camera.m_scaleToScreen(halfSize * 2);
            this.display.beginFill(color).drawRect(pos.x, pos.y, size, size).endFill();
        };
        drawSquare(ColorTilesArenaHalfSize + wallThickness * 2, WallColor);
        drawSquare(ColorTilesArenaHalfSize + wallThickness, WallEdgeColor);
        drawSquare(ColorTilesArenaHalfSize, VoidColor);

        const dropped = state.phase === ColorTilesPhase.Drop;
        const size = camera.m_scaleToScreen(tileSize);
        const gap = math.max(1, camera.m_scaleToScreen(0.12));
        for (let i = 0; i < state.tiles.length; i++) {
            const color = state.tiles[i];
            if (dropped && color !== state.targetColor) continue;
            const pos = camera.m_pointToScreen(
                v2.add(
                    center,
                    v2.create(
                        (i % gridSize) * tileSize - ColorTilesArenaHalfSize,
                        (Math.floor(i / gridSize) + 1) * tileSize -
                            ColorTilesArenaHalfSize,
                    ),
                ),
            );
            this.display
                .beginFill(ColorTilesColors[color].color)
                .drawRect(pos.x + gap, pos.y + gap, size - gap * 2, size - gap * 2)
                .endFill();
        }
    }
}
