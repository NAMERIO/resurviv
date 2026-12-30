// /api/team_v2 websocket msgs typing

import { z } from "zod";
import type { DeathmatchFirstTo } from "../deathmatch/rounds";
import {
    type AmongUsImpostorCount,
    type ArenaTeam,
    type ArenaTeamCount,
    ArenaTeamIds,
    type PrivateLobbyMiniGame,
    PrivateLobbyMiniGameIds,
} from "../defs/miniGame";
import {
    type PrivateLobbyMapSettings,
    PrivateLobbyMapSizeIds,
} from "../defs/privateLobbyMap";
import {
    type PrivateLobbyStartingGuns,
    StartingGunMaxPerSlot,
} from "../defs/startingGuns";
import type { FindGameMatchData } from "./api";

export const zStartingGuns = z.object({
    primary: z.array(z.string().max(32)).max(StartingGunMaxPerSlot),
    secondary: z.array(z.string().max(32)).max(StartingGunMaxPerSlot),
});

export const zMapSettings = z.object({
    size: z.enum(PrivateLobbyMapSizeIds),
});

export type TeamMenuErrorType =
    | "join_full"
    | "team_full"
    | "spectator_full"
    | "join_not_found"
    | "game_in_progress"
    | "waiting_for_players"
    | "join_failed"
    | "create_failed"
    | "lost_conn"
    | "join_game_failed"
    | "find_game_error"
    | "find_game_full"
    | "find_game_invalid_protocol"
    | "find_game_invalid_captcha"
    | "kicked"
    | "banned"
    | "behind_proxy"
    | "invalid_ip"
    | "rate_limited"
    | "arena_cooldown"
    | "arena_round_finished"
    | "arena_need_teams"
    | "br_need_players"
    | "account_required"
    | "mmr_shuffle_unavailable";

export interface RoomData {
    roomUrl: string;
    findingGame: boolean;
    lastError: TeamMenuErrorType | "";
    region: string;
    autoFill: boolean;
    enabledGameModeIdxs: number[];
    gameModeIdx: number;
    maxPlayers: number;
    captchaEnabled: boolean;
    /** Server-provided; never accepted as a setting from a client. */
    mmrShuffleAvailable?: boolean;
    arena: boolean;
    teamsLocked: boolean;
    teamCount: ArenaTeamCount;
    deathmatchFirstTo: DeathmatchFirstTo;
    miniGame: PrivateLobbyMiniGame;
    amongUsImpostorCount: AmongUsImpostorCount;
    disableAirstrikes: boolean;
    movingZone: boolean;
    zoneMode: "classic" | "rapid" | "blitz";
    disablePerks: boolean;
    disableLooting: boolean;
    noLoot: boolean;
    knockdowns: boolean;
    zoneDeathmatchTeams: boolean;
    showEnemiesOnMap: boolean;
    startingGuns: PrivateLobbyStartingGuns;
    mapSettings: PrivateLobbyMapSettings;
}

//
// Team msgs that the server sends to clients
//

/**
 * send by the server to all clients to make them join the game
 */
export interface TeamJoinGameMsg {
    readonly type: "joinGame";
    data: FindGameMatchData;
}

export interface TeamMenuPlayer {
    name: string;
    accountSlug?: string;
    /** Absent when hidden; null means unranked in an eligible Ranked lobby. */
    lobbyMmr?: number | null;
    playerId: number;
    isLeader: boolean;
    inGame: boolean;
    outfit?: string;
    melee?: string;
    playerIcon?: string;
    clanName?: string;
    clanTagColor?: string;
    team?: ArenaTeam;
    spectator?: boolean;
    brTeamCode?: string;
}

/**
 * Send by the server to update the client team ui
 */
export interface TeamStateMsg {
    readonly type: "state";
    data: {
        localPlayerId: number; // always -1 by default since it can only be set when the socket is actually sending state to each individual client
        room: RoomData;
        players: TeamMenuPlayer[];
        rejoinToken?: string;
    };
}

/**
 * Send by the server when the player gets kicked from the team room
 */
export interface TeamKickedMsg {
    readonly type: "kicked";
    data: {};
}

export interface TeamErrorMsg {
    readonly type: "error";
    data: {
        type: TeamMenuErrorType;
        retryAfterSec?: number;
    };
}

