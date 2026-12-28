import { sql } from "drizzle-orm";
import { fail, rows, type Tx } from "./store";

type Player = { id: string; slug: string; banned: boolean };

export async function resolvePlayers(tx: Tx, slugs: string[]) {
    const found = await rows<Player>(
        tx,
        sql`SELECT id,slug,banned FROM users WHERE slug IN (SELECT jsonb_array_elements_text(${JSON.stringify(slugs)}::jsonb)) ORDER BY id FOR SHARE`,
    );
    const bySlug = new Map(found.map((u) => [u.slug, u]));
    for (const slug of slugs) {
        const user = bySlug.get(slug);
        if (!user) fail(`Account "${slug}" does not exist.`, 400);
        if (user.banned) fail(`Account "${slug}" is banned.`, 400);
    }
    return bySlug;
}
