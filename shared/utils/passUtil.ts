import { PassDefs } from "../defs/gameObjects/passDefs";

const passMaxLevel = 100;

export const passUtil = {
    getPassMaxLevel: function () {
        return passMaxLevel;
    },
    getPassLevelXp: function (passType: string, level: number) {
        const passDef = PassDefs[passType];
        const levelIdx = level - 1;
        if (levelIdx < passDef.xp.length) {
            return passDef.xp[levelIdx];
        }
        return passDef.xp[passDef.xp.length - 1];
    },
    getPassLevelAndXp: function (passType: string, passXp: number) {
        let xp = passXp;
        let level = 1;
        while (level < passMaxLevel) {
            const levelXp = passUtil.getPassLevelXp(passType, level);
            if (xp < levelXp) {
                break;
            }
            xp -= levelXp;
            level++;
        }
        return {
            level,
            xp,
            nextLevelXp: passUtil.getPassLevelXp(passType, level),
        };
    },
    getPassOverflowProgress: function (passType: string, level: number, xp: number) {
        const reward = PassDefs[passType]?.overflowReward;
        if (!reward || reward.xp <= 0 || level < passMaxLevel) {
            return null;
        }
        return {
            xp: xp % reward.xp,
            targetXp: reward.xp,
            gp: reward.gp,
            completed: Math.floor(xp / reward.xp),
        };
    },
    getPassOverflowGp: function (
        passType: string,
        oldTotalXp: number,
        newTotalXp: number,
    ) {
        const reward = PassDefs[passType]?.overflowReward;
        if (!reward) return 0;
        const getCompleted = (totalXp: number) => {
            const { level, xp } = passUtil.getPassLevelAndXp(passType, totalXp);
            return passUtil.getPassOverflowProgress(passType, level, xp)?.completed ?? 0;
        };
        return (
            Math.max(0, getCompleted(newTotalXp) - getCompleted(oldTotalXp)) * reward.gp
        );
    },
    timeUntilQuestRefresh: function (timeAcquired: number) {
        const interval = 5 * 60 * 60 * 1000;
        const offset = 25200000;
        return (
            Math.floor((timeAcquired - offset + interval - 1) / interval) * interval +
            offset -
            Date.now()
        );
    },
    getNextQuestRefreshAt(timeAcquired: number) {
        return timeAcquired + this.timeUntilQuestRefresh(timeAcquired);
    },
};
