export const PrivateLobbyMiniGameIds = [
    "pvp",
    "gun_game",
    "battle_royale",
    "hide_and_seek",
    "infected",
    "among_us",
    "capture_the_flag",
    "king_of_the_hill",
    "domination",
    "bed_war",
    "plant_the_bomb",
    "zone_deathmatch",
    "color_tiles",
    "deadly_trails",
    "bot_duel_easy",
    "bot_duel_medium",
    "bot_duel_hard",
    "bot_duel_toxic",
] as const;

export type PrivateLobbyMiniGame = (typeof PrivateLobbyMiniGameIds)[number];
export function isBotDuelMiniGame(miniGame?: string): boolean {
    return (
        miniGame === "bot_duel_easy" ||
        miniGame === "bot_duel_medium" ||
        miniGame === "bot_duel_hard" ||
        miniGame === "bot_duel_toxic"
    );
}

export const DefaultPrivateLobbyMiniGame: PrivateLobbyMiniGame = "pvp";

/** Only standard two-team Deathmatch in Solo, Duo or Squad format. */
export function privateLobbyShowsMmr(
    arena: boolean,
    miniGame: PrivateLobbyMiniGame | undefined,
    teamCount: number,
    teamSize: number,
) {
    return (
        arena &&
        miniGame === "pvp" &&
        teamCount === 2 &&
        (teamSize === 1 || teamSize === 2 || teamSize === 4)
    );
}

/** Rated team balancing is useful in two-team Duo and Squad Deathmatch. */
export function privateLobbyAllowsMmrShuffle(
    arena: boolean,
    miniGame: PrivateLobbyMiniGame | undefined,
    teamCount: number,
    teamSize: number,
) {
    return privateLobbyShowsMmr(arena, miniGame, teamCount, teamSize) && teamSize > 1;
}

export const ArenaTeamIds = [
    "A",
    "B",
    "C",
    "D",
    "E",
    "F",
    "G",
    "H",
    "I",
    "J",
    "K",
    "L",
    "M",
    "N",
    "O",
] as const;
export type ArenaTeam = (typeof ArenaTeamIds)[number];
export const ArenaTeamCounts = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const;
export type ArenaTeamCount = (typeof ArenaTeamCounts)[number];
export const DefaultArenaTeamCount: ArenaTeamCount = 2;
export const MaxDeathmatchTeamCount = 4;
export const MaxZoneDeathmatchTeamCount = 15;
export const MaxArenaLobbyPlayers = 80;

export function capArenaTeamSize(teamSize: number, teamCount: number) {
    return Math.max(
        1,
        Math.min(teamSize, Math.floor(MaxArenaLobbyPlayers / Math.max(1, teamCount))),
    );
}

export const AmongUsImpostorCounts = [1, 2, 3] as const;
export type AmongUsImpostorCount = (typeof AmongUsImpostorCounts)[number];
export const DefaultAmongUsImpostorCount: AmongUsImpostorCount = 1;

export interface PrivateLobbyMiniGameDef {
    id: PrivateLobbyMiniGame;
    name: string;
    icon: string;
    singleTeam?: boolean;
    battleRoyale?: boolean;
    teamNames: Partial<Record<ArenaTeam, string>>;
}

