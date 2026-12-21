CREATE TABLE "progressive_outfit_progress" (
    "user_id" text NOT NULL,
    "base_outfit" text NOT NULL,
    "pass_type" text NOT NULL,
    "kills" integer DEFAULT 0 NOT NULL,
    "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "progressive_outfit_progress_user_id_base_outfit_pass_type_pk"
        PRIMARY KEY ("user_id", "base_outfit", "pass_type"),
    CONSTRAINT "progressive_outfit_kills_check"
        CHECK ("kills" >= 0)
);
--> statement-breakpoint
ALTER TABLE "progressive_outfit_progress"
    ADD CONSTRAINT "progressive_outfit_progress_user_id_users_id_fk"
    FOREIGN KEY ("user_id")
    REFERENCES "public"."users"("id")
    ON DELETE cascade
    ON UPDATE cascade;