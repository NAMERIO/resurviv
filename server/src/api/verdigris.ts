import { and, eq, inArray } from "drizzle-orm";
import {
    advanceVerdigrisQuest,
    ownedQuestState,
    VerdigrisOutfit,
    VerdigrisStyleId,
    verdigrisPass,
} from "../../../shared/verdigrisQuestRules";
import type { SaveGameBody } from "../utils/types";
import type { db } from "./db";
import { itemsTable, progressiveOutfitProgressTable as progress } from "./db/schema";

// Called by save_game inside its game-ID and inventory locks, after duplicate checks.
export async function updateVerdigris(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    matches: SaveGameBody["matchData"],
) {
    const users = [...new Set(matches.flatMap((m) => (m.userId ? [m.userId] : [])))];
    if (!users.length) return;
    const styles = ([1, 2, 3, 4, 5, 6] as const).map(VerdigrisStyleId);
    const inventory = await tx
        .select({
            user: itemsTable.userId,
            type: itemsTable.type,
            at: itemsTable.timeAcquired,
        })
        .from(itemsTable)
        .where(and(inArray(itemsTable.userId, users), inArray(itemsTable.type, styles)));
    const seen = new Set<string>();
    for (const m of [...matches].sort(
        (a, b) => (a.matchEndedAt ?? 0) - (b.matchEndedAt ?? 0),
    )) {
        const { userId, matchStartedAt: start, matchEndedAt: end } = m;
        if (
            !userId ||
            m.verdigrisPublic !== true ||
            !start ||
            !end ||
            !Number.isFinite(start) ||
            !Number.isFinite(end) ||
            start > end ||
            end > Date.now() ||
            !Number.isSafeInteger(m.kills) ||
            m.kills < 0
        )
            continue;
        const key = JSON.stringify([userId, m.gameId]);
        if (seen.has(key)) continue;
        seen.add(key);
        const owned = inventory.filter((i) => i.user === userId);
        if (!owned.some((i) => i.type === VerdigrisOutfit && i.at <= start)) continue;
        const types = new Set(owned.map((i) => i.type));
        if (styles.every((id) => types.has(id))) continue;
        const [saved] = await tx
            .select({ state: progress.questState })
            .from(progress)
            .where(
                and(
                    eq(progress.userId, userId),
                    eq(progress.baseOutfit, VerdigrisOutfit),
                    eq(progress.passType, verdigrisPass),
                ),
            );
        const previous = ownedQuestState(types, saved?.state);
        if (!previous || previous.stage === 6) continue;
        const result = advanceVerdigrisQuest(previous, {
            cratesDestroyed: m.verdigrisCrates ?? 0,
            survivalSeconds: m.timeAlive,
            grenadeEliminations: [
                "frag",
                "mirv",
                "mirv_mini",
                "skitternade",
                "poison_gas",
                "smoke",
                "flashbang",
            ].reduce((sum, key) => sum + (m.weaponKills?.[key] ?? 0), 0),
            damageDealt: m.damageDealt,
            eliminations: m.kills,
        });
        if (result.unlockedStage) {
            const type = VerdigrisStyleId(result.unlockedStage);
            if (!types.has(type)) {
                const at = Date.now();
                await tx.insert(itemsTable).values({
                    userId,
                    type,
                    source: "verdigris_progressive",
                    timeAcquired: at,
                });
                inventory.push({ user: userId, type, at });
            }
        }
        await tx
            .insert(progress)
            .values({
                userId,
                baseOutfit: VerdigrisOutfit,
                passType: verdigrisPass,
                kills: 0,
                questState: result.state,
            })
            .onConflictDoUpdate({
                target: [progress.userId, progress.baseOutfit, progress.passType],
                set: { questState: result.state, updatedAt: new Date() },
            });
    }
}
