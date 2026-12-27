-- All 0050 DDL runs as a single statement, in the selected schema.
-- Use the ranked migration runner for backup, historical replay and activation.
DO $ranked$
BEGIN
    PERFORM pg_advisory_xact_lock(874231, 1);
    IF to_regclass('mmr_import') IS NOT NULL THEN
        IF to_regclass('ranked_rewards') IS NULL OR to_regclass('mmr_players') IS NULL
           OR to_regclass('ranked_archives') IS NULL THEN
            RAISE EXCEPTION 'Incomplete or conflicting Ranked schema';
        END IF;
        RETURN;
    END IF;
CREATE TABLE "mmr_changes" (
	"event_id" bigint NOT NULL,
	"user_id" text NOT NULL,
	"before_rating" double precision NOT NULL,
	"after_rating" double precision NOT NULL,
	"direct" boolean NOT NULL,
	CONSTRAINT "mmr_changes_event_id_user_id_pk" PRIMARY KEY("event_id","user_id")
);

CREATE TABLE "mmr_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"action" text NOT NULL,
	"match_id" uuid,
	"actor" text NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

CREATE TABLE "mmr_excluded" (
	"match_id" uuid PRIMARY KEY NOT NULL,
	"reason" text NOT NULL
);

CREATE TABLE "mmr_import" (
	"id" integer PRIMARY KEY NOT NULL,
	"summary" jsonb NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mmr_one_import" CHECK ("mmr_import"."id"=1)
);

CREATE TABLE "mmr_players" (
	"user_id" text PRIMARY KEY NOT NULL,
	"rating" double precision DEFAULT 750 NOT NULL,
	"games" integer DEFAULT 0 NOT NULL,
	"stats" jsonb NOT NULL,
	"last_ranked_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mmr_rating" CHECK ("mmr_players"."rating" >= 0 AND "mmr_players"."rating" < 'Infinity'::float8),
	CONSTRAINT "mmr_games" CHECK ("mmr_players"."games" >= 0)
);

CREATE TABLE "mmr_review" (
	"match_id" uuid PRIMARY KEY NOT NULL,
	"reason" text NOT NULL
);

CREATE TABLE "ranked_archives" (
	"season_id" integer PRIMARY KEY NOT NULL,
	"standings" jsonb NOT NULL,
	"archived_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

CREATE TABLE "ranked_players" (
	"season_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"games" integer NOT NULL,
	"last_ranked_at" timestamp with time zone NOT NULL,
	"stats" jsonb NOT NULL,
	CONSTRAINT "ranked_players_season_id_user_id_pk" PRIMARY KEY("season_id","user_id"),
	CONSTRAINT "ranked_games_positive" CHECK ("ranked_players"."games">0)
);

CREATE TABLE "ranked_reward_runs" (
	"season_id" integer NOT NULL,
	"kind" text NOT NULL,
	"period" text NOT NULL,
	"cutoff" timestamp with time zone NOT NULL,
	"processed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "ranked_reward_runs_season_id_kind_period_pk" PRIMARY KEY("season_id","kind","period"),
	CONSTRAINT "ranked_period" CHECK (("ranked_reward_runs"."kind"='final' AND "ranked_reward_runs"."period"='final') OR ("ranked_reward_runs"."kind"='daily' AND "ranked_reward_runs"."period"<>'final'))
);

CREATE TABLE "ranked_rewards" (
	"season_id" integer NOT NULL,
	"kind" text NOT NULL,
	"period" text NOT NULL,
	"user_id" text NOT NULL,
	"place" integer NOT NULL,
	"gp" integer NOT NULL,
	"rating" double precision NOT NULL,
	"games" integer NOT NULL,
	"last_ranked_at" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "ranked_rewards_season_id_kind_period_place_pk" PRIMARY KEY("season_id","kind","period","place"),
	CONSTRAINT "ranked_place" CHECK ("ranked_rewards"."place" BETWEEN 1 AND 3),
	CONSTRAINT "ranked_positive" CHECK ("ranked_rewards"."gp">0)
);

CREATE TABLE "ranked_rounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"teams" jsonb NOT NULL,
	"team_totals" jsonb NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"cancellation" text,
	"match_id" uuid,
	CONSTRAINT "ranked_rounds_match_id_unique" UNIQUE("match_id")
);

