import type { VerdigrisQuestState } from "../../../../shared/verdigrisQuestRules";
import { relations, sql } from "drizzle-orm";
import {
    bigint,
    bigserial,
    boolean,
    check,
    doublePrecision,
    foreignKey,
    index,
    integer,
    json,
    jsonb,
    pgTable,
    primaryKey,
    serial,
    text,
    timestamp,
    uniqueIndex,
    uuid,
} from "drizzle-orm/pg-core";
import { TeamMode } from "../../../../shared/gameConfig";
import type { ClanFont, ClanMemberRole, ClanRegion } from "../../../../shared/types/clan";
import type { CompetitiveRating } from "../../../../shared/types/competitive";
import type { NewsDocument } from "../../../../shared/types/news";
import { GameModeStatus } from "../../../../shared/types/stats";
import type {
    TournamentBetMarketId,
    TournamentBetStatus,
    TournamentState,
} from "../../../../shared/types/tournament";
import { ItemStatus, type Loadout, loadout } from "../../../../shared/utils/loadout";

export const sessionTable = pgTable("session", {
    id: text("id").primaryKey(),
    userId: text("user_id")
        .notNull()
        .references(() => usersTable.id, {
            onDelete: "cascade",
            onUpdate: "cascade",
        }),
    expiresAt: timestamp("expires_at").notNull(),
});

export type SessionTableSelect = typeof sessionTable.$inferSelect;

export const nativeAuthRequestsTable = pgTable(
    "native_auth_requests",
    {
        id: text("id").primaryKey(),
        provider: text("provider").notNull().$type<"google" | "discord">(),
        challenge: text("challenge").notNull(),
        codeHash: text("code_hash"),
        linkSessionId: text("link_session_id").references(() => sessionTable.id, {
            onDelete: "cascade",
        }),
        userId: text("user_id").references(() => usersTable.id, { onDelete: "cascade" }),
        started: boolean("started").notNull().default(false),
        completed: boolean("completed").notNull().default(false),
        error: text("error"),
        expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    },
    (table) => [index("native_auth_requests_expiry_idx").on(table.expiresAt)],
);

export const competitiveSeasonsTable = pgTable(
    "competitive_seasons",
    {
        id: serial("id").primaryKey(),
        name: text("name").notNull(),
        mode: text("mode").notNull().default("legacy"),
        endedAt: timestamp("ended_at", { withTimezone: true }),
        transitionId: text("transition_id").unique(),
        openedBy: text("opened_by"),
        ratings: jsonb("ratings").$type<CompetitiveRating[]>().notNull().default([]),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }),
    },
    (t) => [
        uniqueIndex("competitive_one_active")
            .on(sql`(1)`)
            .where(sql`${t.mode}<>'legacy' AND ${t.endedAt} IS NULL`),
        check("competitive_mode", sql`${t.mode} IN ('legacy','clan','ranked')`),
    ],
);

export const competitiveMatchesTable = pgTable(
    "competitive_matches",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        seasonId: integer("season_id")
            .notNull()
            .references(() => competitiveSeasonsTable.id),
        reference: text("reference").notNull(),
        requestId: text("request_id").notNull().unique(),
        kind: text("kind").notNull().default("legacy"),
        playedAt: timestamp("played_at", { withTimezone: true }),
        replacesId: uuid("replaces_id"),
        playedOn: text("played_on").notNull(),
        teams: jsonb("teams").$type<string[][]>().notNull(),
        slugs: jsonb("slugs").$type<string[][]>().notNull(),
        scores: jsonb("scores").$type<number[]>(),
        winnerTeam: integer("winner_team"),
        note: text("note").notNull(),
        submittedBy: text("submitted_by").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        voidReason: text("void_reason"),
        voidedBy: text("voided_by"),
        voidedAt: timestamp("voided_at", { withTimezone: true }),
    },
    (table) => [
        check(
            "competitive_kind",
            sql`${table.kind} IN ('legacy','ranked','clan_war','tournament','rated_scrim')`,
        ),
        index("competitive_accepted_history")
            .on(table.playedOn, table.id)
            .where(sql`${table.voidedAt} IS NULL AND ${table.seasonId}>0`),
        uniqueIndex("competitive_match_reference_idx")
            .on(table.seasonId, table.reference)
            .where(sql`${table.voidedAt} IS NULL`),
        index("competitive_match_history_idx").on(
            table.seasonId,
            table.playedOn,
            table.createdAt,
        ),
    ],
);

// Permanent player IDs intentionally survive account deletion, just like the original match rosters.
const instant = (name: string) => timestamp(name, { withTimezone: true });
export const mmrPlayers = pgTable(
    "mmr_players",
    {
        userId: text("user_id").primaryKey(),
        rating: doublePrecision("rating").notNull().default(750),
        games: integer("games").notNull().default(0),
        stats: jsonb("stats").notNull(),
        lastRankedAt: instant("last_ranked_at"),
        updatedAt: instant("updated_at").notNull().defaultNow(),
    },
    (t) => [
        check("mmr_rating", sql`${t.rating} >= 0 AND ${t.rating} < 'Infinity'::float8`),
        check("mmr_games", sql`${t.games} >= 0`),
    ],
);
export const mmrEvents = pgTable(
    "mmr_events",
    {
        id: bigserial("id", { mode: "bigint" }).primaryKey(),
        action: text("action").notNull(),
        matchId: uuid("match_id").references(() => competitiveMatchesTable.id),
        actor: text("actor").notNull(),
        occurredAt: instant("occurred_at").notNull().default(sql`clock_timestamp()`),
    },
    (t) => [
        uniqueIndex("mmr_initial_replay").on(t.action).where(sql`${t.action} = 'import'`),
    ],
);
export const mmrChanges = pgTable(
    "mmr_changes",
    {
        eventId: bigint("event_id", { mode: "bigint" })
            .notNull()
            .references(() => mmrEvents.id),
        userId: text("user_id").notNull(),
        before: doublePrecision("before_rating").notNull(),
        after: doublePrecision("after_rating").notNull(),
        direct: boolean("direct").notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.eventId, t.userId] }),
        index("mmr_change_history").on(t.userId, t.eventId.desc()),
    ],
);
export const mmrReview = pgTable("mmr_review", {
    matchId: uuid("match_id")
        .primaryKey()
        .references(() => competitiveMatchesTable.id),
    reason: text("reason").notNull(),
});
export const mmrExcluded = pgTable("mmr_excluded", {
    matchId: uuid("match_id")
        .primaryKey()
        .references(() => competitiveMatchesTable.id),
    reason: text("reason").notNull(),
});
export const mmrImport = pgTable(
    "mmr_import",
    {
        id: integer("id").primaryKey(),
        summary: jsonb("summary").notNull(),
        importedAt: instant("imported_at").notNull().defaultNow(),
    },
    (t) => [check("mmr_one_import", sql`${t.id}=1`)],
);
const rankedSeasonId = () =>
    integer("season_id")
        .notNull()
        .references(() => competitiveSeasonsTable.id);