export const PrivateLobbyMiniGameDefs = {
    bot_duel_easy: {
        id: "bot_duel_easy",
        name: "Bot Duel",
        icon: "/img/gui/crosshair.svg",
        singleTeam: true,
        teamNames: { A: "You vs Bot" },
    },
    bot_duel_medium: {
        id: "bot_duel_medium",
        name: "Bot Duel",
        icon: "/img/gui/crosshair.svg",
        singleTeam: true,
        teamNames: { A: "You vs Bot" },
    },
    bot_duel_hard: {
        id: "bot_duel_hard",
        name: "Bot Duel",
        icon: "/img/gui/crosshair.svg",
        singleTeam: true,
        teamNames: { A: "You vs Bot" },
    },
    bot_duel_toxic: {
        id: "bot_duel_toxic",
        name: "Bot Duel",
        icon: "/img/gui/crosshair.svg",
        singleTeam: true,
        teamNames: { A: "You vs Bot" },
    },
    gun_game: {
        id: "gun_game",
        name: "Gun Game",
        icon: "/img/loot/loot-weapon-m9.svg",
        singleTeam: true,
        teamNames: { A: "Players", B: "", C: "", D: "" },
    },
    pvp: {
        id: "pvp",
        name: "Deathmatch",
        icon: "/img/gui/crosshair.svg",
        teamNames: {
            A: "Team A",
            B: "Team B",
            C: "Team C",
            D: "Team D",
        },
    },
    battle_royale: {
        id: "battle_royale",
        name: "Battle Royale",
        icon: "/img/gui/skull.svg",
        battleRoyale: true,
        teamNames: {
            A: "Players",
            B: "",
            C: "",
            D: "",
        },
    },
    hide_and_seek: {
        id: "hide_and_seek",
        name: "PROP HUNT",
        icon: "/img/gui/eye.svg",
        teamNames: {
            A: "Hiders",
            B: "Seekers",
            C: "",
            D: "",
        },
    },
    infected: {
        id: "infected",
        name: "INFECTED",
        icon: "/img/gui/danger.svg",
        teamNames: {
            A: "Zombies",
            B: "Humans",
            C: "",
            D: "",
        },
    },
    among_us: {
        id: "among_us",
        name: "AMONG US",
        icon: "/img/gui/player-the-hunted.svg",
        singleTeam: true,
        teamNames: {
            A: "Players",
            B: "",
            C: "",
            D: "",
        },
    },
    capture_the_flag: {
        id: "capture_the_flag",
        name: "Capture the Flag",
        icon: "/img/gui/flag.svg",
        teamNames: {
            A: "Red",
            B: "Blue",
            C: "",
            D: "",
        },
    },
    king_of_the_hill: {
        id: "king_of_the_hill",
        name: "King of the Hill",
        icon: "/img/gui/crown.svg",
        teamNames: {
            A: "Red",
            B: "Blue",
            C: "",
            D: "",
        },
    },
    domination: {
        id: "domination",
        name: "Domination",
        icon: "/img/gui/target.svg",
        teamNames: {
            A: "Red",
            B: "Blue",
            C: "",
            D: "",
        },
    },
    bed_war: {
        id: "bed_war",
        name: "Bed War",
        icon: "/img/map/map-bed-01.svg",
        teamNames: {
            A: "Red",
            B: "Blue",
            C: "",
            D: "",
        },
    },
    plant_the_bomb: {
        id: "plant_the_bomb",
        name: "Bomb Defusal",
        icon: "/img/map/map-planted-bomb.svg",
        teamNames: {
            A: "Red",
            B: "Blue",
            C: "",
            D: "",
        },
    },
    zone_deathmatch: {
        id: "zone_deathmatch",
        name: "Respawn Deathmatch",
        icon: "/img/gui/gas.svg",
        singleTeam: true,
        teamNames: { A: "Players", B: "", C: "", D: "" },
    },
    color_tiles: {
        id: "color_tiles",
        name: "Color Tiles",
        icon: "/img/gui/color-tiles.svg",
        singleTeam: true,
        teamNames: { A: "Players", B: "", C: "", D: "" },
    },
    deadly_trails: {
        id: "deadly_trails",
        name: "Deadly Trails",
        icon: "/img/gui/deadly-trails.svg",
        singleTeam: true,
        teamNames: { A: "Players", B: "", C: "", D: "" },
    },
} satisfies Record<PrivateLobbyMiniGame, PrivateLobbyMiniGameDef>;

export function getPrivateLobbyMiniGameDef(miniGame?: string): PrivateLobbyMiniGameDef {
    return PrivateLobbyMiniGameDefs[
        isPrivateLobbyMiniGame(miniGame) ? miniGame : DefaultPrivateLobbyMiniGame
    ];
}