export interface TeamLobbyChatMsg {
    readonly type: "lobbyChat";
    data: {
        playerId: number;
        name: string;
        playerIcon?: string;
        clanName?: string;
        clanTagColor?: string;
        message: string;
        timestamp: number;
    };
}

export type ServerToClientTeamMsg =
    | TeamJoinGameMsg
    | TeamStateMsg
    | TeamKeepAliveMsg
    | TeamKickedMsg
    | TeamErrorMsg
    | TeamLobbyChatMsg;

//
// Team Msgs that the client sends to the server
//

export const zClientRoomData = z.object({
    roomUrl: z.string(),
    findingGame: z.boolean(),
    lastError: z.string(),
    region: z.string(),
    autoFill: z.boolean(),
    gameModeIdx: z.number(),
    arena: z.boolean().optional(),
    teamsLocked: z.boolean().optional(),
    deathmatchFirstTo: z.union([z.literal(1), z.literal(3), z.literal(5)]).optional(),
    teamCount: z.number().int().min(2).max(15).optional(),
    miniGame: z.enum(PrivateLobbyMiniGameIds).optional(),
    amongUsImpostorCount: z.number().int().min(1).max(3).optional(),
    disableAirstrikes: z.boolean().optional(),
    movingZone: z.boolean().optional(),
    zoneMode: z.enum(["classic", "rapid", "blitz"]).optional(),
    disablePerks: z.boolean().optional(),
    disableLooting: z.boolean().optional(),
    noLoot: z.boolean().optional(),
    knockdowns: z.boolean().optional(),
    zoneDeathmatchTeams: z.boolean().optional(),
    showEnemiesOnMap: z.boolean().optional(),
    startingGuns: zStartingGuns.optional(),
    mapSettings: zMapSettings.optional(),
});

export type ClientRoomData = z.infer<typeof zClientRoomData>;

export const zKeepAliveMsg = z.object({
    type: z.literal("keepAlive"),
    data: z
        .object({
            request: z.boolean().optional(),
            inactive: z.boolean().optional(),
        })
        .optional(),
});
export type TeamKeepAliveMsg = z.infer<typeof zKeepAliveMsg>;

export const zTeamJoinMsg = z.object({
    type: z.literal("join"),
    data: z.object({
        roomUrl: z.string(),
        arena: z.boolean().optional(),
        preferredTeam: z.enum(ArenaTeamIds).optional(),
        spectator: z.boolean().optional(),
        teamCode: z.string().trim().max(12).optional(),
        rejoinToken: z.string().max(64).optional(),
        playerData: z.object({
            name: z.string(),
            outfit: z.string().optional(),
            melee: z.string().optional(),
            playerIcon: z.string().optional(),
        }),
    }),
});
export type TeamJoinMsg = z.infer<typeof zTeamJoinMsg>;

export const zTeamChangeNameMsg = z.object({
    type: z.literal("changeName"),
    data: z.object({
        name: z.string(),
    }),
});

export type TeamChangeNameMsg = z.infer<typeof zTeamChangeNameMsg>;

export const zTeamChangeOutfitMsg = z.object({
    type: z.literal("changeOutfit"),
    data: z.object({
        outfit: z.string().optional(),
        melee: z.string().optional(),
        playerIcon: z.string().optional(),
    }),
});

export type TeamChangeOutfitMsg = z.infer<typeof zTeamChangeOutfitMsg>;

export const zTeamLobbyChatSendMsg = z.object({
    type: z.literal("lobbyChat"),
    data: z.object({
        message: z.string().trim().min(1).max(300),
    }),
});

export type TeamLobbyChatSendMsg = z.infer<typeof zTeamLobbyChatSendMsg>;

export const zTeamSetRoomPropsMsg = z.object({
    type: z.literal("setRoomProps"),
    data: zClientRoomData,
});

export type TeamSetRoomPropsMsg = z.infer<typeof zTeamSetRoomPropsMsg>;

export const zTeamCreateMsg = z.object({
    type: z.literal("create"),
    data: z.object({
        arena: z.boolean().optional(),
        roomData: zClientRoomData,
        playerData: z.object({
            name: z.string(),
            outfit: z.string().optional(),
            melee: z.string().optional(),
            playerIcon: z.string().optional(),
        }),
    }),
});

