CREATE TABLE clan_policy (
 season integer PRIMARY KEY, enabled boolean NOT NULL DEFAULT false,
 registration boolean NOT NULL DEFAULT false, starts timestamptz, playoffs timestamptz,
 paused_at timestamptz, frozen interval NOT NULL DEFAULT interval '0',
 launch timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION clan_clock(s integer) RETURNS timestamptz LANGUAGE sql STABLE AS $$
 SELECT coalesce(paused_at,now())-frozen FROM clan_policy WHERE season=s
$$;
CREATE TABLE clan_activity (
 clan_id uuid REFERENCES clans ON DELETE CASCADE, season integer REFERENCES clan_policy,
 state jsonb NOT NULL, suspended boolean NOT NULL DEFAULT false,
 PRIMARY KEY(clan_id,season)
);
CREATE TABLE clan_log (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, clan_id uuid NOT NULL,
 season integer NOT NULL, label text NOT NULL, created timestamptz DEFAULT now(),
 resolved timestamptz, actor text, cost integer, warning boolean DEFAULT false,
 seen_by text
);
CREATE INDEX clan_log_by_clan ON clan_log(clan_id,season,id DESC);
CREATE TABLE clan_credits (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, clan_id uuid NOT NULL,
 season integer NOT NULL, user_id text, game_id uuid, mode text,
 kill_amount integer, win_amount integer, kills integer DEFAULT 0, wins integer DEFAULT 0, amount bigint NOT NULL,
 kind text NOT NULL, actor text, reference bigint UNIQUE REFERENCES clan_credits,
 credited timestamptz NOT NULL, created timestamptz NOT NULL DEFAULT now(),
 UNIQUE(game_id,user_id)
);
CREATE INDEX clan_credits_activity ON clan_credits(clan_id,season,credited);
CREATE TABLE clan_entries (
 clan_id uuid REFERENCES clans ON DELETE CASCADE, season integer REFERENCES clan_policy,
 representative text NOT NULL, PRIMARY KEY(clan_id,season)
);
CREATE TABLE clan_fixtures (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, season integer NOT NULL,
 home uuid NOT NULL, away uuid NOT NULL, scheduled timestamptz NOT NULL,
 staff text NOT NULL, outcome text, CHECK(home<>away)
);
CREATE INDEX clan_fixtures_week ON clan_fixtures(season,scheduled);
CREATE TABLE clan_staff_audit (
 interaction text PRIMARY KEY, actor text NOT NULL, details jsonb NOT NULL, created timestamptz DEFAULT now()
);
CREATE UNIQUE INDEX clan_one_membership ON clan_members(user_id);
CREATE FUNCTION clan_left() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO clan_leave_history(user_id) SELECT id FROM users WHERE id=OLD.user_id;
 RETURN OLD;
END $$;
CREATE TRIGGER clan_departure AFTER DELETE ON clan_members FOR EACH ROW EXECUTE FUNCTION clan_left();
CREATE FUNCTION clan_war_credit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO clan_credits(clan_id,season,amount,kind,actor,credited)
 VALUES(NEW.clan_id,NEW.season,NEW.cgp_awarded::bigint*10000,'war',NEW.added_by_discord_id,clan_clock(NEW.season));
 RETURN NEW;
END $$;
CREATE TRIGGER war_credit AFTER INSERT ON clan_war_history FOR EACH ROW EXECUTE FUNCTION clan_war_credit();
