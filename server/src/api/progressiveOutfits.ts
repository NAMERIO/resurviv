import { lockProgressiveInventory } from "./progressiveMarketplace";
import { and, eq, sql } from "drizzle-orm";
import { OutfitDefs } from "../../../shared/defs/gameObjects/outfitDefs";
import { CurrentPassType as passType } from "../../../shared/defs/gameObjects/passDefs";
import { Config } from "../config";
import type { SaveGameBody } from "../utils/types";
import type { db } from "./db";
import { itemsTable, progressiveOutfitProgressTable } from "./db/schema";

export async function updateProgressiveOutfits(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    matchData: SaveGameBody["matchData"],
) {
    const seasonEnd = Config.battlePassEndDate
        ? Date.parse(Config.battlePassEndDate)
        : Infinity;

    const styles = Object.entries(OutfitDefs).filter(
        ([, def]) => def.progressive?.passType === passType,
    );

    const bases = styles.filter(
        ([, def]) => def.progressive?.stage === 1,
    );

    if (!bases.length) return;

    const userIds = [...new Set(
        matchData.flatMap((data) =>
            data.userId ? [data.userId] : [],
        ),
    )].sort();

    for (const userId of userIds) {
        await lockProgressiveInventory(tx, userId);
    }

    for (const data of matchData) {
        const { userId, matchStartedAt, matchEndedAt } = data;

        if (
            !userId ||
            !Number.isInteger(data.kills) ||
            data.kills <= 0 ||
            !matchStartedAt ||
            !matchEndedAt ||
            !Number.isFinite(matchStartedAt) ||
            !Number.isFinite(matchEndedAt) ||
            matchStartedAt > matchEndedAt ||
            matchEndedAt > Date.now() ||
            !(matchEndedAt < seasonEnd)
        ) {
            continue;
        }

        const ownedItems = await tx
            .select({
                type: itemsTable.type,
                timeAcquired: itemsTable.timeAcquired,
            })
            .from(itemsTable)
            .where(eq(itemsTable.userId, userId));

        const ownedTypes = new Set(
            ownedItems.map((item) => item.type),
        );

        for (const [baseOutfit] of bases) {
            const ownsBase = ownedItems.some(
                (item) =>
                    item.type === baseOutfit &&
                    item.timeAcquired <= matchStartedAt,
            );

            if (!ownsBase) continue;

            const family = styles.filter(
                ([, def]) =>
                    def.progressive?.baseOutfit === baseOutfit,
            );

            const maxKills = Math.max(
                ...family.map(
                    ([, def]) => def.progressive!.requiredKills,
                ),
            );

            const [progress] = await tx
                .insert(progressiveOutfitProgressTable)
                .values({
                    userId,
                    baseOutfit,
                    passType,
                    kills: Math.min(data.kills, maxKills),
                })
                .onConflictDoUpdate({
                    target: [
                        progressiveOutfitProgressTable.userId,
                        progressiveOutfitProgressTable.baseOutfit,
                        progressiveOutfitProgressTable.passType,
                    ],
                    set: {
                        kills: sql`LEAST(
                            ${maxKills},
                            ${progressiveOutfitProgressTable.kills}
                            + ${data.kills}
                        )`,
                        updatedAt: new Date(),
                    },
                })
                .returning({
                    kills: progressiveOutfitProgressTable.kills,
                });

            if (!progress) continue;

            for (const [styleType, def] of family) {
                if (
                    ownedTypes.has(styleType) ||
                    def.progressive!.stage === 1 ||
                    progress.kills < def.progressive!.requiredKills
                ) {
                    continue;
                }

                const [existing] = await tx
                    .select({ id: itemsTable.id })
                    .from(itemsTable)
                    .where(
                        and(
                            eq(itemsTable.userId, userId),
                            eq(itemsTable.type, styleType),
                        ),
                    )
                    .limit(1);

                if (existing) continue;

                await tx.insert(itemsTable).values({
                    userId,
                    type: styleType,
                    source: `${passType}_progressive`,
                    timeAcquired: Date.now(),
                });

                ownedTypes.add(styleType);
            }
        }
    }
}
