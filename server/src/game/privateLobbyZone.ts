import { math } from "../../../shared/utils/math";
import { type Vec2, v2 } from "../../../shared/utils/v2";

/** Pick a noticeably displaced but reachable next circle, entirely relative to
 * the actual current circle, never the original map center. */
export function choosePrivateZoneCenter(
    current: Vec2,
    radius: number,
    nextRadius: number,
    width: number,
    height: number,
    random = Math.random,
): Vec2 {
    const travel = Math.min(
        radius * 0.75,
        width * 0.18,
        height * 0.18,
        Math.max(0, radius - nextRadius) * 0.9,
    );
    if (travel <= 0) return v2.copy(current);

    // On rectangular maps, or near a boundary, prefer an inward direction
    // instead of clamping an outward move back onto the same center.
    const padX = Math.min(width / 2, nextRadius * 0.75);
    const padY = Math.min(height / 2, nextRadius * 0.75);
    const angle = random() * Math.PI * 2;
    const distance = travel * (0.55 + random() * 0.45);
    let best = v2.copy(current);
    let bestDistance = 0;
    for (let i = 0; i < 16; i++) {
        const a = angle + (i * Math.PI) / 8;
        const pos = v2.create(
            math.clamp(current.x + Math.cos(a) * distance, padX, width - padX),
            math.clamp(current.y + Math.sin(a) * distance, padY, height - padY),
        );
        // Clamping near the map boundary must not make the circle outrun
        // the shrinking radius (the next safe circle stays inside the old).
        const moved = v2.distance(current, pos);
        if (moved > travel + 1e-6) continue;
        if (moved >= distance * 0.75) return pos;
        if (moved > bestDistance) {
            best = pos;
            bestDistance = moved;
        }
    }
    return best;
}
