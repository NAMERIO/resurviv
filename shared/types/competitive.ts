import { z } from "zod";

export const WHR_SETTINGS = {
    prior: 2,
    w: 0.0215,
    mean: 750,
    scale: 150,
    placementGames: 5,
} as const;

/** New results must have a unique winner. Old draws stay readable in archives. */
export function agreesWithScores(scores?: number[] | null, winner?: number | null) {
    if (scores && new Set(scores).size !== scores.length) return false;
    if (winner == null) return true;
    if (!scores?.length) return false;
    if (winner === -1) return false;
    return (
        Number.isInteger(winner) &&
        winner >= 0 &&
        winner < scores.length &&
        scores.every((score, index) => index === winner || score < scores[winner])
    );
}
export const zOfficialKind = z.enum(["ranked", "clan_war", "tournament", "rated_scrim"]);
export type OfficialKind = z.infer<typeof zOfficialKind>;
export const CLAN_WAR_MIN_TEAM_SIZE = 2;

export const officialMatchLabels = {
    ranked: "Ranked Session",
    clan_war: "Clan War",
    tournament: "Tournament",
} as const;

// The prior rated_scrim value remains a storage/backward-compatibility alias.
// Present a single Ranked Session type to staff and players.
export function canonicalOfficialKind(
    kind: OfficialKind,
): keyof typeof officialMatchLabels {
    return kind === "rated_scrim" ? "ranked" : kind;
}
export function officialMatchLabel(kind: OfficialKind) {
    return officialMatchLabels[canonicalOfficialKind(kind)];
}

const slug = z.string().trim().min(1).max(100);
export const zCompetitiveResult = z
    .object({
        teams: z.array(z.array(slug).min(1).max(4)).min(2).max(32),
        scores: z.array(z.number().int().min(0).max(1000)).optional(),
        // Zero-based unique winner. Omit to use score order or unscored finishing order.
        winnerTeam: z.number().int().min(0).max(31).nullable().optional(),
    })
    .superRefine((result, ctx) => {
        if (
            result.winnerTeam != null &&
            (!result.scores || result.winnerTeam >= result.teams.length)
        ) {
            ctx.addIssue({
                code: "custom",
                message: "Choose the winning team for a scored match.",
            });
        }
        if (!agreesWithScores(result.scores, result.winnerTeam)) {
            ctx.addIssue({
                code: "custom",
                message:
                    "The winner must have the unique highest score. Draws cannot be rated.",
            });
        }
        const players = result.teams.flat();
        if (new Set(players).size !== players.length) {
            ctx.addIssue({ code: "custom", message: "A player cannot appear twice." });
        }
        if (result.teams.some((team) => team.length !== result.teams[0].length)) {
            ctx.addIssue({ code: "custom", message: "Teams must have equal sizes." });
        }
        if (
            result.scores &&
            (result.scores.length !== result.teams.length ||
                !result.scores.some((score) => score > 0))
        ) {
            ctx.addIssue({
                code: "custom",
                message: "Provide one score per team, with at least one positive score.",
            });
        }
    });

export function parseCompetitiveResult(players: string, scores?: string) {
    return zCompetitiveResult.parse({
        teams: players
            .split(",")
            .map((team) => team.split("+").map((name) => name.trim())),
        scores:
            scores === undefined
                ? undefined
                : scores
                      .split(",")
                      .map((score) => (score.trim() === "" ? NaN : Number(score))),
    });
}

export const zAddCompetitiveMatch = z
    .object({
        ...zCompetitiveResult.shape,
        kind: zOfficialKind.optional(),
        roundId: z.uuid().optional(),
        playedAt: z.iso.datetime({ offset: true }).optional(),
        forfeit: z.literal(false).optional(),
        reference: z
            .string()
            .trim()
            .toLowerCase()
            .min(1)
            .max(100)
            .regex(/^[a-z0-9][a-z0-9._:/-]*$/),
        requestId: z.string().regex(/^\d{10,25}$/),
        executorId: z.string().regex(/^\d{10,25}$/),
        playedOn: z.iso.date(),
        note: z.string().trim().max(300).default(""),
    })
    .superRefine((data, ctx) => {
        const result = zCompetitiveResult.safeParse(data);
        if (!result.success)
            for (const issue of result.error.issues)
                ctx.addIssue({ code: "custom", message: issue.message });
        if (
            data.kind === "clan_war" &&
            data.teams.some((team) => team.length < CLAN_WAR_MIN_TEAM_SIZE)
        )
            ctx.addIssue({
                code: "custom",
                message: "Clan wars require at least 2 players per team (2v2 minimum).",
            });
        if (
            data.playedAt &&
            (!Number.isFinite(Date.parse(data.playedAt)) ||
                Date.parse(data.playedAt) > Date.now() ||
                new Date(data.playedAt).toISOString().slice(0, 10) !== data.playedOn)
        )
            ctx.addIssue({
                code: "custom",
                message: "The play time must be in the past and match the UTC date.",
            });
        if (data.playedOn > new Date().toISOString().slice(0, 10))
            ctx.addIssue({
                code: "custom",
                message: "Match date cannot be in the future.",
            });
    });

