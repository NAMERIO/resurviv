import { type SQL, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { db } from "../db";

export type Database = typeof db;
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export function fail(message: string, status: 400 | 403 | 404 | 409 = 409): never {
    throw new HTTPException(status, { message });
}
export async function rows<T>(tx: Tx, statement: SQL): Promise<T[]> {
    // Drizzle's raw node-postgres queries deliver timestamptz as strings.
    // Normalize by column type, never by name or guessing from user content.
    const result = await tx.execute(statement);
    for (const field of result.fields) {
        if (field.dataTypeID !== 1184) continue;
        for (const row of result.rows) {
            const value = row[field.name];
            if (typeof value === "string") row[field.name] = new Date(value);
        }
    }
    return result.rows as T[];
}
export async function lockWrites(tx: Tx) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(874231,1)`);
    return (await rows<{ at: Date }>(tx, sql`SELECT clock_timestamp() as at`))[0].at;
}
export function readSnapshot<T>(db: Database, run: (tx: Tx) => Promise<T>) {
    return db.transaction(run, {
        isolationLevel: "repeatable read",
        accessMode: "read only",
    });
}
