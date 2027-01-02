import { GameObjectDefs } from "../../../shared/defs/gameObjectDefs";
import { type QuestDef, QuestDefs } from "../../../shared/defs/gameObjects/questDefs";
import { isSideQuestType } from "../../../shared/defs/gameObjects/sideQuestDefs";
import { MapObjectDefs } from "../../../shared/defs/mapObjectDefs";
import type { ObstacleDef } from "../../../shared/defs/mapObjectsTyping";
import { TeamModeToString } from "../../../shared/defs/types/misc";
import { type MapQuestEntry, MapQuestsMsg } from "../../../shared/net/net";
import type { Game } from "./game";
import type { Player } from "./objects/player";

export class QuestManager {
    player: Player;
    game: Game;

    quests: Array<{ id: string; delta: number; reset?: boolean }> = [];
    verdigrisCrates = 0;
    private gameOverFlushed = false;
    private mapFinalEntries?: MapQuestEntry[];

    constructor(player: Player) {
        this.player = player;
        this.game = player.game;
    }

    /**
     * When winningTeamId is not known yet it falls for the rank
     */
    private trackGameOverQuests(winningTeamId?: number) {
        if (this.gameOverFlushed) return;

        const aliveCount = this.game.modeManager.aliveCount();
        const teamRank =
            winningTeamId !== undefined && winningTeamId == this.player.teamId
                ? 1
                : aliveCount + 1;

        this.trackEvent("survived", { seconds: this.player.timeAlive });
        this.trackEvent("placement", {
            rank: teamRank,
            mode: TeamModeToString[this.game.teamMode],
        });

        if (teamRank !== 1) {
            for (const quest of this.quests) {
                if (isSideQuestType(quest.id) && quest.id === "side_quest_win_streak_3") {
                    quest.reset = true;
                }
            }
        }
    }

    /**
     * Progress for the big map's quest panel. Display only: never mutates or
     * flushes quest progress. Frozen once progress has been flushed.
     */
    mapSnapshot() {
        const msg = new MapQuestsMsg();
        msg.kills = this.player.kills;
        if (this.mapFinalEntries) {
            msg.entries = this.mapFinalEntries;
            return msg;
        }
        for (const quest of this.quests) {
            const def = QuestDefs[quest.id];
            if (!def) continue;
            // Survival is credited once by trackGameOverQuests at the end.
            const value =
                def.event === "survived" && !this.gameOverFlushed
                    ? this.player.timeAlive
                    : quest.delta;
            msg.entries.push({
                id: quest.id,
                delta: Math.round(value),
                reset: !!quest.reset,
            });
        }
        return msg;
    }

    flushProgress(winningTeamId?: number) {
        if (this.game.botDuel || !this.player.userId || this.gameOverFlushed) return;

        this.trackGameOverQuests(winningTeamId);

        this.gameOverFlushed = true;
        this.mapFinalEntries = this.mapSnapshot().entries;

        const progress = this.quests
            .map((quest) => ({
                id: quest.id,
                delta: Math.round(quest.delta),
                reset: quest.reset,
            }))
            .filter((quest) => quest.delta > 0 || quest.reset);

        if (progress.length === 0) return;

        this.game.sendQuestProgress(this.player.userId, progress);
    }

    trackEvent<K extends keyof QuestEventPayloads>(
        payloadKey: K,
        payload: QuestEventPayloads[K],
    ): void {
        if (!this.player.userId) return;
        if (payloadKey === "destruction" && !this.game.arenaPrivate) {
            this.verdigrisCrates += questDelta(
                { type: "quest", event: "destruction", target: 500, xp: 0, where: { obstacleType: "crate" } },
                "destruction", payload as QuestEventPayloads["destruction"],
            );
        }
        for (const quest of this.quests) {
            const def = QuestDefs[quest.id];
            if (!def || def.event !== payloadKey) continue;

            const delta = questDelta(def, payloadKey, payload);
            if (delta <= 0) continue;

            quest.delta += delta;
        }
    }
}

export interface QuestEventPayloads {
    kill: { weaponType: string; buildingType: string };
    damage: { amount: number; weaponType: string };
    survived: { seconds: number };
    placement: { rank: number; mode: "solo" | "duo" | "squad" };
    streak_activated: {};
    item_used: { itemType: string };
    destruction: { objectType: string };
}

export function questDelta<E extends keyof QuestEventPayloads>(
    def: QuestDef,
    event: E,
    payload: QuestEventPayloads[E],
): number {
    if (def.event !== event) {
        return 0;
    }

    const where = def.where;
    let value = 0;

    switch (event) {
        case "kill": {
            const p = payload as QuestEventPayloads["kill"];
            if (where?.buildingType && p.buildingType !== where.buildingType) {
                return 0;
            }
            value = 1;
            break;
        }

        case "damage": {
            const p = payload as QuestEventPayloads["damage"];
            const weapDef = GameObjectDefs[p.weaponType];
            const ammo = weapDef?.type === "gun" ? weapDef.ammo : undefined;

            if (where?.ammo && ammo !== where.ammo) {
                return 0;
            }

            if (where?.weaponClass && weapDef?.type !== where.weaponClass) {
                return 0;
            }

            value = p.amount;
            break;
        }

        case "survived": {
            const p = payload as QuestEventPayloads["survived"];
            value = p.seconds;
            break;
        }

        case "placement": {
            const p = payload as QuestEventPayloads["placement"];

            if (where?.mode && p.mode !== where.mode) {
                return 0;
            }

            if (where?.maxRank !== undefined && p.rank > where.maxRank) {
                return 0;
            }

            value = 1;
            break;
        }

        case "streak_activated": {
            value = 1;
            break;
        }

        case "item_used": {
            const p = payload as QuestEventPayloads["item_used"];
            const itemDef = GameObjectDefs[p.itemType];

            if (where?.itemType && p.itemType !== where.itemType) {
                return 0;
            }

            if (where?.itemClass && itemDef?.type !== where.itemClass) {
                return 0;
            }

            value = 1;
            break;
        }

        case "destruction": {
            const p = payload as QuestEventPayloads["destruction"];
            const obstacleType = where?.obstacleType;

            if (!obstacleType) {
                return 0;
            }

            const objectDef = MapObjectDefs[p.objectType] as ObstacleDef | undefined;
            if (objectDef?.obstacleType) {
                value = objectDef.obstacleType === obstacleType ? 1 : 0;
                break;
            }

            value = p.objectType.startsWith(obstacleType) ? 1 : 0;
            break;
        }
    }

    if (value <= 0) {
        return 0;
    }

    return value;
}