export const zVoidCompetitiveMatch = z.object({
    matchId: z.uuid(),
    executorId: z.string().regex(/^\d{10,25}$/),
    reason: z.string().trim().min(3).max(300),
});

export const zCompetitiveWebMatch = z
    .object({
        ...zCompetitiveResult.shape,
        kind: zOfficialKind.optional(),
        roundId: z.uuid().optional(),
        playedAt: z.iso.datetime({ offset: true }).optional(),
        forfeit: z.literal(false).optional(),
        seasonId: z
            .number()
            .int()
            .refine((id) => id !== 0),
        requestId: z.uuid(),
        matchId: z.uuid().optional(),
        playedOn: z.iso.date(),
    })
    .superRefine((data, ctx) => {
        const result = zCompetitiveResult.safeParse(data);
        if (!result.success)
            for (const issue of result.error.issues)
                ctx.addIssue({ code: "custom", message: issue.message });
        if (
            data.kind === "clan_war" &&
            data.teams.some((team) => team.length < CLAN_WAR_MIN_TEAM_SIZE)
        )
            ctx.addIssue({
                code: "custom",
                message: "Clan wars require at least 2 players per team (2v2 minimum).",
            });
        if (
            data.playedAt &&
            (!Number.isFinite(Date.parse(data.playedAt)) ||
                Date.parse(data.playedAt) > Date.now() ||
                new Date(data.playedAt).toISOString().slice(0, 10) !== data.playedOn)
        )
            ctx.addIssue({
                code: "custom",
                message: "The play time must be in the past and match the UTC date.",
            });
        if (data.playedOn > new Date().toISOString().slice(0, 10))
            ctx.addIssue({
                code: "custom",
                message: "Match date cannot be in the future.",
            });
    });

export const zCompetitiveWebVoid = z.object({
    matchId: z.uuid(),
    reason: z.string().trim().min(3).max(300),
});

export interface CompetitiveRating {
    userId: string;
    rating: number;
    games: number;
}

export interface CompetitiveGame {
    teams: string[][];
    scores?: number[];
    playedOn: string;
}

export interface CompetitiveBoard {
    season: { id: number; name: string; mode?: string; endedAt?: string | null };
    updatedAt: string | null;
    placementGames: number;
    players: {
        slug: string;
        username: string;
        playerIcon: string;
        rating: number;
        games: number;
        rank: number | null;
        stats: CompetitivePlayerStats;
    }[];
    matches: {
        id: string;
        kind?: string;
        kindLabel?: string;
        reference: string;
        playedOn: string;
        playedAt?: string | null;
        roundId?: string | null;
        teams: string[][];
        scores: number[] | null;
        winnerTeam?: number | null;
        note: string;
        voidReason: string | null;
    }[];
    matchOffset: number;
    hasMoreMatches: boolean;
}

export interface CompetitivePlayerStats {
    wins: number;
    draws: number;
    losses: number;
    averagePlacement: number;
}

/** The selected winner takes first; remaining teams use score order. WHR uses raw scores. */
export function competitivePlaces(match: {
    teams: string[][];
    scores?: number[] | null;
    winnerTeam?: number | null;
}): number[] {
    return match.teams.map((_, i) => {
        if (!match.scores) return i + 1;
        if (match.winnerTeam === -1) return 1;
        if (match.winnerTeam != null) {
            if (i === match.winnerTeam) return 1;
            return (
                2 +
                match.scores.filter(
                    (score, j) => j !== match.winnerTeam && score > match.scores![i],
                ).length
            );
        }
        return 1 + match.scores.filter((score) => score > match.scores![i]).length;
    });
}

export const zCompetitiveWebSeason = z.object({
    previousId: z.number().int().positive(),
    name: z.string().trim().min(1).max(60),
    mode: z.enum(["ranked", "clan"]),
    requestId: z.uuid(),
});

export type CompetitiveEditorRound = {
    id: string;
    sessionName: string;
    startedAt: string;
    ready: boolean;
    teams: string[][];
};

export type CompetitiveEditorReview = {
    entries: {
        id: string;
        reference: string;
        playedOn: string;
        playedAt: string | null;
        teams: unknown;
        scores: unknown;
        winnerTeam: number | null;
        reason: string;
    }[];
    offset: number;
    hasMore: boolean;
};

export type CompetitiveEditorRewards = {
    entries: {
        period: string;
        kind: string;
        place: number;
        gp: number;
        slug: string | null;
        paidAt: string;
    }[];
    offset: number;
    hasMore: boolean;
};
