ALTER TABLE "clans" ADD COLUMN IF NOT EXISTS "archived_season" integer;--> statement-breakpoint
ALTER TABLE "clans" DROP CONSTRAINT IF EXISTS "clans_name_unique";--> statement-breakpoint
ALTER TABLE "clans" DROP CONSTRAINT IF EXISTS "clans_slug_unique";--> statement-breakpoint
ALTER TABLE "clans" DROP CONSTRAINT IF EXISTS "clans_name_key";--> statement-breakpoint
ALTER TABLE "clans" DROP CONSTRAINT IF EXISTS "clans_slug_key";--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "clans_active_name" ON "clans" USING btree ("name") WHERE "clans"."archived_season" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "clans_active_slug" ON "clans" USING btree ("slug") WHERE "clans"."archived_season" IS NULL;