export type TeamCreateMsg = z.infer<typeof zTeamCreateMsg>;

export const zTeamKickMsg = z.object({
    type: z.literal("kick"),
    data: z.object({
        playerId: z.number(),
    }),
});

export type TeamKickMsg = z.infer<typeof zTeamKickMsg>;

export const zTeamTransferOwnerMsg = z.object({
    type: z.literal("transferOwner"),
    data: z.object({
        playerId: z.number(),
    }),
});

export type TeamTransferOwnerMsg = z.infer<typeof zTeamTransferOwnerMsg>;

export const zTeamSwapTeamMsg = z.object({
    type: z.literal("swapTeam"),
    data: z.object({
        playerId: z.number(),
        team: z.union([z.enum(ArenaTeamIds), z.literal("spectator")]),
    }),
});

export type TeamSwapTeamMsg = z.infer<typeof zTeamSwapTeamMsg>;

export const zTeamRosterActionMsg = z.object({
    type: z.literal("rosterAction"),
    data: z.object({ action: z.enum(["spectateAll", "shuffleTeams", "mmrShuffle"]) }),
});
export type TeamRosterActionMsg = z.infer<typeof zTeamRosterActionMsg>;

export const zTeamCreateBattleRoyaleTeamMsg = z.object({
    type: z.literal("createBattleRoyaleTeam"),
    data: z.object({}).optional(),
});

export type TeamCreateBattleRoyaleTeamMsg = z.infer<
    typeof zTeamCreateBattleRoyaleTeamMsg
>;

export const zTeamJoinBattleRoyaleTeamMsg = z.object({
    type: z.literal("joinBattleRoyaleTeam"),
    data: z.object({
        teamCode: z.string().trim().min(4).max(4),
    }),
});

export type TeamJoinBattleRoyaleTeamMsg = z.infer<typeof zTeamJoinBattleRoyaleTeamMsg>;

export const zTeamJoinCurrentArenaGameMsg = z.object({
    type: z.literal("joinCurrentArenaGame"),
    data: z.object({}).optional(),
});

export type TeamJoinCurrentArenaGameMsg = z.infer<typeof zTeamJoinCurrentArenaGameMsg>;

export const zTeamPlayGameMsg = z.object({
    type: z.literal("playGame"),
    data: z.object({
        version: z.number(),
        region: z.string(),
        zones: z.array(z.string()),
        turnstileToken: z.string().optional(),
    }),
});

export type TeamPlayGameMsg = z.infer<typeof zTeamPlayGameMsg>;

export const zGameCompleteMsg = z.object({
    type: z.literal("gameComplete"),
    data: z.object({}).optional(),
});

export type TeamGameCompleteMsg = z.infer<typeof zGameCompleteMsg>;

export const zTeamClientMsg = z.discriminatedUnion("type", [
    zTeamCreateMsg,
    zTeamSetRoomPropsMsg,
    zTeamJoinMsg,
    zTeamPlayGameMsg,
    zTeamKickMsg,
    zTeamTransferOwnerMsg,
    zTeamSwapTeamMsg,
    zTeamRosterActionMsg,
    zTeamCreateBattleRoyaleTeamMsg,
    zTeamJoinBattleRoyaleTeamMsg,
    zTeamJoinCurrentArenaGameMsg,
    zTeamChangeNameMsg,
    zTeamChangeOutfitMsg,
    zTeamLobbyChatSendMsg,
    zGameCompleteMsg,
    zKeepAliveMsg,
]);

export type ClientToServerTeamMsg =
    | TeamKeepAliveMsg
    | TeamJoinMsg
    | TeamChangeNameMsg
    | TeamChangeOutfitMsg
    | TeamLobbyChatSendMsg
    | TeamSetRoomPropsMsg
    | TeamCreateMsg
    | TeamKickMsg
    | TeamTransferOwnerMsg
    | TeamSwapTeamMsg
    | TeamRosterActionMsg
    | TeamCreateBattleRoyaleTeamMsg
    | TeamJoinBattleRoyaleTeamMsg
    | TeamJoinCurrentArenaGameMsg
    | TeamGameCompleteMsg
    | TeamPlayGameMsg;
