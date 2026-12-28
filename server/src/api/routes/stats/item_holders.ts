import { and, asc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { GameObjectDefs } from "../../../../../shared/defs/gameObjectDefs";
import { UnlockDefs } from "../../../../../shared/defs/gameObjects/unlockDefs";
import {
    type ItemHoldersResponse,
    zItemHoldersRequest,
} from "../../../../../shared/types/stats";
import type { Context } from "../..";
import { databaseEnabledMiddleware, rateLimitMiddleware } from "../../auth/middleware";
import { db } from "../../db";
import { itemsTable, usersTable } from "../../db/schema";

const OwnableTypes = new Set([
    "outfit",
    "melee",
    "gun_skin",
    "emote",
    "crosshair",
    "death_effect",
    "heal_effect",
    "boost_effect",
]);

export const itemHoldersRouter = new Hono<Context>();

/**
 * Public list of the accounts that own a cosmetic, earliest owner first.
 * Used by the wiki, which is hosted on another origin.
 */
itemHoldersRouter.get(
    "/:type",
    databaseEnabledMiddleware,
    rateLimitMiddleware(60, 60 * 1000),
    async (c) => {
        const type = c.req.param("type") ?? "";
        if (
            !Object.hasOwn(GameObjectDefs, type) ||
            !OwnableTypes.has(GameObjectDefs[type].type)
        ) {
            return c.json({ error: "Unknown item" }, 404);
        }

        const query = zItemHoldersRequest.safeParse(c.req.query());
        if (!query.success) {
            return c.json({ error: "Invalid params" }, 400);
        }
        const { offset, count } = query.data;

        c.header("Cache-Control", "public, max-age=60, stale-while-revalidate=300");

        // Default items belong to everyone and are never stored in the items table.
        if (UnlockDefs.unlock_default.unlocks.includes(type)) {
            return c.json<ItemHoldersResponse>(
                { type, everyone: true, total: 0, holders: [] },
                200,
            );
        }

        const ownedByVisibleUser = and(
            eq(itemsTable.type, type),
            eq(usersTable.banned, false),
        );
        const firstAcquired = sql<number>`min(${itemsTable.timeAcquired})`.mapWith(
            Number,
        );

        const [holders, [{ total }]] = await Promise.all([
            db
                .select({
                    slug: usersTable.slug,
                    username: usersTable.username,
                    count: sql<number>`count(*)`.mapWith(Number),
                    timeAcquired: firstAcquired,
                })
                .from(itemsTable)
                .innerJoin(usersTable, eq(usersTable.id, itemsTable.userId))
                .where(ownedByVisibleUser)
                .groupBy(usersTable.id, usersTable.slug, usersTable.username)
                .orderBy(asc(firstAcquired), asc(usersTable.id))
                .limit(count)
                .offset(offset),
            db
                .select({
                    total: sql<number>`count(distinct ${itemsTable.userId})`.mapWith(
                        Number,
                    ),
                })
                .from(itemsTable)
                .innerJoin(usersTable, eq(usersTable.id, itemsTable.userId))
                .where(ownedByVisibleUser),
        ]);

        return c.json<ItemHoldersResponse>(
            { type, everyone: false, total, holders },
            200,
        );
    },
);
