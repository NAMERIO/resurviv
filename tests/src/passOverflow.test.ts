import { expect, test } from "vitest";
import { PassDefs } from "../../shared/defs/gameObjects/passDefs";
import { passUtil } from "../../shared/utils/passUtil";

const passType = "pass_survivr5";

function getMaxLevelTotalXp() {
    let totalXp = 0;
    for (let level = 1; level < passUtil.getPassMaxLevel(); level++) {
        totalXp += passUtil.getPassLevelXp(passType, level);
    }
    return totalXp;
}

test("overflow progress only starts at max level", () => {
    const maxTotalXp = getMaxLevelTotalXp();
    const below = passUtil.getPassLevelAndXp(passType, maxTotalXp - 1);
    expect(passUtil.getPassOverflowProgress(passType, below.level, below.xp)).toBeNull();

    const reward = PassDefs[passType].overflowReward!;
    const above = passUtil.getPassLevelAndXp(passType, maxTotalXp + reward.xp + 10);
    expect(above.level).toBe(passUtil.getPassMaxLevel());
    expect(passUtil.getPassOverflowProgress(passType, above.level, above.xp)).toEqual({
        xp: 10,
        targetXp: reward.xp,
        gp: reward.gp,
        completed: 1,
    });
});

test("overflow gp is paid once per completed bar", () => {
    const maxTotalXp = getMaxLevelTotalXp();
    const reward = PassDefs[passType].overflowReward!;

    expect(passUtil.getPassOverflowGp(passType, 0, maxTotalXp)).toBe(0);
    expect(
        passUtil.getPassOverflowGp(passType, maxTotalXp, maxTotalXp + reward.xp - 1),
    ).toBe(0);
    expect(
        passUtil.getPassOverflowGp(
            passType,
            maxTotalXp + reward.xp - 1,
            maxTotalXp + reward.xp,
        ),
    ).toBe(reward.gp);
    expect(
        passUtil.getPassOverflowGp(passType, maxTotalXp - 50, maxTotalXp + reward.xp * 3),
    ).toBe(reward.gp * 3);
    expect(
        passUtil.getPassOverflowGp(
            passType,
            maxTotalXp + reward.xp * 2 + 5,
            maxTotalXp + reward.xp * 2 + 20,
        ),
    ).toBe(0);
});

test("passes without an overflow reward never pay overflow gp", () => {
    expect(passUtil.getPassOverflowGp("pass_survivr4", 0, 10_000_000)).toBe(0);
});