export const rankedPlayers = pgTable(
    "ranked_players",
    {
        seasonId: rankedSeasonId(),
        userId: text("user_id").notNull(),
        games: integer("games").notNull(),
        lastRankedAt: instant("last_ranked_at").notNull(),
        stats: jsonb("stats").notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.seasonId, t.userId] }),
        index("ranked_activity").on(t.seasonId, t.lastRankedAt),
        check("ranked_games_positive", sql`${t.games}>0`),
    ],
);
export const rankedSessions = pgTable(
    "ranked_sessions",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        seasonId: rankedSeasonId(),
        name: text("name").notNull(),
        host: text("host").notNull(),
        size: integer("size").notNull(),
        version: integer("version").notNull().default(0),
        openedAt: instant("opened_at").notNull(),
        closedAt: instant("closed_at"),
    },
    (t) => [check("ranked_size", sql`${t.size} BETWEEN 1 AND 4`)],
);
const roomId = () =>
    uuid("session_id")
        .notNull()
        .references(() => rankedSessions.id);
export const rankedSeats = pgTable(
    "ranked_seats",
    {
        userId: text("user_id").primaryKey(),
        sessionId: roomId(),
        offline: boolean("offline").notNull().default(false),
        joinedAt: instant("joined_at").notNull().default(sql`clock_timestamp()`),
    },
    (t) => [index("ranked_session_seats").on(t.sessionId)],
);
export const rankedRounds = pgTable(
    "ranked_rounds",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        sessionId: roomId(),
        teams: jsonb("teams").notNull(),
        teamTotals: jsonb("team_totals").notNull(),
        startedAt: instant("started_at").notNull(),
        finishedAt: instant("finished_at"),
        cancellation: text("cancellation"),
        matchId: uuid("match_id")
            .unique()
            .references(() => competitiveMatchesTable.id),
    },
    (t) => [
        uniqueIndex("ranked_live_round")
            .on(t.sessionId)
            .where(sql`${t.finishedAt} IS NULL`),
    ],
);
export const rankedSessionEvents = pgTable("ranked_session_events", {
    requestId: text("request_id").primaryKey(),
    sessionId: roomId(),
    actor: text("actor").notNull(),
    details: jsonb("details").notNull(),
    createdAt: instant("created_at").notNull().default(sql`clock_timestamp()`),
});
export const rankedArchives = pgTable("ranked_archives", {
    seasonId: rankedSeasonId().primaryKey(),
    standings: jsonb("standings").notNull(),
    archivedAt: instant("archived_at").notNull().default(sql`clock_timestamp()`),
});
export const rankedRewardRuns = pgTable(
    "ranked_reward_runs",
    {
        seasonId: rankedSeasonId(),
        kind: text("kind").notNull(),
        period: text("period").notNull(),
        cutoff: instant("cutoff").notNull(),
        processedAt: instant("processed_at").notNull().default(sql`clock_timestamp()`),
    },
    (t) => [
        primaryKey({ columns: [t.seasonId, t.kind, t.period] }),
        check(
            "ranked_period",
            sql`(${t.kind}='final' AND ${t.period}='final') OR (${t.kind}='daily' AND ${t.period}<>'final')`,
        ),
    ],
);
export const rankedRewards = pgTable(
    "ranked_rewards",
    {
        seasonId: integer("season_id").notNull(),
        kind: text("kind").notNull(),
        period: text("period").notNull(),
        userId: text("user_id").notNull(),
        place: integer("place").notNull(),
        gp: integer("gp").notNull(),
        rating: doublePrecision("rating").notNull(),
        games: integer("games").notNull(),
        lastRankedAt: instant("last_ranked_at").notNull(),
        paidAt: instant("paid_at").notNull().default(sql`clock_timestamp()`),
    },
    (t) => [
        primaryKey({ columns: [t.seasonId, t.kind, t.period, t.place] }),
        uniqueIndex("ranked_paid_player").on(t.seasonId, t.kind, t.period, t.userId),
        foreignKey({
            name: "ranked_reward_run_fk",
            columns: [t.seasonId, t.kind, t.period],
            foreignColumns: [
                rankedRewardRuns.seasonId,
                rankedRewardRuns.kind,
                rankedRewardRuns.period,
            ],
        }),
        check("ranked_place", sql`${t.place} BETWEEN 1 AND 3`),
        check("ranked_positive", sql`${t.gp}>0`),
        index("ranked_reward_history").on(t.userId, t.paidAt),
    ],
);

