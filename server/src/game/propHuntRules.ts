import { GasMode } from "../../../shared/gameConfig";
import { math } from "../../../shared/utils/math";
import { type Vec2, v2 } from "../../../shared/utils/v2";
import { HideAndSeekSettings } from "./privateLobbyMiniGames";

export function canConvertHider(secondsRemaining: number): boolean {
    return secondsRemaining > HideAndSeekSettings.conversionCutoffSeconds;
}

export function propHuntSpeedMultiplier(
    seeker: boolean,
    zoneMode: GasMode,
    slowed: boolean,
): number {
    const rules = HideAndSeekSettings;
    return (
        (seeker
            ? rules.seekerSpeedMultiplier
            : slowed
              ? rules.nearMissSpeedMultiplier
              : 1) *
        (zoneMode === GasMode.Moving ? 1 : rules.stationaryZoneSpeedMultiplier)
    );
}

/** Test the traveled segment rather than just the new bullet position. */
export function isPropHuntNearMiss(pos: Vec2, start: Vec2, end: Vec2): boolean {
    const distanceSq = v2.eq(start, end)
        ? v2.lengthSqr(v2.sub(pos, start))
        : math.distToSegmentSq(pos, start, end);
    return distanceSq <= HideAndSeekSettings.nearMissRadius ** 2;
}
