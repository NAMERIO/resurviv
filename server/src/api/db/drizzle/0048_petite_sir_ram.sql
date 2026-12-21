ALTER TABLE "auction_listing" ADD COLUMN "progressive_styles" jsonb;--> statement-breakpoint
ALTER TABLE "auction_listing" ADD COLUMN "progressive_kills" integer;--> statement-breakpoint
ALTER TABLE "market_listing" ADD COLUMN "progressive_styles" jsonb;--> statement-breakpoint
ALTER TABLE "market_listing" ADD COLUMN "progressive_kills" integer;