export const usersTable = pgTable("users", {
    id: text("id").notNull().primaryKey(),
    authId: text("auth_id").notNull(),
    slug: text("slug").notNull().unique(),
    banned: boolean("banned").notNull().default(false),
    banReason: text("ban_reason").notNull().default(""),
    bannedBy: text("banned_by").notNull().default(""),
    shopBanned: boolean("shop_banned").notNull().default(false),
    shopBanReason: text("shop_ban_reason").notNull().default(""),
    shopBannedBy: text("shop_banned_by").notNull().default(""),
    username: text("username").notNull().default(""),
    usernameSet: boolean("username_set").notNull().default(false),
    userCreated: timestamp("user_created", { withTimezone: true }).notNull().defaultNow(),
    lastUsernameChangeTime: timestamp("last_username_change_time"),
    linked: boolean("linked").notNull().default(false),
    linkedGoogle: boolean("linked_google").notNull().default(false),
    linkedDiscord: boolean("linked_discord").notNull().default(false),
    gpBalance: integer("gp_balance").notNull().default(0),
    loadout: json("loadout")
        .notNull()
        .default(loadout.validate({} as Loadout))
        .$type<Loadout>(),
});

export const arenaReplaysTable = pgTable(
    "arena_replays",
    {
        gameId: uuid("game_id").primaryKey(),
        lobbyCode: text("lobby_code").notNull(),
        region: text("region").notNull(),
        mapName: text("map_name").notNull(),
        miniGame: text("mini_game").notNull(),
        teamMode: integer("team_mode").notNull(),
        durationMs: integer("duration_ms").notNull(),
        playerCount: integer("player_count").notNull(),
        spectatorCount: integer("spectator_count").notNull(),
        replayVersion: integer("replay_version").notNull(),
        protocolVersion: integer("protocol_version").notNull(),
        objectKey: text("object_key").notNull(),
        sizeBytes: integer("size_bytes").notNull(),
        compressedSizeBytes: integer("compressed_size_bytes").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    },
    (table) => [
        index("arena_replays_lobby_created_idx").on(table.lobbyCode, table.createdAt),
        index("arena_replays_expires_idx").on(table.expiresAt),
    ],
);

export const arenaReplayParticipantsTable = pgTable(
    "arena_replay_participants",
    {
        gameId: uuid("game_id")
            .notNull()
            .references(() => arenaReplaysTable.gameId, { onDelete: "cascade" }),
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, { onDelete: "cascade" }),
        playerName: text("player_name").notNull(),
        spectator: boolean("spectator").notNull(),
    },
    (table) => [
        primaryKey({ columns: [table.gameId, table.userId] }),
        index("arena_replay_participants_user_idx").on(table.userId),
    ],
);

export type UsersTableInsert = typeof usersTable.$inferInsert;
export type UsersTableSelect = typeof usersTable.$inferSelect;

export const newsTable = pgTable(
    "news",
    {
        id: serial("id").primaryKey(),
        title: text("title").notNull(),
        content: text("content").notNull(),
        dateText: text("date_text"),
        document: jsonb("document").$type<NewsDocument>(),
        authorUserId: text("author_user_id"),
        publishedAt: timestamp("published_at", { withTimezone: true })
            .notNull()
            .defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
        isPublished: boolean("is_published").notNull().default(true),
    },
    (table) => [index("idx_news_published_at").on(table.publishedAt)],
);

export type NewsTableInsert = typeof newsTable.$inferInsert;
export type NewsTableSelect = typeof newsTable.$inferSelect;

export const tournamentBracketStateTable = pgTable("tournament_bracket_state", {
    id: integer("id").primaryKey(),
    state: jsonb("state").$type<TournamentState>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tournamentPredictionsTable = pgTable(
    "tournament_predictions",
    {
        tournamentId: integer("tournament_id").notNull().default(1),
        userId: text("user_id").notNull(),
        matchId: integer("match_id").notNull(),
        predictedPlayer: text("predicted_player").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        primaryKey({
            columns: [table.tournamentId, table.userId, table.matchId],
            name: "tournament_predictions_pkey",
        }),
        foreignKey({
            columns: [table.userId],
            foreignColumns: [usersTable.id],
            name: "tournament_predictions_user_id_fkey",
        }).onDelete("cascade"),
        check(
            "tournament_predictions_match_id_check",
            sql`${table.matchId} BETWEEN 0 AND 30`,
        ),
    ],
);

export const tournamentPredictionRewardsTable = pgTable(
    "tournament_prediction_rewards",
    {
        tournamentId: integer("tournament_id").notNull().default(1),
        userId: text("user_id").notNull(),
        gpAwarded: integer("gp_awarded").notNull().default(5000),
        awardedAt: timestamp("awarded_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        primaryKey({
            columns: [table.tournamentId, table.userId],
            name: "tournament_prediction_rewards_pkey",
        }),
        foreignKey({
            columns: [table.userId],
            foreignColumns: [usersTable.id],
            name: "tournament_prediction_rewards_user_id_fkey",
        }).onDelete("cascade"),
    ],
);

export const tournamentBetsTable = pgTable(
    "tournament_bets",
    {
        id: serial("id").primaryKey(),
        tournamentId: integer("tournament_id").notNull().default(1),
        userId: text("user_id").notNull(),
        matchId: integer("match_id").notNull(),
        market: text("market").$type<TournamentBetMarketId>().notNull(),
        selection: text("selection").notNull(),
        oddsHundredths: integer("odds_hundredths").notNull(),
        amount: integer("amount").notNull(),
        status: text("status").$type<TournamentBetStatus>().notNull().default("pending"),
        payout: integer("payout").notNull().default(0),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        settledAt: timestamp("settled_at", { withTimezone: true }),
    },
    (table) => [
        foreignKey({
            columns: [table.userId],
            foreignColumns: [usersTable.id],
            name: "tournament_bets_user_id_fkey",
        }).onDelete("cascade"),
        uniqueIndex("tournament_bets_user_match_market_key").on(
            table.tournamentId,
            table.userId,
            table.matchId,
            table.market,
        ),
        check("tournament_bets_amount_check", sql`${table.amount} BETWEEN 250 AND 2500`),
        check(
            "tournament_bets_odds_check",
            sql`${table.oddsHundredths} BETWEEN 100 AND 500`,
        ),
        check(
            "tournament_bets_status_check",
            sql`${table.status} IN ('pending', 'won', 'lost')`,
        ),
    ],
);

export const tournamentBetSettlementsTable = pgTable(
    "tournament_bet_settlements",
    {
        tournamentId: integer("tournament_id").notNull().default(1),
        matchId: integer("match_id").notNull(),
        grenadeKills: integer("grenade_kills").notNull(),
        healOff: boolean("heal_off").notNull(),
        settledBy: text("settled_by").notNull(),
        settledAt: timestamp("settled_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        primaryKey({
            columns: [table.tournamentId, table.matchId],
            name: "tournament_bet_settlements_pkey",
        }),
        foreignKey({
            columns: [table.settledBy],
            foreignColumns: [usersTable.id],
            name: "tournament_bet_settlements_settled_by_fkey",
        }),
        check(
            "tournament_bet_settlements_grenade_kills_check",
            sql`${table.grenadeKills} >= 0`,
        ),
    ],
);

