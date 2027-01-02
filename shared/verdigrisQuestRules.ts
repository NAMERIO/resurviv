/** Pure rules for the six-stage Verdigris Mecha questline.
 * No I/O; the caller supplies verified, eligible public match statistics.
 */
export const VerdigrisOutfit = "outfitVerdigrisMecha";
export const VerdigrisFinalStage = 6;
export const VerdigrisQuestRules = {
    1: {
        title: "Salvage",
        description: "Destroy 500 crates",
        target: 500,
        unit: "crates",
    },
    2: {
        title: "Endurance",
        description: "Survive 120 minutes cumulatively",
        target: 7200,
        unit: "seconds",
    },
    3: {
        title: "Detonation",
        description: "Get 25 grenade eliminations",
        target: 25,
        unit: "eliminations",
    },
    4: {
        title: "Overdrive",
        description: "Deal 10,000 damage within 10 consecutive matches",
        target: 10000,
        unit: "damage",
    },
    5: {
        title: "Perfection",
        description: "Get 10+ eliminations in 5 consecutive matches",
        target: 5,
        unit: "matches",
    },
} as const;

export type VerdigrisStage = 1 | 2 | 3 | 4 | 5 | 6;
export type VerdigrisQuestState = {
    /** Highest unlocked stage. Only its immediately succeeding quest advances. */
    stage: VerdigrisStage;
    /** Progress of the active quest, not an aggregate across all stages. */
    progress: number;
    /** Recent eligible matches' damage; populated only during Overdrive. */
    damageWindow: number[];
};
export type VerdigrisMatchStats = {
    cratesDestroyed: number;
    survivalSeconds: number;
    grenadeEliminations: number;
    damageDealt: number;
    eliminations: number;
};

export const VerdigrisStyleId = (stage: VerdigrisStage) =>
    stage === 1 ? VerdigrisOutfit : `${VerdigrisOutfit}Stage${stage}`;
export function initialVerdigrisState(): VerdigrisQuestState {
    return { stage: 1, progress: 0, damageWindow: [] };
}
function count(value: number): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(value)))
        : 0;
}
export function activeVerdigrisQuest(state: VerdigrisQuestState) {
    if (state.stage === VerdigrisFinalStage) return undefined;
    return {
        ...VerdigrisQuestRules[state.stage],
        unlocksStage: state.stage + 1,
        progress: state.progress,
    };
}

/**
 * Call at most once per completed, eligible match, under the user's inventory
 * transaction/lock. An ineligible match must not be passed here.
 */
export function advanceVerdigrisQuest(
    previous: VerdigrisQuestState,
    match: VerdigrisMatchStats,
): { state: VerdigrisQuestState; unlockedStage?: VerdigrisStage } {
    if (previous.stage === VerdigrisFinalStage) return { state: previous };
    const rule = VerdigrisQuestRules[previous.stage];
    let progress = count(previous.progress);
    let damageWindow: number[] = [];
    switch (previous.stage) {
        case 1:
            progress += count(match.cratesDestroyed);
            break;
        case 2:
            progress += count(match.survivalSeconds);
            break;
        case 3:
            progress += count(match.grenadeEliminations);
            break;
        case 4:
            damageWindow = [
                ...previous.damageWindow.slice(-9).map(count),
                count(match.damageDealt),
            ];
            progress = damageWindow.reduce((a, b) => a + b, 0);
            break;
        case 5:
            progress = count(match.eliminations) >= 10 ? progress + 1 : 0;
            break;
    }
    if (progress >= rule.target) {
        const stage = (previous.stage + 1) as VerdigrisStage;
        // No surplus or same-match stats are carried into the next quest.
        return { state: { stage, progress: 0, damageWindow: [] }, unlockedStage: stage };
    }
    return { state: { stage: previous.stage, progress, damageWindow } };
}

export const verdigrisPass = "verdigris_lifetime";
export function verdigrisStageOwned(types: Set<string>): VerdigrisStage | undefined {
    if (!types.has(VerdigrisOutfit)) return;
    let stage: VerdigrisStage = 1;
    for (const next of [2, 3, 4, 5, 6] as const) {
        if (!types.has(VerdigrisStyleId(next))) break;
        stage = next;
    }
    return stage;
}

export function ownedQuestState(types: Set<string>, saved?: VerdigrisQuestState | null) {
    const stage = verdigrisStageOwned(types);
    if (!stage) return;
    return saved?.stage === stage ? saved : { ...initialVerdigrisState(), stage };
}