export function isPrivateLobbyMiniGame(
    miniGame: string | undefined,
): miniGame is PrivateLobbyMiniGame {
    return (
        !!miniGame && PrivateLobbyMiniGameIds.includes(miniGame as PrivateLobbyMiniGame)
    );
}

export function normalizeAmongUsImpostorCount(count: unknown): AmongUsImpostorCount {
    return AmongUsImpostorCounts.includes(count as AmongUsImpostorCount)
        ? (count as AmongUsImpostorCount)
        : DefaultAmongUsImpostorCount;
}

export function normalizeArenaTeamCount(
    count: unknown,
    maxTeamCount: number = MaxDeathmatchTeamCount,
): ArenaTeamCount {
    return ArenaTeamCounts.includes(count as ArenaTeamCount) &&
        (count as ArenaTeamCount) <= maxTeamCount
        ? (count as ArenaTeamCount)
        : DefaultArenaTeamCount;
}

export const PrivateLobbyZoneModes = [
    { id: "classic", name: "Classic" },
    { id: "rapid", name: "Rapid" },
    { id: "blitz", name: "Blitz" },
] as const;

export type PrivateLobbyZoneMode = (typeof PrivateLobbyZoneModes)[number]["id"];

export const PrivateLobbyZoneMiniGames: readonly PrivateLobbyMiniGame[] = [
    "pvp",
    "hide_and_seek",
    "infected",
    "zone_deathmatch",
];

export function privateLobbyMiniGameUsesZone(miniGame: PrivateLobbyMiniGame | undefined) {
    return !!miniGame && PrivateLobbyZoneMiniGames.includes(miniGame);
}

export const FreeForAllLobbyCapacity = 30;

export function isFreeForAllMiniGame(miniGame: PrivateLobbyMiniGame | undefined) {
    return (
        miniGame === "gun_game" ||
        miniGame === "zone_deathmatch" ||
        miniGame === "color_tiles" ||
        miniGame === "deadly_trails"
    );
}

export function isZoneDeathmatchTeams(
    miniGame: PrivateLobbyMiniGame | undefined,
    zoneDeathmatchTeams: boolean | undefined,
) {
    return miniGame === "zone_deathmatch" && !!zoneDeathmatchTeams;
}

export function isFreeForAllArena(
    miniGame: PrivateLobbyMiniGame | undefined,
    zoneDeathmatchTeams: boolean | undefined,
) {
    return (
        isFreeForAllMiniGame(miniGame) &&
        !isZoneDeathmatchTeams(miniGame, zoneDeathmatchTeams)
    );
}

export function getMaxArenaTeamCount(
    miniGame: PrivateLobbyMiniGame | undefined,
    zoneDeathmatchTeams: boolean | undefined,
) {
    return isZoneDeathmatchTeams(miniGame, zoneDeathmatchTeams)
        ? MaxZoneDeathmatchTeamCount
        : MaxDeathmatchTeamCount;
}

export function getArenaTeamCountOptions(
    miniGame: PrivateLobbyMiniGame | undefined,
    zoneDeathmatchTeams: boolean | undefined,
): ArenaTeamCount[] {
    const max = getMaxArenaTeamCount(miniGame, zoneDeathmatchTeams);
    return ArenaTeamCounts.filter((count) => count <= max);
}

export function privateLobbyUsesTeamCount(
    miniGame: PrivateLobbyMiniGame | undefined,
    zoneDeathmatchTeams: boolean | undefined,
) {
    return miniGame === "pvp" || isZoneDeathmatchTeams(miniGame, zoneDeathmatchTeams);
}

export function privateLobbyMiniGameUsesKnockdowns(
    miniGame: PrivateLobbyMiniGame | undefined,
) {
    return miniGame === "pvp";
}

export function privateLobbyMiniGameUsesRounds(
    miniGame: PrivateLobbyMiniGame | undefined,
) {
    return (
        miniGame === "pvp" ||
        miniGame === "zone_deathmatch" ||
        miniGame === "color_tiles" ||
        miniGame === "deadly_trails"
    );
}