export const userAuthIdentityTable = pgTable(
    "user_auth_identity",
    {
        provider: text("provider").$type<"discord" | "google">().notNull(),
        authId: text("auth_id").notNull(),
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        uniqueIndex("idx_user_auth_identity_provider_auth").on(
            table.provider,
            table.authId,
        ),
        uniqueIndex("idx_user_auth_identity_user_provider").on(
            table.userId,
            table.provider,
        ),
    ],
);

export type UserAuthIdentityTableInsert = typeof userAuthIdentityTable.$inferInsert;

export const coinFlipHistoryTable = pgTable(
    "coinflip_history",
    {
        id: uuid("id").notNull().primaryKey().defaultRandom(),
        challengerUserId: text("challenger_user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        opponentUserId: text("opponent_user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        winnerUserId: text("winner_user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        loserUserId: text("loser_user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        bet: integer("bet").notNull(),
        coinResult: text("coin_result").$type<"heads" | "tails">().notNull(),
        opponentPick: text("opponent_pick").$type<"heads" | "tails">().notNull(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        index("idx_coinflip_history_challenger_created").on(
            table.challengerUserId,
            table.createdAt,
        ),
        index("idx_coinflip_history_opponent_created").on(
            table.opponentUserId,
            table.createdAt,
        ),
        index("idx_coinflip_history_winner").on(table.winnerUserId),
        index("idx_coinflip_history_loser").on(table.loserUserId),
    ],
);

export type CoinFlipHistoryTableSelect = typeof coinFlipHistoryTable.$inferSelect;

export const userFriendsTable = pgTable(
    "user_friends",
    {
        id: uuid("id").notNull().primaryKey().defaultRandom(),
        requesterUserId: text("requester_user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        addresseeUserId: text("addressee_user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        status: text("status").notNull().default("pending"),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        index("idx_user_friends_requester").on(table.requesterUserId),
        index("idx_user_friends_addressee").on(table.addresseeUserId),
        uniqueIndex("idx_user_friends_pair").on(
            table.requesterUserId,
            table.addresseeUserId,
        ),
    ],
);

export type UserFriendsTableInsert = typeof userFriendsTable.$inferInsert;
export type UserFriendsTableSelect = typeof userFriendsTable.$inferSelect;

export const gpGiftTable = pgTable(
    "gp_gift",
    {
        id: uuid("id").notNull().primaryKey().defaultRandom(),
        senderUserId: text("sender_user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        recipientUserId: text("recipient_user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        amount: integer("amount").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        seenAt: timestamp("seen_at", { withTimezone: true }),
    },
    (table) => [
        index("idx_gp_gift_recipient_seen").on(table.recipientUserId, table.seenAt),
        index("idx_gp_gift_sender").on(table.senderUserId),
    ],
);

export type GpGiftTableInsert = typeof gpGiftTable.$inferInsert;
export type GpGiftTableSelect = typeof gpGiftTable.$inferSelect;

export const skinGiftTable = pgTable(
    "skin_gift",
    {
        id: uuid("id").notNull().primaryKey().defaultRandom(),
        senderUserId: text("sender_user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        recipientUserId: text("recipient_user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        itemTypes: json("item_types").notNull().$type<string[]>(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        seenAt: timestamp("seen_at", { withTimezone: true }),
    },
    (table) => [
        index("idx_skin_gift_recipient_seen").on(table.recipientUserId, table.seenAt),
        index("idx_skin_gift_sender").on(table.senderUserId),
    ],
);

export type SkinGiftTableInsert = typeof skinGiftTable.$inferInsert;
export type SkinGiftTableSelect = typeof skinGiftTable.$inferSelect;

export const itemsTable = pgTable(
    "items",
    {
        id: uuid("id").notNull().primaryKey().defaultRandom(),
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        type: text("type").notNull(),
        timeAcquired: bigint("time_acquired", { mode: "number" }).notNull(),
        source: text("source").notNull().default("unlock_new_account"),
        maker: text("maker").notNull().default("Unknown"),
        kills: integer("kills").notNull().default(0),
        wins: integer("wins").notNull().default(0),
        holders: integer("holders").notNull().default(1),
        status: integer("status").notNull().default(ItemStatus.New),
        ticketLocked: boolean("ticket_locked").notNull().default(false),
    },
    (table) => [index("idx_items_user_type").on(table.userId, table.type)],
);

export const weeklyWheelSpinsTable = pgTable(
    "weekly_wheel_spins",
    {
        id: uuid("id").notNull().primaryKey().defaultRandom(),
        rotationId: text("rotation_id").notNull(),
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        itemType: text("item_type").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        uniqueIndex("weekly_wheel_rotation_user_unique").on(
            table.rotationId,
            table.userId,
        ),
    ],
);

export const weeklyMeleePurchasesTable = pgTable(
    "weekly_melee_purchases",
    {
        id: uuid("id").notNull().primaryKey().defaultRandom(),
        rotationId: text("rotation_id").notNull(),
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        itemType: text("item_type").notNull(),
        price: integer("price").notNull(),
        slot: integer("slot").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        uniqueIndex("weekly_melee_rotation_user_unique").on(
            table.rotationId,
            table.userId,
        ),
        uniqueIndex("weekly_melee_rotation_slot_unique").on(table.rotationId, table.slot),
        check("weekly_melee_slot_check", sql`${table.slot} >= 1`),
    ],
);

export const freeFallTicketsTable = pgTable("free_fall_tickets", {
    userId: text("user_id")
        .primaryKey()
        .references(() => usersTable.id, {
            onDelete: "cascade",
            onUpdate: "cascade",
        }),
    finderUserId: text("finder_user_id").notNull(),
    gameId: text("game_id").notNull(),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const freeFallTicketRedemptionsTable = pgTable(
    "free_fall_ticket_redemptions",
    {
        id: uuid("id").notNull().primaryKey().defaultRandom(),
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        kind: text("kind").$type<"market" | "bundle" | "crate">().notNull(),
        sellerUserId: text("seller_user_id").references(() => usersTable.id, {
            onDelete: "set null",
            onUpdate: "cascade",
        }),
        referenceId: text("reference_id").notNull(),
        gpPaidToSeller: integer("gp_paid_to_seller").notNull().default(0),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        index("idx_free_fall_redemptions_user_created").on(table.userId, table.createdAt),
        index("idx_free_fall_redemptions_user_seller").on(
            table.userId,
            table.sellerUserId,
        ),
    ],
);

export const rewardClaimsTable = pgTable(
    "reward_claims",
    {
        id: serial("id").primaryKey(),
        rewardKey: text("reward_key").notNull(),
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        encodedIp: text("encoded_ip").notNull(),
        grantedGp: integer("granted_gp").notNull().default(0),
        claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        uniqueIndex("reward_claims_reward_user_unique").on(table.rewardKey, table.userId),
        index("reward_claims_reward_ip_idx").on(table.rewardKey, table.encodedIp),
    ],
);
export const userPassTable = pgTable(
    "user_pass",
    {
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        passType: text("pass_type").notNull().default("pass_survivr1"),
        totalXp: integer("total_xp").notNull().default(0),
        unlocks: json("unlocks").notNull().default({}).$type<Record<string, boolean>>(),
        newItems: boolean("new_items").notNull().default(false),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [uniqueIndex("user_pass_user_type").on(table.userId, table.passType)],
);

export type UserPassTableSelect = typeof userPassTable.$inferSelect;

export const userQuestTable = pgTable(
    "user_quest",
    {
        id: serial("id").primaryKey(),
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        idx: integer("idx").notNull(),
        questType: text("quest_type").notNull(),
        progress: integer("progress").notNull().default(0),
        target: integer("target").notNull(),
        complete: boolean("complete").notNull().default(false),
        rerolled: boolean("rerolled").notNull().default(false),
        timeAcquired: bigint("time_acquired", { mode: "number" }).notNull(),
        nextRefreshAt: bigint("next_refresh_at", { mode: "number" }).notNull(),
    },
    (table) => [uniqueIndex("user_quest_user_idx").on(table.userId, table.idx)],
);

export type UserQuestTableSelect = typeof userQuestTable.$inferSelect;

export const marketListingTable = pgTable(
    "market_listing",
    {
        id: uuid("id").notNull().primaryKey().defaultRandom(),
        sellerUserId: text("seller_user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        buyerUserId: text("buyer_user_id").references(() => usersTable.id, {
            onDelete: "set null",
            onUpdate: "cascade",
        }),
        itemId: uuid("item_id").notNull(),
        itemType: text("item_type").notNull(),
        itemMaker: text("item_maker").notNull().default("Unknown"),
        itemKills: integer("item_kills").notNull().default(0),
        itemWins: integer("item_wins").notNull().default(0),
        itemHolders: integer("item_holders").notNull().default(1),
        progressiveStyles:
            jsonb("progressive_styles").$type<
                {
                    id: string;
                    type: string;
                    maker: string;
                    kills: number;
                    wins: number;
                    holders: number;
                    timeAcquired: number;
                    source: string;
                    status: number;
                    ticketLocked: boolean;
                }[]
            >(),
        progressiveKills: integer("progressive_kills"),
        price: integer("price").notNull(),
        status: text("status").notNull().default("active"),
        sellerIpHash: text("seller_ip_hash").notNull().default(""),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        soldAt: timestamp("sold_at", { withTimezone: true }),
        sellerNotifiedAt: timestamp("seller_notified_at", { withTimezone: true }),
        canceledAt: timestamp("canceled_at", { withTimezone: true }),
    },
    (table) => [
        index("idx_market_listing_status_created").on(table.status, table.createdAt),
        index("idx_market_listing_seller_status").on(table.sellerUserId, table.status),
        index("idx_market_listing_item_status").on(table.itemId, table.status),
    ],
);

export type MarketListingTableSelect = typeof marketListingTable.$inferSelect;

export const auctionListingTable = pgTable(
    "auction_listing",
    {
        id: uuid("id").notNull().primaryKey().defaultRandom(),
        sellerUserId: text("seller_user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        highestBidUserId: text("highest_bid_user_id").references(() => usersTable.id, {
            onDelete: "set null",
            onUpdate: "cascade",
        }),
        itemId: uuid("item_id").notNull(),
        itemType: text("item_type").notNull(),
        itemMaker: text("item_maker").notNull().default("Unknown"),
        itemKills: integer("item_kills").notNull().default(0),
        itemWins: integer("item_wins").notNull().default(0),
        itemHolders: integer("item_holders").notNull().default(1),
        progressiveStyles:
            jsonb("progressive_styles").$type<
                {
                    id: string;
                    type: string;
                    maker: string;
                    kills: number;
                    wins: number;
                    holders: number;
                    timeAcquired: number;
                    source: string;
                    status: number;
                    ticketLocked: boolean;
                }[]
            >(),
        progressiveKills: integer("progressive_kills"),
        startPrice: integer("start_price").notNull(),
        highestBid: integer("highest_bid").notNull().default(0),
        status: text("status").notNull().default("active"),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        soldAt: timestamp("sold_at", { withTimezone: true }),
        canceledAt: timestamp("canceled_at", { withTimezone: true }),
    },
    (table) => [
        index("idx_auction_listing_status_created").on(table.status, table.createdAt),
        index("idx_auction_listing_seller_status").on(table.sellerUserId, table.status),
        index("idx_auction_listing_item_status").on(table.itemId, table.status),
    ],
);

export type AuctionListingTableSelect = typeof auctionListingTable.$inferSelect;

export const auctionBidTable = pgTable(
    "auction_bid",
    {
        id: uuid("id").notNull().primaryKey().defaultRandom(),
        auctionId: uuid("auction_id")
            .notNull()
            .references(() => auctionListingTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        bidderUserId: text("bidder_user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        amount: integer("amount").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        index("idx_auction_bid_auction_created").on(table.auctionId, table.createdAt),
        index("idx_auction_bid_bidder_created").on(table.bidderUserId, table.createdAt),
    ],
);

export type AuctionBidTableSelect = typeof auctionBidTable.$inferSelect;

export const matchDataTable = pgTable(
    "match_data",
    {
        userId: text("user_id").default(""),
        userBanned: boolean("user_banned").default(false),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        region: text("region").notNull(),
        mapId: integer("map_id").notNull(),
        gameMode: text("game_mode")
            .$type<GameModeStatus>()
            .notNull()
            .default(GameModeStatus.Deathmatch),
        gameId: uuid("game_id").notNull(),
        mapSeed: bigint("map_seed", { mode: "number" }).notNull(),
        username: text("username").notNull(),
        playerId: integer("player_id").notNull(),
        teamMode: integer("team_mode").$type<TeamMode>().notNull(),
        teamCount: integer("team_count").notNull(),
        teamTotal: integer("team_total").notNull(),
        teamId: integer("team_id").notNull(),
        timeAlive: integer("time_alive").notNull(),
        rank: integer("rank").notNull(),
        died: boolean("died").notNull(),
        kills: integer("kills").notNull(),
        weaponKills: json("weapon_kills")
            .notNull()
            .default({})
            .$type<Record<string, number>>(),
        weaponDeaths: json("weapon_deaths")
            .notNull()
            .default({})
            .$type<Record<string, number>>(),
        weaponDamageDealt: json("weapon_damage_dealt")
            .notNull()
            .default({})
            .$type<Record<string, number>>(),
        weaponDamageTaken: json("weapon_damage_taken")
            .notNull()
            .default({})
            .$type<Record<string, number>>(),
        teamKills: integer("team_kills").notNull().default(0),
        damageDealt: integer("damage_dealt").notNull(),
        damageTaken: integer("damage_taken").notNull(),
        killerId: integer("killer_id").notNull(),
        killedIds: integer("killed_ids").array().notNull(),
    },
    (table) => [
        index("idx_match_data_user_stats").on(
            table.userId,
            table.teamMode,
            table.gameMode,
            table.rank,
            table.kills,
            table.damageDealt,
            table.timeAlive,
        ),
        index("idx_game_id").on(table.gameId),
        index("idx_user_id").on(table.userId),
        index("idx_match_data_team_query").on(
            table.teamMode,
            table.gameMode,
            table.mapId,
            table.createdAt,
            table.gameId,
            table.teamId,
            table.region,
            table.kills,
        ),
    ],
);

export type MatchDataTable = typeof matchDataTable.$inferInsert;

//
// LOGS
//
export const ipLogsTable = pgTable(
    "ip_logs",
    {
        id: serial().primaryKey(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        region: text("region").notNull(),
        gameId: text("game_id").notNull(),
        mapId: integer("map_id").notNull(),
        username: text("username").notNull(),
        userId: text("user_id").default(""),
        encodedIp: text("encoded_ip").notNull(),
        teamMode: integer("team_mode").$type<TeamMode>().notNull().default(TeamMode.Solo),
        ip: text("ip").notNull(),
        // also store the IP that was used in api/find_game...
        // since one could exploit that to never get banned
        // by requesting it with a different IP than the in-game one
        findGameIp: text("find_game_ip").notNull(),
        findGameEncodedIp: text("find_game_encoded_ip").notNull(),
    },
    (table) => [
        index("name_created_at_idx").on(table.username, table.createdAt),
        index("idx_ip_logs_user_id").on(table.userId),
        index("idx_ip_logs_encoded_ip").on(table.encodedIp),
        index("idx_ip_logs_find_game_encoded_ip").on(table.findGameEncodedIp),
    ],
);

export type IpLogsTable = typeof ipLogsTable.$inferSelect;
export type IpLogsTableInsert = typeof ipLogsTable.$inferInsert;

export const bannedIpsTable = pgTable("banned_ips", {
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresIn: timestamp("expires_in").notNull(),
    encodedIp: text("encoded_ip").notNull().primaryKey(),
    permanent: boolean("permanent").notNull().default(false),
    reason: text("reason").notNull().default(""),
    bannedBy: text("banned_by").notNull().default("admin"),
});

//
// CLANS
//
export const clansTable = pgTable(
    "clans",
    {
        id: uuid("id").notNull().primaryKey().defaultRandom(),
        name: text("name").notNull(),
        slug: text("slug").notNull(),
        icon: text("icon").notNull(), // Emote type for clan icon
        tagColor: text("tag_color").notNull().default(""),
        region: text("region").$type<ClanRegion>().notNull().default(""),
        font: text("font").$type<ClanFont>().notNull().default("default"),
        bold: boolean("bold").notNull().default(true),
        discordInviteUrl: text("discord_invite_url").notNull().default(""),
        isLocked: boolean("is_locked").notNull().default(false),
        ownerId: text("owner_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        archivedSeason: integer("archived_season"),
    },
    (table) => [
        uniqueIndex("clans_active_name")
            .on(table.name)
            .where(sql`${table.archivedSeason} IS NULL`),
        uniqueIndex("clans_active_slug")
            .on(table.slug)
            .where(sql`${table.archivedSeason} IS NULL`),
    ],
);

export type ClansTableInsert = typeof clansTable.$inferInsert;
export type ClansTableSelect = typeof clansTable.$inferSelect;

export const clanMembersTable = pgTable(
    "clan_members",
    {
        clanId: uuid("clan_id")
            .notNull()
            .references(() => clansTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        role: text("role").$type<ClanMemberRole>().notNull().default("member"),
        joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        index("idx_clan_members_clan").on(table.clanId),
        index("idx_clan_members_user").on(table.userId),
        uniqueIndex("idx_clan_members_unique").on(table.clanId, table.userId),
        uniqueIndex("clan_one_membership").on(table.userId),
    ],
);

export type ClanMembersTableInsert = typeof clanMembersTable.$inferInsert;
export type ClanMembersTableSelect = typeof clanMembersTable.$inferSelect;

export const clanJoinRequestsTable = pgTable(
    "clan_join_requests",
    {
        id: uuid("id").notNull().primaryKey().defaultRandom(),
        clanId: uuid("clan_id")
            .notNull()
            .references(() => clansTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        index("idx_clan_join_requests_clan").on(table.clanId),
        index("idx_clan_join_requests_user").on(table.userId),
        uniqueIndex("idx_clan_join_requests_unique").on(table.clanId, table.userId),
    ],
);

export type ClanJoinRequestsTableInsert = typeof clanJoinRequestsTable.$inferInsert;
export type ClanJoinRequestsTableSelect = typeof clanJoinRequestsTable.$inferSelect;

// Track stats earned by members while in a clan
export const clanMemberStatsTable = pgTable(
    "clan_member_stats",
    {
        clanId: uuid("clan_id")
            .notNull()
            .references(() => clansTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        gameMode: text("game_mode")
            .$type<GameModeStatus>()
            .notNull()
            .default(GameModeStatus.Deathmatch),
        season: integer("season").notNull().default(1),
        kills: integer("kills").notNull().default(0),
        wins: integer("wins").notNull().default(0),
        killCgpMilli: integer("kill_cgp_milli").notNull().default(0),
        winCgpMilli: integer("win_cgp_milli").notNull().default(0),
    },
    (table) => [
        index("idx_clan_member_stats_clan").on(table.clanId),
        index("idx_clan_member_stats_user").on(table.userId),
        index("idx_clan_member_stats_game_mode").on(table.gameMode),
        index("idx_clan_member_stats_season").on(table.season),
        uniqueIndex("idx_clan_member_stats_unique").on(
            table.clanId,
            table.userId,
            table.gameMode,
            table.season,
        ),
    ],
);

export type ClanMemberStatsTableInsert = typeof clanMemberStatsTable.$inferInsert;
export type ClanMemberStatsTableSelect = typeof clanMemberStatsTable.$inferSelect;

export const clanMatchupHistoryTable = pgTable(
    "clan_matchup_history",
    {
        id: uuid("id").notNull().primaryKey().defaultRandom(),
        clanId: uuid("clan_id")
            .notNull()
            .references(() => clansTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        opponentClanId: uuid("opponent_clan_id")
            .notNull()
            .references(() => clansTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        gameId: uuid("game_id").notNull(),
        season: integer("season").notNull().default(1),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        index("idx_clan_matchup_history_clan_opponent").on(
            table.clanId,
            table.opponentClanId,
            table.season,
        ),
        uniqueIndex("idx_clan_matchup_history_unique").on(
            table.clanId,
            table.opponentClanId,
            table.gameId,
            table.season,
        ),
    ],
);

export type ClanMatchupHistoryTableInsert = typeof clanMatchupHistoryTable.$inferInsert;
export type ClanMatchupHistoryTableSelect = typeof clanMatchupHistoryTable.$inferSelect;

export const clanWarHistoryTable = pgTable(
    "clan_war_history",
    {
        id: uuid("id").notNull().primaryKey().defaultRandom(),
        clanId: uuid("clan_id")
            .notNull()
            .references(() => clansTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        season: integer("season").notNull().default(1),
        opponentClanName: text("opponent_clan_name").notNull().default(""),
        result: text("result").$type<"win" | "loss" | "draw">().notNull().default("win"),
        cgpAwarded: integer("cgp_awarded").notNull(),
        addedByDiscordId: text("added_by_discord_id").notNull().default(""),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        index("idx_clan_war_history_clan_created").on(table.clanId, table.createdAt),
        index("idx_clan_war_history_season").on(table.season),
    ],
);

export type ClanWarHistoryTableInsert = typeof clanWarHistoryTable.$inferInsert;
export type ClanWarHistoryTableSelect = typeof clanWarHistoryTable.$inferSelect;

export const clanSeasonMembersTable = pgTable(
    "clan_season_members",
    {
        clanId: uuid("clan_id")
            .notNull()
            .references(() => clansTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        season: integer("season").notNull(),
        joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
        leftAt: timestamp("left_at", { withTimezone: true }),
    },
    (table) => [
        index("idx_clan_season_members_clan").on(table.clanId),
        index("idx_clan_season_members_user").on(table.userId),
        index("idx_clan_season_members_season").on(table.season),
        uniqueIndex("idx_clan_season_members_unique").on(
            table.clanId,
            table.userId,
            table.season,
        ),
    ],
);

export type ClanSeasonMembersTableInsert = typeof clanSeasonMembersTable.$inferInsert;
export type ClanSeasonMembersTableSelect = typeof clanSeasonMembersTable.$inferSelect;

// Track when users leave clans (for cooldown)
export const clanLeaveHistoryTable = pgTable(
    "clan_leave_history",
    {
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        leftAt: timestamp("left_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [index("idx_clan_leave_history_user").on(table.userId)],
);

export const clanMessagesTable = pgTable(
    "clan_messages",
    {
        id: uuid("id").notNull().primaryKey().defaultRandom(),
        clanId: uuid("clan_id")
            .notNull()
            .references(() => clansTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        type: text("type")
            .$type<"user" | "member_join" | "member_leave">()
            .notNull()
            .default("user"),
        message: text("message").notNull(),
        replyToMessageId: uuid("reply_to_message_id"),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        editedAt: timestamp("edited_at", { withTimezone: true }),
    },
    (table) => [
        index("idx_clan_messages_clan_created").on(table.clanId, table.createdAt),
        index("idx_clan_messages_user").on(table.userId),
    ],
);

export type ClanMessagesTableInsert = typeof clanMessagesTable.$inferInsert;
export type ClanMessagesTableSelect = typeof clanMessagesTable.$inferSelect;

export const clansRelations = relations(clansTable, ({ one, many }) => ({
    owner: one(usersTable, {
        fields: [clansTable.ownerId],
        references: [usersTable.id],
    }),
    members: many(clanMembersTable),
    joinRequests: many(clanJoinRequestsTable),
    memberStats: many(clanMemberStatsTable),
    matchupHistory: many(clanMatchupHistoryTable),
    clanWarHistory: many(clanWarHistoryTable),
    seasonMembers: many(clanSeasonMembersTable),
    messages: many(clanMessagesTable),
}));

export const clanMembersRelations = relations(clanMembersTable, ({ one }) => ({
    clan: one(clansTable, {
        fields: [clanMembersTable.clanId],
        references: [clansTable.id],
    }),
    user: one(usersTable, {
        fields: [clanMembersTable.userId],
        references: [usersTable.id],
    }),
}));

export const clanJoinRequestsRelations = relations(clanJoinRequestsTable, ({ one }) => ({
    clan: one(clansTable, {
        fields: [clanJoinRequestsTable.clanId],
        references: [clansTable.id],
    }),
    user: one(usersTable, {
        fields: [clanJoinRequestsTable.userId],
        references: [usersTable.id],
    }),
}));

export const clanMemberStatsRelations = relations(clanMemberStatsTable, ({ one }) => ({
    clan: one(clansTable, {
        fields: [clanMemberStatsTable.clanId],
        references: [clansTable.id],
    }),
    user: one(usersTable, {
        fields: [clanMemberStatsTable.userId],
        references: [usersTable.id],
    }),
}));

export const clanMatchupHistoryRelations = relations(
    clanMatchupHistoryTable,
    ({ one }) => ({
        clan: one(clansTable, {
            fields: [clanMatchupHistoryTable.clanId],
            references: [clansTable.id],
        }),
        opponentClan: one(clansTable, {
            fields: [clanMatchupHistoryTable.opponentClanId],
            references: [clansTable.id],
        }),
    }),
);

export const clanWarHistoryRelations = relations(clanWarHistoryTable, ({ one }) => ({
    clan: one(clansTable, {
        fields: [clanWarHistoryTable.clanId],
        references: [clansTable.id],
    }),
}));

export const clanSeasonMembersRelations = relations(
    clanSeasonMembersTable,
    ({ one }) => ({
        clan: one(clansTable, {
            fields: [clanSeasonMembersTable.clanId],
            references: [clansTable.id],
        }),
        user: one(usersTable, {
            fields: [clanSeasonMembersTable.userId],
            references: [usersTable.id],
        }),
    }),
);

export const clanLeaveHistoryRelations = relations(clanLeaveHistoryTable, ({ one }) => ({
    user: one(usersTable, {
        fields: [clanLeaveHistoryTable.userId],
        references: [usersTable.id],
    }),
}));

export const clanMessagesRelations = relations(clanMessagesTable, ({ one }) => ({
    clan: one(clansTable, {
        fields: [clanMessagesTable.clanId],
        references: [clansTable.id],
    }),
    user: one(usersTable, {
        fields: [clanMessagesTable.userId],
        references: [usersTable.id],
    }),
}));

export const progressiveOutfitProgressTable = pgTable(
    "progressive_outfit_progress",
    {
        questState: jsonb("quest_state").$type<VerdigrisQuestState>(),
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        baseOutfit: text("base_outfit").notNull(),
        passType: text("pass_type").notNull(),
        kills: integer("kills").notNull().default(0),
        updatedAt: timestamp("updated_at", {
            withTimezone: true,
        })
            .notNull()
            .defaultNow(),
    },
    (table) => [
        primaryKey({
            columns: [table.userId, table.baseOutfit, table.passType],
        }),
        check("progressive_outfit_kills_check", sql`${table.kills} >= 0`),
    ],
);
