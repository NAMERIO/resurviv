import { strict as assert } from "node:assert";
import {
    getWeeklyMeleeOffer,
    getWeeklyMeleeStock,
    getWeeklyRotation,
} from "../../../shared/utils/weeklyVault";

const hour = 3600000;
const week = 168 * hour;
function offer(at: number) {
    const result = getWeeklyMeleeOffer(at);
    assert(result);
    return result;
}

for (const start of [Date.UTC(2026, 11, 20, 8), Date.UTC(2027, 6, 4, 8)]) {
    const first = offer(start);
    assert.equal(first.startsAt, start);
    assert.equal(first.totalStock, 6);
    assert.equal(first.refreshesAt, start + week);
    assert.equal(
        first.id,
        getWeeklyRotation(start + 16 * hour).id + "-" + first.itemType,
    );
    assert.notEqual(offer(start - 1).id, first.id);
    assert.notEqual(offer(start + week).id, first.id);
    for (const [delta, batch] of [
        [0, 1],
        [8 * hour - 1, 1],
        [8 * hour, 2],
        [16 * hour - 1, 2],
        [16 * hour, 3],
        [week - 1, 3],
    ] as const) {
        const current = offer(start + delta);
        assert.equal(current.id, first.id);
        assert.equal(current.itemType, first.itemType);
        assert.equal(current.price, first.price);
        assert.equal(current.batch, batch);
        assert.equal(current.releasedStock, batch * 2);
        assert.equal(current.nextBatchAt, batch === 3 ? null : start + batch * 8 * hour);
        for (let sold = 0; sold <= 7; sold++) {
            assert.deepEqual(getWeeklyMeleeStock(current, sold), {
                remainingStock: Math.max(0, batch * 2 - sold),
                remainingThisWeek: Math.max(0, 6 - sold),
            });
        }
    }
}
console.log("Vault release boundaries, stock, carryover and weekly rollover passed.");
