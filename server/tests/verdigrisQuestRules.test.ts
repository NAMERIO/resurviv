import assert from "node:assert/strict";
import test from "node:test";
import type {
    VerdigrisMatchStats,
    VerdigrisQuestState,
} from "../../shared/verdigrisQuestRules.ts";
import {
    activeVerdigrisQuest,
    advanceVerdigrisQuest,
    initialVerdigrisState,
    VerdigrisStyleId,
} from "../../shared/verdigrisQuestRules.ts";

const empty: VerdigrisMatchStats = {
    cratesDestroyed: 0,
    survivalSeconds: 0,
    grenadeEliminations: 0,
    damageDealt: 0,
    eliminations: 0,
};
const match = (x: Partial<VerdigrisMatchStats>) => ({ ...empty, ...x });
test("only the next quest is active and completing it does not pre-complete future stages", () => {
    let current = initialVerdigrisState();
    assert.equal(activeVerdigrisQuest(current)?.title, "Salvage");
    const everything = match({
        cratesDestroyed: 1000,
        survivalSeconds: 10000,
        grenadeEliminations: 100,
        damageDealt: 20000,
        eliminations: 30,
    });
    const result = advanceVerdigrisQuest(current, everything);
    assert.equal(result.unlockedStage, 2);
    assert.deepEqual(result.state, { stage: 2, progress: 0, damageWindow: [] });
    current = advanceVerdigrisQuest(result.state, everything).state;
    assert.deepEqual(current, { stage: 3, progress: 0, damageWindow: [] });
});
test("crates and survival accumulate to exact thresholds; unrelated stats ignored", () => {
    let s = advanceVerdigrisQuest(
        initialVerdigrisState(),
        match({ cratesDestroyed: 499, survivalSeconds: 9000 }),
    ).state;
    assert.equal(s.progress, 499);
    s = advanceVerdigrisQuest(s, match({ cratesDestroyed: 1 })).state;
    assert.deepEqual(s, { stage: 2, progress: 0, damageWindow: [] });
    s = advanceVerdigrisQuest(s, match({ survivalSeconds: 7199 })).state;
    assert.equal(s.progress, 7199);
    assert.equal(
        advanceVerdigrisQuest(s, match({ survivalSeconds: 1 })).unlockedStage,
        3,
    );
});
test("grenade-only kills count toward Detonation", () => {
    let s: VerdigrisQuestState = { stage: 3, progress: 24, damageWindow: [] };
    s = advanceVerdigrisQuest(s, match({ eliminations: 100 })).state;
    assert.equal(s.progress, 24);
    assert.equal(
        advanceVerdigrisQuest(s, match({ grenadeEliminations: 1 })).unlockedStage,
        4,
    );
});
test("Overdrive is a rolling ten-match window and drops old results even after zero damage", () => {
    let s: VerdigrisQuestState = { stage: 4, progress: 0, damageWindow: [] };
    s = advanceVerdigrisQuest(s, match({ damageDealt: 5000 })).state;
    for (let i = 0; i < 9; i++)
        s = advanceVerdigrisQuest(s, match({ damageDealt: 100 })).state;
    assert.equal(s.progress, 5900);
    assert.equal(s.damageWindow.length, 10);
    s = advanceVerdigrisQuest(s, match({ damageDealt: 0 })).state;
    assert.equal(s.progress, 900);
    assert.equal(s.damageWindow.length, 10);
    assert.equal(s.damageWindow.at(-1), 0);
    assert.equal(advanceVerdigrisQuest(s, match({ damageDealt: 9200 })).unlockedStage, 5);
});
test("Overdrive may complete in fewer than ten matches", () => {
    assert.equal(
        advanceVerdigrisQuest(
            { stage: 4, progress: 0, damageWindow: [] },
            match({ damageDealt: 10000 }),
        ).unlockedStage,
        5,
    );
});
test("Perfection is 10+ eliminations per game, five in succession, and any failure resets it", () => {
    let s: VerdigrisQuestState = { stage: 5, progress: 0, damageWindow: [] };
    for (let i = 0; i < 4; i++)
        s = advanceVerdigrisQuest(s, match({ eliminations: 10 + i })).state;
    assert.equal(s.progress, 4);
    s = advanceVerdigrisQuest(s, match({ eliminations: 9 })).state;
    assert.equal(s.progress, 0);
    for (let i = 0; i < 4; i++)
        s = advanceVerdigrisQuest(s, match({ eliminations: 10 })).state;
    const last = advanceVerdigrisQuest(s, match({ eliminations: 20 }));
    assert.equal(last.unlockedStage, 6);
    assert.equal(activeVerdigrisQuest(last.state), undefined);
    assert.equal(VerdigrisStyleId(6), "outfitVerdigrisMechaStage6");
    assert.deepEqual(advanceVerdigrisQuest(last.state, match({ eliminations: 100 })), {
        state: last.state,
    });
});
test("invalid negative and non-finite stats are ignored; input immutable", () => {
    const s: VerdigrisQuestState = { stage: 4, progress: 100, damageWindow: [100] };
    const out = advanceVerdigrisQuest(s, match({ damageDealt: Infinity }));
    assert.equal(out.state.progress, 100);
    assert.deepEqual(s.damageWindow, [100]);
    assert.equal(
        advanceVerdigrisQuest(initialVerdigrisState(), match({ cratesDestroyed: -50 }))
            .state.progress,
        0,
    );
});

import {
    ownedQuestState,
    VerdigrisOutfit,
    verdigrisStageOwned,
} from "../../shared/verdigrisQuestRules.ts";

test("only contiguous owned stages qualify, including after full transfer", () => {
    const types = new Set<string>();
    assert.equal(ownedQuestState(types), undefined);
    types.add(VerdigrisOutfit);
    types.add(VerdigrisStyleId(6));
    assert.equal(verdigrisStageOwned(types), 1);
    for (const n of [2, 3, 4, 5] as const) types.add(VerdigrisStyleId(n));
    assert.equal(ownedQuestState(types)?.stage, 6);
    assert.equal(activeVerdigrisQuest(ownedQuestState(types)!), undefined);
});