CREATE TABLE "ranked_seats" (
	"user_id" text PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"offline" boolean DEFAULT false NOT NULL,
	"joined_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

CREATE TABLE "ranked_session_events" (
	"request_id" text PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"actor" text NOT NULL,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

CREATE TABLE "ranked_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_id" integer NOT NULL,
	"name" text NOT NULL,
	"host" text NOT NULL,
	"size" integer NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "ranked_size" CHECK ("ranked_sessions"."size" BETWEEN 1 AND 4)
);

ALTER TABLE "competitive_matches" ADD COLUMN "kind" text DEFAULT 'legacy' NOT NULL;
ALTER TABLE "competitive_matches" ADD COLUMN "played_at" timestamp with time zone;
ALTER TABLE "competitive_matches" ADD COLUMN "replaces_id" uuid;
ALTER TABLE "competitive_seasons" ADD COLUMN "mode" text DEFAULT 'legacy' NOT NULL;
ALTER TABLE "competitive_seasons" ADD COLUMN "ended_at" timestamp with time zone;
ALTER TABLE "competitive_seasons" ADD COLUMN "transition_id" text;
ALTER TABLE "competitive_seasons" ADD COLUMN "opened_by" text;
ALTER TABLE "mmr_changes" ADD CONSTRAINT "mmr_changes_event_id_mmr_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "mmr_events"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "mmr_events" ADD CONSTRAINT "mmr_events_match_id_competitive_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "competitive_matches"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "mmr_excluded" ADD CONSTRAINT "mmr_excluded_match_id_competitive_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "competitive_matches"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "mmr_review" ADD CONSTRAINT "mmr_review_match_id_competitive_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "competitive_matches"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "ranked_archives" ADD CONSTRAINT "ranked_archives_season_id_competitive_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "competitive_seasons"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "ranked_players" ADD CONSTRAINT "ranked_players_season_id_competitive_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "competitive_seasons"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "ranked_reward_runs" ADD CONSTRAINT "ranked_reward_runs_season_id_competitive_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "competitive_seasons"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "ranked_rewards" ADD CONSTRAINT "ranked_reward_run_fk" FOREIGN KEY ("season_id","kind","period") REFERENCES "ranked_reward_runs"("season_id","kind","period") ON DELETE no action ON UPDATE no action;
ALTER TABLE "ranked_rounds" ADD CONSTRAINT "ranked_rounds_session_id_ranked_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "ranked_sessions"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "ranked_rounds" ADD CONSTRAINT "ranked_rounds_match_id_competitive_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "competitive_matches"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "ranked_seats" ADD CONSTRAINT "ranked_seats_session_id_ranked_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "ranked_sessions"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "ranked_session_events" ADD CONSTRAINT "ranked_session_events_session_id_ranked_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "ranked_sessions"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "ranked_sessions" ADD CONSTRAINT "ranked_sessions_season_id_competitive_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "competitive_seasons"("id") ON DELETE no action ON UPDATE no action;
CREATE INDEX "mmr_change_history" ON "mmr_changes" USING btree ("user_id","event_id" DESC NULLS LAST);
CREATE UNIQUE INDEX "mmr_initial_replay" ON "mmr_events" USING btree ("action") WHERE "mmr_events"."action" = 'import';
CREATE INDEX "ranked_activity" ON "ranked_players" USING btree ("season_id","last_ranked_at");
CREATE UNIQUE INDEX "ranked_paid_player" ON "ranked_rewards" USING btree ("season_id","kind","period","user_id");
CREATE INDEX "ranked_reward_history" ON "ranked_rewards" USING btree ("user_id","paid_at");
CREATE UNIQUE INDEX "ranked_live_round" ON "ranked_rounds" USING btree ("session_id") WHERE "ranked_rounds"."finished_at" IS NULL;
CREATE INDEX "ranked_session_seats" ON "ranked_seats" USING btree ("session_id");
CREATE INDEX "competitive_accepted_history" ON "competitive_matches" USING btree ("played_on","id") WHERE "competitive_matches"."voided_at" IS NULL AND "competitive_matches"."season_id">0;
CREATE UNIQUE INDEX "competitive_one_active" ON "competitive_seasons" USING btree ((1)) WHERE "competitive_seasons"."mode"<>'legacy' AND "competitive_seasons"."ended_at" IS NULL;
ALTER TABLE "competitive_seasons" ADD CONSTRAINT "competitive_seasons_transition_id_unique" UNIQUE("transition_id");
ALTER TABLE "competitive_matches" ADD CONSTRAINT "competitive_kind" CHECK ("competitive_matches"."kind" IN ('legacy','ranked','clan_war','tournament','rated_scrim'));
ALTER TABLE "competitive_seasons" ADD CONSTRAINT "competitive_mode" CHECK ("competitive_seasons"."mode" IN ('legacy','clan','ranked'));
END;
$ranked$;
