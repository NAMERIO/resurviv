import * as PIXI from "pixi.js-legacy";

export const graphicsSettings = {
    performanceMode: false,
    maxParticles: Number.POSITIVE_INFINITY,
};

export function setPerformanceMode(enabled: boolean) {
    graphicsSettings.performanceMode = enabled;
    graphicsSettings.maxParticles = enabled ? 128 : Number.POSITIVE_INFINITY;
}

export function isSoftwareRenderer(renderer: PIXI.IRenderer) {
    if (renderer.type === PIXI.RENDERER_TYPE.CANVAS) return true;
    try {
        const gl = (renderer as PIXI.Renderer).gl;
        const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
        const name = String(
            gl.getParameter(debugInfo ? debugInfo.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
        ).toLowerCase();
        return /swiftshader|llvmpipe|softpipe|software|basic render/.test(name);
    } catch {
        return false;
    }
}
