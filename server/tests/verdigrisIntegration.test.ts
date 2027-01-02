import assert from "node:assert/strict";
import test from "node:test";
import { OutfitDefs } from "../../shared/defs/gameObjects/outfitDefs";
import { VerdigrisOutfit } from "../../shared/verdigrisQuestRules";
import { itemsTable } from "../src/api/db/schema";
import { updateVerdigris } from "../src/api/verdigris";

test("Verdigris retains swapped hands and does not change Ascendant", () => {
    const styles = Object.values(OutfitDefs).filter(
        (o) => o.progressive?.baseOutfit === VerdigrisOutfit,
    );
    assert.equal(styles.length, 6);
    for (const s of styles) {
        assert.match(s.skinImg.handSprite, /-r\.img$/);
        assert.match(s.skinImg.handSpriteR!, /-l\.img$/);
    }
    assert.equal(OutfitDefs.outfitAscendantStage5.progressive?.requiredKills, 1500);
});
test("public match pipeline, unrelated equipped outfit, retries, ownership and permanent unlocks", async () => {
    const inventory = [{ type: VerdigrisOutfit, user: "one", at: 100 }];
    let state: any;
    const tx = {
        select: () => ({
            from: (table: unknown) => ({
                where: () => (table === itemsTable ? [...inventory] : [{ state }]),
            }),
        }),
        insert: (table: unknown) => ({
            values: (v: any) => {
                if (table === itemsTable)
                    inventory.push({ type: v.type, user: v.userId, at: v.timeAcquired });
                return {
                    onConflictDoUpdate: () => {
                        state = v.questState;
                    },
                };
            },
        }),
    };
    let i = 0;
    async function save(changes: Record<string, unknown>, twice = false) {
        const row = {
            userId: "one",
            gameId: String(++i),
            matchStartedAt: 101,
            matchEndedAt: 102,
            verdigrisPublic: true,
            outfit: "outfitBase",
            kills: 0,
            timeAlive: 0,
            damageDealt: 0,
            ...changes,
        };
        await updateVerdigris(tx as never, (twice ? [row, row] : [row]) as never);
    }
    await save({ verdigrisPublic: false, verdigrisCrates: 500 });
    await save({ matchStartedAt: 90, verdigrisCrates: 500 });
    await save({ userId: "other", verdigrisCrates: 500 });
    assert.equal(state, undefined);
    await save({ verdigrisCrates: 250 }, true);
    assert.equal(state.progress, 250);
    await save({ verdigrisCrates: 250, timeAlive: 7200 });
    assert.equal(state.stage, 2);
    assert.equal(state.progress, 0);
    await save({ timeAlive: 7200 });
    await save({ weaponKills: { frag: 20, mirv: 5 }, kills: 25 });
    await save({ damageDealt: 10000 });
    await save({ kills: 10 });
    await save({ kills: 0 });
    assert.equal(state.progress, 0);
    for (let j = 0; j < 5; j++) await save({ kills: 10, rank: 3 });
    assert.equal(state.stage, 6);
    await save({ kills: 12 });
    assert.equal(inventory.length, 6);
});
