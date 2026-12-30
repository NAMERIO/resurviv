import { randomUUID } from "crypto";
import { and, eq, inArray } from "drizzle-orm";
import type { Hono } from "hono";
import { getCookie } from "hono/cookie";
import type { UpgradeWebSocket, WSContext } from "hono/ws";
import { normalizeDeathmatchFirstTo } from "../../shared/deathmatch/rounds";
import { GameObjectDefs } from "../../shared/defs/gameObjectDefs";
import { UnlockDefs } from "../../shared/defs/gameObjects/unlockDefs";
import { MapDefs } from "../../shared/defs/mapDefs";
import {
    type ArenaTeam,
    ArenaTeamIds,
    capArenaTeamSize,
    DefaultAmongUsImpostorCount,
    DefaultArenaTeamCount,
    DefaultPrivateLobbyMiniGame,
    FreeForAllLobbyCapacity,
    getMaxArenaTeamCount,
    isBotDuelMiniGame,
    isFreeForAllArena,
    isPrivateLobbyMiniGame,
    isZoneDeathmatchTeams,
    normalizeAmongUsImpostorCount,
    normalizeArenaTeamCount,
    privateLobbyAllowsMmrShuffle,
    privateLobbyMiniGameUsesKnockdowns,
    privateLobbyShowsMmr,
    privateLobbyUsesTeamCount,
} from "../../shared/defs/miniGame";
import {
    defaultMapSettings,
    mapSettingsKey,
    normalizeMapSettings,
} from "../../shared/defs/privateLobbyMap";
import {
    emptyStartingGuns,
    normalizeStartingGuns,
    startingGunsKey,
} from "../../shared/defs/startingGuns";
import { GameConfig, TeamMode } from "../../shared/gameConfig";
import type { FindGameError } from "../../shared/types/api";
import {
    type ClientRoomData,
    type ClientToServerTeamMsg,
    type RoomData,
    type ServerToClientTeamMsg,
    type TeamErrorMsg,
    type TeamMenuErrorType,
    type TeamMenuPlayer,
    type TeamPlayGameMsg,
    zTeamClientMsg,
} from "../../shared/types/team";
import { assert, util } from "../../shared/utils/util";
import type { ApiServer } from "./api/apiServer";
import { validateSessionToken } from "./api/auth";
import {
    LobbyMmrRefresh,
    type LobbyMmrSnapshot,
    lobbyMmrValue,
    onLobbyMmrSeasonChange,
    readLobbyMmr,
    readLobbyShuffleRatings,
} from "./api/competitive/lobbyMmr";
import { readSnapshot } from "./api/competitive/store";
import { db } from "./api/db";
import { itemsTable } from "./api/db/schema";
import { hashIp, isBanned } from "./api/routes/private/ModerationRouter";
import { Config } from "./config";
import {
    getPrivateLobbyMiniGameMapName,
    isBattleRoyaleMiniGame,
    isSingleTeamMiniGame,
} from "./game/privateLobbyMiniGames";
import { applyArenaMmrShuffle, applyArenaRosterAction } from "./utils/arenaRoster";
import { ServerLogger } from "./utils/logger";
import { getFindGamePlayerData } from "./utils/playerData";
import {
    getHonoIp,
    HTTPRateLimit,
    isBehindProxy,
    validateUserName,
    verifyTurnsStile,
    WebSocketRateLimit,
} from "./utils/serverHelpers";
import type { FindGamePrivateBody } from "./utils/types";

interface SocketData {
    rateLimit: Record<symbol, number>;
    player?: Player;
    ip: string;
    ipCounted?: boolean;
}

const DefaultUnlocks = new Set<string>(UnlockDefs.unlock_default.unlocks);

const LobbyRejoinGraceMs = 60 * 1000;
const InGameRejoinGraceMs = 30 * 60 * 1000;
const FindGameTimeoutMs = 75 * 1000;
const SocketCloseRemoved = 4000;
const SocketCloseReplaced = 4001;
const SocketCloseKeepAliveTimeout = 4002;

function isIntentionalClose(code: number | undefined) {
    return code === 1000 || code === 1001 || code === 1005;
}

class Player {
    room?: Room;

    readonly rejoinToken = randomUUID();
    connected = true;
    disconnectedAt = 0;
    rejoinTimeout?: ReturnType<typeof setTimeout>;

    name = "Player";
    outfit = "outfitBase";
    melee = "fists";
    playerIcon = "emote_surviv";
    clanName = "";
    clanTagColor = "";
    private cosmeticsRequestId = 0;

    inGame = false;
    inactive = false;
    gameId = "";

    get isLeader() {
        // first player is always leader
        return !!this.room && this.room.players[0] == this;
    }

    get playerId() {
        return this.room ? this.room.players.indexOf(this) : -1;
    }

    get data(): TeamMenuPlayer {
        return {
            name: this.name,
            accountSlug: this.room?.data.arena
                ? this.accountSlug || undefined
                : undefined,
            inGame: this.inGame,
            isLeader: this.isLeader,
            playerId: this.playerId,
            outfit: this.outfit,
            melee: this.melee,
            playerIcon: this.playerIcon,
            clanName: this.clanName,
            clanTagColor: this.clanTagColor,
        };
    }

    lastMsgTime = Date.now();
    lastServerKeepAliveTime = 0;

    disconnectTimeout: ReturnType<typeof setTimeout>;

    encodedIp: string;

    constructor(
        public socket: WSContext<SocketData>,
        public teamMenu: TeamMenu,
        public userId: string | null,
        public accountSlug: string,
        public ip: string,
    ) {
        this.encodedIp = hashIp(ip);
        // disconnect if didn't join a room in 5 seconds
        this.disconnectTimeout = setTimeout(() => {
            if (!this.room) {
                this.socket.close();
            }
        }, 5000);
    }

    setName(name: string) {
        this.name = validateUserName(name).validName;
    }

    async setCosmetics(cosmetics: {
        outfit?: string;
        melee?: string;
        playerIcon?: string;
    }) {
        const requestId = ++this.cosmeticsRequestId;
        const { outfit, melee, playerIcon } = cosmetics;
        const lockedTypes = [outfit, melee, playerIcon].filter(
            (type): type is string =>
                !!type && !!GameObjectDefs[type] && !DefaultUnlocks.has(type),
        );
        const ownedTypes = new Set<string>();

        if (this.userId && lockedTypes.length > 0) {
            try {
                const items = await db
                    .select({ type: itemsTable.type })
                    .from(itemsTable)
                    .where(
                        and(
                            eq(itemsTable.userId, this.userId),
                            inArray(itemsTable.type, lockedTypes),
                        ),
                    );
                for (const item of items) ownedTypes.add(item.type);
            } catch (err) {
                this.teamMenu.logger.warn("Failed to verify lobby cosmetics:", err);
            }
            if (requestId !== this.cosmeticsRequestId) return;
        }

        const ifUnlocked = (type?: string) =>
            type && (DefaultUnlocks.has(type) || ownedTypes.has(type)) ? type : undefined;

        this.setOutfit(ifUnlocked(outfit));
        this.setMelee(ifUnlocked(melee));
        this.setPlayerIcon(ifUnlocked(playerIcon));
        this.room?.sendState();
    }

    setOutfit(outfit?: string) {
        this.outfit =
            outfit && GameObjectDefs[outfit]?.type === "outfit" ? outfit : "outfitBase";
    }

    setMelee(melee?: string) {
        this.melee = melee && GameObjectDefs[melee]?.type === "melee" ? melee : "fists";
    }

    setPlayerIcon(playerIcon?: string) {
        this.playerIcon =
            playerIcon && GameObjectDefs[playerIcon]?.type === "emote"
                ? playerIcon
                : "emote_surviv";
    }

    send<T extends ServerToClientTeamMsg["type"]>(
        type: T,
        data: (ServerToClientTeamMsg & { type: T })["data"],
    ) {
        if (!this.connected) return;
        try {
            this.socket.send(
                JSON.stringify({
                    type,
                    data,
                }),
            );
        } catch (err) {
            this.teamMenu.logger.warn(`Failed to send ${type} to ${this.name}:`, err);
        }
    }
}

class Room {
    static readonly MaxArenaSpectators = Number.MAX_SAFE_INTEGER;
    players: Player[] = [];
    arenaTeams = new Map<Player, ArenaTeam>();
    arenaSpectators = new Set<Player>();
    battleRoyaleTeams = new Map<Player, string>();
    battleRoyaleArenaReachedMaxPlayers = false;
    currentArenaGameId = "";

    data: RoomData = {
        roomUrl: "",
        findingGame: false,
        lastError: "",
        region: "",
        autoFill: false,
        enabledGameModeIdxs: [],
        gameModeIdx: 1,
        maxPlayers: 4,
        captchaEnabled: false,
        arena: false,
        teamsLocked: false,
        teamCount: DefaultArenaTeamCount,
        deathmatchFirstTo: 1,
        miniGame: DefaultPrivateLobbyMiniGame,
        amongUsImpostorCount: DefaultAmongUsImpostorCount,
        disableAirstrikes: false,
        movingZone: false,
        zoneMode: "classic",
        disablePerks: false,
        disableLooting: false,
        noLoot: false,
        knockdowns: false,
        zoneDeathmatchTeams: false,
        showEnemiesOnMap: true,
        startingGuns: emptyStartingGuns(),
        mapSettings: defaultMapSettings(),
    };

    arenaOwnerKey?: string;
    arenaWarmupKey = "";

    constructor(
        public teamMenu: TeamMenu,
        public id: string,
        initialData: ClientRoomData,
    ) {
        this.data.roomUrl = `#${id}`;
        this.data.arena = !!initialData.arena;
        this.data.enabledGameModeIdxs = this.data.arena
            ? teamMenu.allowedArenaGameModeIdxs()
            : teamMenu.allowedGameModeIdxs();
        this.data.captchaEnabled = teamMenu.server.captchaEnabled;

        this.setProps(initialData);
    }

    addPlayer(
        player: Player,
        opts?: {
            preferredTeam?: ArenaTeam;
            spectator?: boolean;
            battleRoyaleTeamCode?: string;
        },
    ): { ok: true } | { ok: false; error: TeamMenuErrorType } {
        if (this.data.arena && isBotDuelMiniGame(this.data.miniGame)) {
            if (this.players.length) opts = { ...opts, spectator: true };
        }
        if (!this.data.arena && this.players.length >= this.data.maxPlayers) {
            return { ok: false, error: "join_full" };
        }

        if (this.data.arena && this.isBattleRoyaleArena()) {
            if (opts?.spectator) {
                this.arenaSpectators.add(player);
                this.battleRoyaleTeams.delete(player);
            } else if (
                this.getBattleRoyaleArenaActivePlayerCount() >= this.data.maxPlayers
            ) {
                return { ok: false, error: "join_full" };
            } else if (opts?.battleRoyaleTeamCode) {
                const teamRes = this.setBattleRoyaleTeam(
                    player,
                    opts.battleRoyaleTeamCode,
                );
                if (!teamRes.ok) return teamRes;
            }
            if (
                !opts?.spectator &&
                this.getBattleRoyaleArenaActivePlayerCount() + 1 >= this.data.maxPlayers
            ) {
                this.battleRoyaleArenaReachedMaxPlayers = true;
            }
        } else if (this.data.arena) {
            const cap = this.getArenaTeamCapacity();
            const spectatorsFull =
                this.getArenaSpectatorCount() >= Room.MaxArenaSpectators;

            if (this.isSingleTeamArena()) {
                if (opts?.spectator) {
                    if (spectatorsFull) {
                        return { ok: false, error: "spectator_full" };
                    }
                    this.arenaSpectators.add(player);
                } else if (this.getArenaTeamPlayerCount("A") >= cap) {
                    this.arenaSpectators.add(player);
                } else {
                    this.arenaTeams.set(player, "A");
                }
            } else if (
                opts?.spectator ||
                this.data.teamsLocked ||
                !opts?.preferredTeam ||
                !this.isActiveArenaTeam(opts.preferredTeam)
            ) {
                if (spectatorsFull) {
                    return { ok: false, error: "spectator_full" };
                }
                this.arenaSpectators.add(player);
            } else if (opts?.preferredTeam) {
                if (this.getArenaTeamPlayerCount(opts.preferredTeam) >= cap) {
                    if (spectatorsFull) {
                        return { ok: false, error: "spectator_full" };
                    }
                    this.arenaSpectators.add(player);
                } else {
                    this.arenaTeams.set(player, opts.preferredTeam);
                }
            } else {
                const team = this.getNextArenaTeam();
                if (!team) {
                    this.arenaSpectators.add(player);
                } else {
                    this.arenaTeams.set(player, team);
                }
            }
        } else if (this.players.length >= this.data.maxPlayers) {
            return { ok: false, error: "join_full" };
        }

        this.players.push(player);
        player.room = this;

        clearTimeout(player.disconnectTimeout);

        this.sendState();
        return { ok: true };
    }

    onMsg(player: Player, msg: ClientToServerTeamMsg) {
        if (player.room !== this) return;

        player.lastMsgTime = Date.now();
        switch (msg.type) {
            case "changeName": {
                player.setName(msg.data.name);
                this.sendState();
                break;
            }
            case "changeOutfit": {
                void player.setCosmetics(msg.data);
                break;
            }
            case "lobbyChat": {
                this.sendLobbyChat(player, msg.data.message);
                break;
            }
            case "keepAlive": {
                if (typeof msg.data?.inactive === "boolean") {
                    player.inactive = msg.data.inactive;
                }
                break;
            }
            case "gameComplete": {
                if (!player.inGame) {
                    this.sendState();
                    break;
                }
                player.inGame = false;
                this.data.findingGame = false;
                this.data.lastError = "";
                if (this.data.arena) {
                    if (this.isBattleRoyaleArena() && player.isLeader) {
                        this.endBattleRoyaleArenaRoundForOwner();
                        break;
                    }
                    if (this.hasConnectedPlayersInGame()) {
                        this.sendState();
                        break;
                    }
                    this.endArenaRound();
                    break;
                }
                this.sendState();
                break;
            }
            case "setRoomProps": {
                if (!player.isLeader) break;
                this.setProps(msg.data);
                break;
            }
            case "kick": {
                if (!player.isLeader) break;
                this.kick(msg.data.playerId);
                break;
            }
            case "transferOwner": {
                if (!this.data.arena || !player.isLeader) break;
                this.transferOwnership(msg.data.playerId);
                break;
            }
            case "swapTeam": {
                if (!this.data.arena) break;
                if (this.data.findingGame || this.hasConnectedPlayersInGame()) break;

                const targetPlayer = this.players[msg.data.playerId];
                if (!targetPlayer) break;
                if (targetPlayer !== player && !player.isLeader) break;
                if (
                    targetPlayer === player &&
                    this.data.teamsLocked &&
                    !player.isLeader
                ) {
                    break;
                }

                if (isBotDuelMiniGame(this.data.miniGame)) break;
                if (msg.data.team === "spectator") {
                    if (this.isArenaSpectator(targetPlayer)) {
                        break;
                    }
                    if (this.getArenaSpectatorCount() >= Room.MaxArenaSpectators) {
                        player.send("error", { type: "spectator_full" });
                        break;
                    }
                    this.arenaTeams.delete(targetPlayer);
                    this.arenaSpectators.add(targetPlayer);
                    this.sendState();
                    break;
                }

                if (!this.isActiveArenaTeam(msg.data.team)) {
                    break;
                }

                const targetTeam = this.isSingleTeamArena() ? "A" : msg.data.team;

                if (msg.data.team === "B" && this.isSingleTeamArena()) {
                    break;
                }

                if (
                    !this.isArenaSpectator(targetPlayer) &&
                    this.getPlayerTeam(targetPlayer) === targetTeam
                ) {
                    break;
                }

                if (
                    this.getPlayerTeam(targetPlayer) !== targetTeam &&
                    this.getArenaTeamPlayerCount(targetTeam) >=
                        this.getArenaTeamCapacity()
                ) {
                    player.send("error", { type: "team_full" });
                    break;
                }

                this.arenaSpectators.delete(targetPlayer);
                this.arenaTeams.set(targetPlayer, targetTeam);
                this.sendState();
                break;
            }
            case "rosterAction": {
                if (msg.data.action === "mmrShuffle") {
                    void this.shuffleArenaByMmr(player);
                } else if (applyArenaRosterAction(this, player, msg.data.action)) {
                    if (this.data.lastError === "mmr_shuffle_unavailable")
                        this.data.lastError = "";
                    this.sendState();
                }
                break;
            }
            case "createBattleRoyaleTeam": {
                if (!this.isBattleRoyaleArena()) break;
                if (
                    this.data.findingGame ||
                    player.inGame ||
                    this.arenaSpectators.has(player)
                ) {
                    break;
                }
                this.createBattleRoyaleTeamForPlayer(player);
                this.sendState();
                break;
            }
            case "joinBattleRoyaleTeam": {
                if (!this.isBattleRoyaleArena()) break;
                if (
                    this.data.findingGame ||
                    player.inGame ||
                    this.arenaSpectators.has(player)
                ) {
                    break;
                }
                const joinRes = this.setBattleRoyaleTeam(player, msg.data.teamCode);
                if (!joinRes.ok) {
                    player.send("error", { type: joinRes.error });
                    break;
                }
                this.sendState();
                break;
            }
            case "joinCurrentArenaGame": {
                if (
                    (!this.isBattleRoyaleArena() &&
                        !(
                            isBotDuelMiniGame(this.data.miniGame) &&
                            this.isArenaSpectator(player) &&
                            !player.inGame
                        )) ||
                    !this.currentArenaGameId ||
                    (!this.data.findingGame && !this.players.some((p) => p.inGame))
                ) {
                    break;
                }
                this.joinArenaPlayersToCurrentGame(
                    [player],
                    this.isArenaSpectator(player),
                ).catch((err) => {
                    this.teamMenu.logger.error(
                        `joinCurrentArenaGame failed for room ${this.id}:`,
                        err,
                    );
                });
                break;
            }
            case "playGame": {
                if (
                    (this.data.arena ||
                        this.isBattleRoyaleMode() ||
                        this.isBattleRoyaleArena()) &&
                    !player.isLeader
                ) {
                    break;
                }
                this.findGame(msg.data, player).catch((err) => {
                    this.teamMenu.logger.error(
                        `findGame failed for room ${this.id}:`,
                        err,
                    );
                    this.findGameGeneration++;
                    this.findGamePendingSince = 0;
                    this.failFindGame("find_game_error", undefined);
                });
                break;
            }
        }
    }

    setProps(props: ClientRoomData) {
        if (this.data.lastError === "mmr_shuffle_unavailable") this.data.lastError = "";
        let region = props.region;
        if (!(region in Config.regions)) {
            region = Object.keys(Config.regions)[0];
        }
        this.data.region = region;

        let gameModeIdx = props.gameModeIdx;

        const modes = this.teamMenu.server.modes;

        if (!this.data.enabledGameModeIdxs.includes(gameModeIdx)) {
            // we don't allow creating teams if there's no valid team mode
            // so this will never be -1
            gameModeIdx = this.data.enabledGameModeIdxs[0];
        }

        this.data.gameModeIdx = gameModeIdx;

        this.data.miniGame =
            this.data.arena && isPrivateLobbyMiniGame(props.miniGame)
                ? props.miniGame
                : DefaultPrivateLobbyMiniGame;
        this.data.zoneDeathmatchTeams =
            this.data.arena &&
            isZoneDeathmatchTeams(this.data.miniGame, props.zoneDeathmatchTeams);
        this.data.teamCount =
            this.data.arena &&
            privateLobbyUsesTeamCount(this.data.miniGame, this.data.zoneDeathmatchTeams)
                ? normalizeArenaTeamCount(
                      props.teamCount,
                      getMaxArenaTeamCount(
                          this.data.miniGame,
                          this.data.zoneDeathmatchTeams,
                      ),
                  )
                : DefaultArenaTeamCount;
        if (this.data.arena) {
            const wantsBattleRoyale = isBattleRoyaleMiniGame(this.data.miniGame);
            const selectedModeIsBattleRoyale =
                !!modes[gameModeIdx]?.mapName.startsWith("br_");
            if (wantsBattleRoyale !== selectedModeIsBattleRoyale) {
                const fallbackModeIdx = this.data.enabledGameModeIdxs.find((idx) => {
                    const mode = modes[idx];
                    return !!mode && mode.mapName.startsWith("br_") === wantsBattleRoyale;
                });
                if (fallbackModeIdx !== undefined) {
                    gameModeIdx = fallbackModeIdx;
                    this.data.gameModeIdx = gameModeIdx;
                }
            }
            if (
                (this.data.miniGame === "capture_the_flag" ||
                    this.data.miniGame === "king_of_the_hill" ||
                    this.data.miniGame === "domination" ||
                    this.data.miniGame === "bed_war" ||
                    this.data.miniGame === "plant_the_bomb" ||
                    this.data.zoneDeathmatchTeams) &&
                modes[gameModeIdx]?.teamMode === TeamMode.Solo
            ) {
                const fallbackModeIdx = this.data.enabledGameModeIdxs.find((idx) => {
                    const mode = modes[idx];
                    return (
                        !!mode &&
                        !mode.mapName.startsWith("br_") &&
                        mode.teamMode !== TeamMode.Solo
                    );
                });
                if (fallbackModeIdx !== undefined) {
                    gameModeIdx = fallbackModeIdx;
                    this.data.gameModeIdx = gameModeIdx;
                }
            }
        }
        this.data.deathmatchFirstTo = normalizeDeathmatchFirstTo(props.deathmatchFirstTo);
        this.data.amongUsImpostorCount = normalizeAmongUsImpostorCount(
            props.amongUsImpostorCount,
        );
        this.data.maxPlayers = this.data.arena
            ? this.isBattleRoyaleArena()
                ? 80
                : this.getArenaTeamCapacity() * this.getArenaTeamCountLimit()
            : modes[gameModeIdx].teamMode;
        this.data.autoFill = false;
        this.data.teamsLocked = this.data.arena ? !!props.teamsLocked : false;
        this.data.disableAirstrikes = this.data.arena ? !!props.disableAirstrikes : false;
        this.data.movingZone = this.data.arena ? !!props.movingZone : false;
        this.data.zoneMode = (this.data.arena && props.zoneMode) || "classic";
        this.data.disablePerks = this.data.arena ? !!props.disablePerks : false;
        this.data.disableLooting = this.data.arena ? !!props.disableLooting : false;
        this.data.noLoot = this.data.arena ? !!props.noLoot : false;
        this.data.knockdowns =
            this.data.arena &&
            privateLobbyMiniGameUsesKnockdowns(this.data.miniGame) &&
            !!props.knockdowns;
        this.data.showEnemiesOnMap = this.data.arena
            ? props.showEnemiesOnMap !== false
            : true;
        this.data.startingGuns = this.data.arena
            ? normalizeStartingGuns(props.startingGuns)
            : emptyStartingGuns();
        if (this.data.arena && isBotDuelMiniGame(this.data.miniGame)) {
            this.data.disableAirstrikes = true;
            this.data.disablePerks = true;
            this.data.disableLooting = true;
            this.data.noLoot = false;
        }
        this.data.mapSettings = this.data.arena
            ? normalizeMapSettings(props.mapSettings)
            : defaultMapSettings();

        if (this.data.arena && !this.isBattleRoyaleArena()) {
            this.moveInactiveArenaTeamsToSpectators();
        }

        // kick players that don't fit on the new max players
        if (!this.data.arena) {
            while (this.players.length > this.data.maxPlayers) {
                this.kick(this.players.length - 1);
            }
        } else if (this.isBattleRoyaleArena()) {
            while (this.players.length > this.data.maxPlayers) {
                this.kick(this.players.length - 1);
            }
        }

        this.rebalanceArenaTeams();
        this.queueArenaWarmup();

        this.sendState();
    }

    sendLobbyChat(player: Player, message: string) {
        if (!this.data.arena) {
            return;
        }

        const text = message.trim();
        if (!text) {
            return;
        }

        const data = {
            playerId: player.playerId,
            name: player.name,
            playerIcon: player.playerIcon,
            clanName: player.clanName.trim() || undefined,
            clanTagColor: player.clanTagColor,
            message: text,
            timestamp: Date.now(),
        };

        for (const target of this.players) {
            target.send("lobbyChat", data);
        }
    }

    queueArenaWarmup() {
        if (!this.data.arena) return;
        const mode = this.teamMenu.server.modes[this.data.gameModeIdx];
        if (!mode) return;
        const mapName =
            getPrivateLobbyMiniGameMapName(this.data.miniGame) ?? mode.mapName;
        const warmupKey = `${this.data.region}:${mapName}:${mode.teamMode}:${this.data.miniGame}:${this.data.amongUsImpostorCount}:${this.data.disableAirstrikes}:${this.data.movingZone}:${this.data.zoneMode}:${this.data.disablePerks}:${this.data.disableLooting}:${this.data.noLoot}:${this.data.knockdowns}:${this.data.zoneDeathmatchTeams}:${this.data.showEnemiesOnMap}:${this.data.deathmatchFirstTo}:${startingGunsKey(this.data.startingGuns)}:${mapSettingsKey(this.data.mapSettings)}`;
        if (this.arenaWarmupKey === warmupKey) return;
        this.arenaWarmupKey = warmupKey;
        void this.teamMenu.server
            .findGame({
                region: this.data.region,
                version: GameConfig.protocolVersion,
                autoFill: false,
                mapName,
                teamMode: this.isFreeForAllArena() ? 1 : mode.teamMode,
                arenaPrivate: true,
                miniGame: this.data.miniGame,
                amongUsImpostorCount:
                    this.data.miniGame === "among_us"
                        ? this.data.amongUsImpostorCount
                        : undefined,
                disableAirstrikes: this.data.disableAirstrikes,
                movingZone: this.data.movingZone,
                zoneMode: this.data.zoneMode,
                disablePerks: this.data.disablePerks,
                disableLooting: this.data.disableLooting,
                noLoot: this.data.noLoot,
                knockdowns: this.data.knockdowns,
                showEnemiesOnMap: this.data.showEnemiesOnMap,
                deathmatchFirstTo: this.data.deathmatchFirstTo,
                startingGuns: this.data.startingGuns,
                mapSettings: this.data.mapSettings,
                groupHash: this.id,
                playerData: [],
            } satisfies FindGamePrivateBody)
            .then((res) => {
                if ("error" in res) {
                    this.arenaWarmupKey = "";
                }
            })
            .catch((err) => {
                this.arenaWarmupKey = "";
                this.teamMenu.logger.warn(
                    `Arena warmup failed for room ${this.id}:`,
                    err,
                );
            });
    }

    kick(playerId: number) {
        const player = this.players[playerId];
        if (!player) return;

        player.send("kicked", {});

        this.removePlayer(player);
    }

    transferOwnership(playerId: number) {
        const nextOwner = this.players[playerId];
        if (!this.data.arena || !nextOwner || nextOwner.isLeader) return;

        this.players.splice(playerId, 1);
        this.players.unshift(nextOwner);
        this.arenaOwnerKey = nextOwner.userId || nextOwner.encodedIp;
        this.sendState();
    }

    onPlayerSocketLost(player: Player) {
        if (player.room !== this) return;
        player.connected = false;
        player.disconnectedAt = Date.now();
        clearTimeout(player.rejoinTimeout);
        const graceMs = player.inGame ? InGameRejoinGraceMs : LobbyRejoinGraceMs;
        player.rejoinTimeout = setTimeout(() => {
            if (player.room === this && !player.connected) {
                this.teamMenu.logger.info(
                    `Removing ${player.name} from room ${this.id}: did not reconnect in time`,
                );
                this.removePlayer(player);
            }
        }, graceMs);
    }

    rejoinPlayer(player: Player, socket: WSContext<SocketData>) {
        const oldSocket = player.socket;
        clearTimeout(player.rejoinTimeout);
        player.rejoinTimeout = undefined;
        player.socket = socket;
        player.connected = true;
        player.lastMsgTime = Date.now();
        player.lastServerKeepAliveTime = 0;
        socket.raw!.player = player;

        if (oldSocket !== socket) {
            if (oldSocket.raw) oldSocket.raw.player = undefined;
            try {
                oldSocket.close(SocketCloseReplaced, "replaced");
            } catch {}
        }

        this.sendState();
    }

    removePlayer(player: Player) {
        const wasLeader = this.players[0] === player;

        if (!util.removeFrom(this.players, player)) {
            return;
        }

        clearTimeout(player.rejoinTimeout);
        player.rejoinTimeout = undefined;
        this.arenaTeams.delete(player);
        this.arenaSpectators.delete(player);
        this.battleRoyaleTeams.delete(player);
        player.room = undefined;
        this.teamMenu.untrackPlayerIp(player);
        if (player.socket.raw) player.socket.raw.player = undefined;
        try {
            player.socket.close(SocketCloseRemoved, "removed");
        } catch {}
        player.connected = false;

        // Keep arena ownership aligned with current leader after owner leaves.
        if (this.data.arena && wasLeader) {
            const nextLeader = this.players[0];
            this.arenaOwnerKey = nextLeader
                ? nextLeader.userId || nextLeader.encodedIp
                : undefined;
            if (this.isBattleRoyaleArena()) {
                this.resetBattleRoyaleArenaRoundState();
            }
        }

        if (!this.players.length) {
            this.teamMenu.removeRoom(this);
            return;
        }

        if (!this.repairStaleRoundState()) {
            this.sendState();
        }
    }

    hasConnectedPlayersInGame() {
        return this.players.some((p) => p.inGame && p.connected);
    }

    handOffLeaderIfAway(now: number) {
        const leader = this.players[0];
        if (!leader || leader.connected) return;
        if (now - leader.disconnectedAt < LobbyRejoinGraceMs) return;
        const nextLeader = this.players.find((p) => p.connected);
        if (!nextLeader) return;

        util.removeFrom(this.players, nextLeader);
        this.players.unshift(nextLeader);
        if (this.data.arena) {
            this.arenaOwnerKey = nextLeader.userId || nextLeader.encodedIp;
        }
        this.teamMenu.logger.info(
            `Room ${this.id}: leader ${leader.name} is away, ${nextLeader.name} is now leader`,
        );
        this.sendState();
    }

    repairStaleRoundState() {
        if (
            !this.data.findingGame ||
            this.findGamePendingSince ||
            this.hasConnectedPlayersInGame()
        ) {
            return false;
        }
        if (this.data.arena) {
            this.endArenaRound();
        } else {
            this.data.findingGame = false;
            this.sendState();
        }
        return true;
    }

    checkFindGameTimeout(now: number) {
        if (!this.findGamePendingSince) return;
        if (now - this.findGamePendingSince < FindGameTimeoutMs) return;
        this.teamMenu.logger.warn(`Find game timed out for room ${this.id}`);
        this.findGameGeneration++;
        this.findGamePendingSince = 0;
        this.data.findingGame = false;
        this.data.lastError = "find_game_error";
        this.sendState();
    }

    endArenaRound() {
        // Keep private arena lobbies alive between rounds.
        this.data.findingGame = false;
        this.data.lastError = "";
        this.resetBattleRoyaleArenaRoundState();
        for (const player of this.players) {
            player.inGame = false;
        }
        this.sendState();
    }

    endBattleRoyaleArenaRoundForOwner() {
        this.data.findingGame = false;
        this.data.lastError = "";
        this.resetBattleRoyaleArenaRoundState();
        this.sendState();
    }

    resetBattleRoyaleArenaRoundState() {
        this.currentArenaGameId = "";
        this.battleRoyaleArenaReachedMaxPlayers = false;
        this.data.findingGame = false;
    }

    findGameCooldown = 0;

    getArenaTeamCapacity() {
        if (isBotDuelMiniGame(this.data.miniGame)) return 1;
        if (this.isFreeForAllArena()) return FreeForAllLobbyCapacity;
        const mode = this.teamMenu.server.modes[this.data.gameModeIdx];
        const cap = Math.max(1, mode?.teamMode ?? 2);
        const miniGameMapName = getPrivateLobbyMiniGameMapName(this.data.miniGame);
        if (this.isSingleTeamArena() && miniGameMapName && miniGameMapName in MapDefs) {
            return Math.min(cap, MapDefs[miniGameMapName].gameMode.maxPlayers);
        }
        return capArenaTeamSize(cap, this.getArenaTeamCountLimit());
    }

    getBattleRoyaleTeamCapacity() {
        const mode = this.teamMenu.server.modes[this.data.gameModeIdx];
        return Math.max(1, mode?.teamMode ?? 1);
    }

    getAmongUsRequiredPlayerCount() {
        return this.data.amongUsImpostorCount * 2 + 1;
    }

    getPlayerTeam(player: Player): ArenaTeam | undefined {
        return this.arenaTeams.get(player);
    }

    getActiveArenaTeams(): ArenaTeam[] {
        if (this.isSingleTeamArena()) return ["A"];
        if (
            !privateLobbyUsesTeamCount(this.data.miniGame, this.data.zoneDeathmatchTeams)
        ) {
            return ["A", "B"];
        }
        return ArenaTeamIds.slice(0, this.data.teamCount);
    }

    getArenaTeamCountLimit() {
        return this.getActiveArenaTeams().length;
    }

    isActiveArenaTeam(team: unknown): team is ArenaTeam {
        return this.getActiveArenaTeams().includes(team as ArenaTeam);
    }

    moveInactiveArenaTeamsToSpectators() {
        for (const p of this.players) {
            const currentTeam = this.arenaTeams.get(p);
            if (!currentTeam || this.isActiveArenaTeam(currentTeam)) continue;
            this.arenaTeams.delete(p);
            this.arenaSpectators.add(p);
        }
    }

    isSingleTeamArena() {
        return (
            this.data.arena &&
            isSingleTeamMiniGame(this.data.miniGame) &&
            !isZoneDeathmatchTeams(this.data.miniGame, this.data.zoneDeathmatchTeams)
        );
    }

    isFreeForAllArena() {
        return isFreeForAllArena(this.data.miniGame, this.data.zoneDeathmatchTeams);
    }

    isArenaSpectator(player: Player) {
        return this.arenaSpectators.has(player);
    }

    getArenaSpectatorCount() {
        let count = 0;
        for (const p of this.players) {
            if (this.arenaSpectators.has(p)) count++;
        }
        return count;
    }

    getBattleRoyaleArenaPlayerCount() {
        let count = 0;
        for (const p of this.players) {
            if (p.inGame) continue;
            if (!this.arenaSpectators.has(p)) count++;
        }
        return count;
    }

    getBattleRoyaleArenaActivePlayerCount() {
        let count = 0;
        for (const p of this.players) {
            if (!this.arenaSpectators.has(p)) count++;
        }
        return count;
    }

    getBattleRoyaleArenaTeamCount() {
        const teamCodes = new Set<string>();
        let unassignedPlayers = 0;
        for (const p of this.players) {
            if (this.arenaSpectators.has(p)) continue;
            const teamCode = this.battleRoyaleTeams.get(p);
            if (teamCode) {
                teamCodes.add(teamCode);
            } else {
                unassignedPlayers++;
            }
        }
        return teamCodes.size + unassignedPlayers;
    }

    getBattleRoyaleArenaRequiredPlayerCount() {
        return 2;
    }

    validateBattleRoyaleArenaStart(): TeamMenuErrorType | undefined {
        if (!this.isBattleRoyaleArena()) return undefined;
        if (
            this.getBattleRoyaleArenaActivePlayerCount() <
            this.getBattleRoyaleArenaRequiredPlayerCount()
        ) {
            return "br_need_players";
        }
        if (this.getBattleRoyaleArenaTeamCount() < 2) {
            return "br_need_players";
        }
    }

    normalizeBattleRoyaleTeamCode(rawCode: string) {
        return rawCode.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    }

    battleRoyaleTeamExists(teamCode: string) {
        for (const code of this.battleRoyaleTeams.values()) {
            if (code === teamCode) return true;
        }
        return false;
    }

    generateBattleRoyaleTeamCode() {
        let teamCode = this.normalizeBattleRoyaleTeamCode(generateTeamCode(4));
        while (this.battleRoyaleTeamExists(teamCode)) {
            teamCode = this.normalizeBattleRoyaleTeamCode(generateTeamCode(4));
        }
        return teamCode;
    }

    getBattleRoyaleTeamCount(teamCode: string) {
        let count = 0;
        for (const p of this.players) {
            if (
                this.battleRoyaleTeams.get(p) === teamCode &&
                !this.arenaSpectators.has(p)
            ) {
                count++;
            }
        }
        return count;
    }

    createBattleRoyaleTeamForPlayer(player: Player) {
        const teamCode = this.generateBattleRoyaleTeamCode();
        this.arenaSpectators.delete(player);
        this.battleRoyaleTeams.set(player, teamCode);
        return teamCode;
    }

    setBattleRoyaleTeam(
        player: Player,
        rawCode: string,
        requireExisting = true,
    ): { ok: true } | { ok: false; error: TeamMenuErrorType } {
        const teamCode = this.normalizeBattleRoyaleTeamCode(rawCode);
        if (teamCode.length !== 4) {
            return { ok: false, error: "team_full" };
        }
        if (requireExisting && !this.battleRoyaleTeamExists(teamCode)) {
            return { ok: false, error: "join_not_found" };
        }

        const currentTeam = this.battleRoyaleTeams.get(player);
        const currentTeamCount = currentTeam === teamCode ? 1 : 0;
        if (
            this.getBattleRoyaleTeamCount(teamCode) - currentTeamCount >=
            this.getBattleRoyaleTeamCapacity()
        ) {
            return { ok: false, error: "team_full" };
        }

        this.arenaSpectators.delete(player);
        this.battleRoyaleTeams.set(player, teamCode);
        return { ok: true };
    }

    getBattleRoyaleMatchRoomId(player: Player) {
        const teamCode = this.battleRoyaleTeams.get(player);
        if (teamCode) return `${this.id}-BR-${teamCode}`;
        return `${this.id}-BR-${player.playerId}`;
    }

    canBattleRoyaleArenaJoinInProgressAsPlayer() {
        if (!this.isBattleRoyaleArena()) return false;
        if (this.battleRoyaleArenaReachedMaxPlayers) return false;
        if (this.getBattleRoyaleArenaActivePlayerCount() >= this.data.maxPlayers) {
            return false;
        }
        return true;
    }

    getArenaTeamPlayerCount(team: ArenaTeam) {
        let count = 0;
        for (const p of this.players) {
            if (this.arenaTeams.get(p) === team && !this.arenaSpectators.has(p)) count++;
        }
        return count;
    }

    getNextArenaTeam(): ArenaTeam | undefined {
        const cap = this.getArenaTeamCapacity();
        if (this.isSingleTeamArena()) {
            return this.getArenaTeamPlayerCount("A") < cap ? "A" : undefined;
        }
        return this.getActiveArenaTeams()
            .map((team) => ({ team, count: this.getArenaTeamPlayerCount(team) }))
            .filter(({ count }) => count < cap)
            .sort((a, b) => a.count - b.count)[0]?.team;
    }

    isBattleRoyaleMode() {
        const mode = this.teamMenu.server.modes[this.data.gameModeIdx];
        return !!mode?.mapName.startsWith("br_");
    }

    isBattleRoyaleArena() {
        return this.data.arena && isBattleRoyaleMiniGame(this.data.miniGame);
    }

    rebalanceArenaTeams() {
        if (!this.data.arena) {
            this.arenaTeams.clear();
            this.arenaSpectators.clear();
            this.battleRoyaleTeams.clear();
            return;
        }
        if (this.isBattleRoyaleArena()) {
            this.arenaTeams.clear();
            // Keep the owner's spectator assignments when lobby settings change.
            const cap = this.getBattleRoyaleTeamCapacity();
            const teamCounts = new Map<string, number>();
            for (const p of this.players) {
                if (this.arenaSpectators.has(p)) {
                    this.battleRoyaleTeams.delete(p);
                    continue;
                }
                const teamCode = this.battleRoyaleTeams.get(p);
                if (!teamCode) continue;
                const count = teamCounts.get(teamCode) || 0;
                if (count >= cap) {
                    const newTeamCode = this.createBattleRoyaleTeamForPlayer(p);
                    teamCounts.set(newTeamCode, 1);
                } else {
                    teamCounts.set(teamCode, count + 1);
                }
            }
            return;
        }
        this.battleRoyaleTeams.clear();
        if (isBotDuelMiniGame(this.data.miniGame)) {
            this.arenaTeams.clear();
            this.arenaSpectators.clear();
            for (const p of this.players) {
                if (p.isLeader) this.arenaTeams.set(p, "A");
                else this.arenaSpectators.add(p);
            }
            return;
        }
        const cap = this.getArenaTeamCapacity();
        if (this.isSingleTeamArena()) {
            for (const p of this.players) {
                if (this.arenaSpectators.has(p)) {
                    this.arenaTeams.delete(p);
                    continue;
                }
                this.arenaTeams.set(p, "A");
            }
            for (const p of this.players
                .filter((p) => this.arenaTeams.get(p) === "A")
                .slice(cap)) {
                this.arenaTeams.delete(p);
                this.arenaSpectators.add(p);
            }
            return;
        }
        for (const p of this.players) {
            if (this.arenaSpectators.has(p)) {
                this.arenaTeams.delete(p);
                continue;
            }
            const currentTeam = this.arenaTeams.get(p);
            if (currentTeam && !this.isActiveArenaTeam(currentTeam)) {
                this.arenaTeams.delete(p);
                this.arenaSpectators.add(p);
                continue;
            }
            if (!this.arenaTeams.has(p)) {
                const team = this.getNextArenaTeam();
                if (team) {
                    this.arenaTeams.set(p, team);
                } else {
                    this.arenaSpectators.add(p);
                }
            }
        }
        const overflow = (team: ArenaTeam) =>
            this.players.filter((p) => this.arenaTeams.get(p) === team).slice(cap);
        for (const team of this.getActiveArenaTeams()) {
            for (const p of overflow(team)) {
                const targetTeam = this.getNextArenaTeam();
                if (targetTeam && targetTeam !== team) {
                    this.arenaTeams.set(p, targetTeam);
                } else {
                    this.arenaTeams.delete(p);
                    this.arenaSpectators.add(p);
                }
            }
        }
    }

    findGamePendingSince = 0;
    findGameGeneration = 0;

    failFindGame(error: TeamMenuErrorType, generation: number | undefined) {
        if (generation !== undefined && generation !== this.findGameGeneration) return;
        this.data.findingGame = false;
        this.data.lastError = error;
        this.findGameCooldown = Date.now() + 1000;
        this.sendState();
    }

    async findGame(data: TeamPlayGameMsg["data"], player: Player) {
        if (this.data.findingGame || this.findGamePendingSince) {
            this.sendState();
            return;
        }
        const isBattleRoyaleMode = this.isBattleRoyaleMode();
        const roomWideFind = this.data.arena || isBattleRoyaleMode;
        if (!roomWideFind) {
            await this.findGameInner(data, player, undefined);
            return;
        }

        const generation = ++this.findGameGeneration;
        this.findGamePendingSince = Date.now();
        try {
            await this.findGameInner(data, player, generation);
        } finally {
            if (generation === this.findGameGeneration) {
                this.findGamePendingSince = 0;
            }
        }
    }

    async findGameInner(
        data: TeamPlayGameMsg["data"],
        player: Player,
        generation: number | undefined,
    ) {
        const isBattleRoyaleMode = this.isBattleRoyaleMode();
        const botDuel = this.data.arena && isBotDuelMiniGame(this.data.miniGame);
        const ownerOnlyStart =
            isBattleRoyaleMode || this.isBattleRoyaleArena() || botDuel;
        const isStale = () =>
            this.teamMenu.rooms.get(this.id) !== this ||
            (generation !== undefined && generation !== this.findGameGeneration);

        if (ownerOnlyStart && !player.isLeader) {
            this.sendState();
            return;
        }
        if (this.isBattleRoyaleArena()) {
            for (const roomPlayer of [...this.players]) {
                if (roomPlayer !== player && roomPlayer.inGame) {
                    this.removePlayer(roomPlayer);
                }
            }
            const startError = this.validateBattleRoyaleArenaStart();
            if (startError) {
                this.failFindGame(startError, generation);
                return;
            }
        }
        if (isBattleRoyaleMode && this.hasConnectedPlayersInGame()) {
            this.failFindGame("waiting_for_players", generation);
            return;
        }
        if (
            this.data.arena &&
            !this.isBattleRoyaleArena() &&
            this.hasConnectedPlayersInGame()
        ) {
            this.failFindGame("game_in_progress", generation);
            return;
        }

        if (
            botDuel &&
            (this.getArenaTeamPlayerCount("A") !== 1 || this.isArenaSpectator(player))
        ) {
            this.failFindGame("arena_need_teams", generation);
            return;
        }

        if (this.data.arena && !this.isBattleRoyaleArena()) {
            if (this.isFreeForAllArena() && this.getArenaTeamPlayerCount("A") < 2) {
                this.failFindGame("arena_need_teams", generation);
                return;
            }
            const activeTeams = this.getActiveArenaTeams();
            if (activeTeams.some((team) => this.getArenaTeamPlayerCount(team) < 1)) {
                this.failFindGame("arena_need_teams", generation);
                return;
            }

            if (
                this.data.miniGame === "among_us" &&
                this.getArenaTeamPlayerCount("A") < this.getAmongUsRequiredPlayerCount()
            ) {
                this.failFindGame("waiting_for_players", generation);
                return;
            }
        }

        if (this.data.arena || isBattleRoyaleMode) {
            this.data.findingGame = true;
            this.data.lastError = "";
            this.sendState();
        }

        let region = data.region;
        if (!(region in Config.regions)) {
            region = Object.keys(Config.regions)[0];
        }
        this.data.region = region;

        const queuedPlayers = (
            this.isBattleRoyaleArena()
                ? this.players.filter((p) => !this.isArenaSpectator(p))
                : this.data.arena || isBattleRoyaleMode
                  ? this.players
                  : [player]
        ).filter((p) => p.connected);
        const tokenMap = new Map<Player, string>();
        const playerData = await getFindGamePlayerData(
            queuedPlayers.map((player) => {
                const token = randomUUID();
                tokenMap.set(player, token);
                const arenaSpectator =
                    this.data.arena &&
                    !this.isBattleRoyaleArena() &&
                    this.isArenaSpectator(player);
                return {
                    roomId:
                        this.data.arena && this.isBattleRoyaleArena()
                            ? this.getBattleRoyaleMatchRoomId(player)
                            : this.data.arena && arenaSpectator
                              ? `${this.id}-S-${player.playerId}`
                              : this.data.arena &&
                                  !this.isBattleRoyaleArena() &&
                                  this.getPlayerTeam(player)
                                ? `${this.id}-${this.getPlayerTeam(player)}`
                                : this.id,
                    spectator: arenaSpectator,
                    arenaTeam:
                        this.data.arena && !this.isBattleRoyaleArena()
                            ? this.getPlayerTeam(player)
                            : undefined,
                    token,
                    userId: player.userId,
                    ip: player.ip,
                } satisfies FindGamePrivateBody["playerData"][0];
            }),
        );
        if (isStale()) return;

        const mode = this.teamMenu.server.modes[this.data.gameModeIdx];
        if (!mode) {
            this.failFindGame("find_game_error", generation);
            return;
        }

        if (this.data.captchaEnabled) {
            if (!data.turnstileToken) {
                this.failFindGame("find_game_invalid_captcha", generation);
                return;
            }

            try {
                if (!(await verifyTurnsStile(data.turnstileToken, player.ip))) {
                    this.failFindGame("find_game_invalid_captcha", generation);
                    return;
                }
            } catch (err) {
                this.teamMenu.logger.error("Failed verifying turnstile:", err);
                this.failFindGame("find_game_error", generation);
                return;
            }
            if (isStale()) return;
        }

        const mapName =
            this.data.arena && this.data.miniGame
                ? (getPrivateLobbyMiniGameMapName(this.data.miniGame) ?? mode.mapName)
                : mode.mapName;

        const teammateGameId =
            !this.data.arena && !isBattleRoyaleMode
                ? this.players.find(
                      (p) =>
                          p !== player &&
                          p.inGame &&
                          p.gameId &&
                          p.gameId !== player.gameId,
                  )?.gameId
                : undefined;

        const res = await this.teamMenu.server.findGame({
            mapName,
            teamMode: this.isFreeForAllArena() ? 1 : mode.teamMode,
            autoFill: false,
            region: region,
            version: data.version,
            arenaPrivate: this.data.arena,
            miniGame: this.data.arena ? this.data.miniGame : DefaultPrivateLobbyMiniGame,
            amongUsImpostorCount:
                this.data.arena && this.data.miniGame === "among_us"
                    ? this.data.amongUsImpostorCount
                    : undefined,
            disableAirstrikes: this.data.arena ? this.data.disableAirstrikes : false,
            movingZone: this.data.arena ? this.data.movingZone : false,
            zoneMode: this.data.arena ? this.data.zoneMode : "classic",
            disablePerks: this.data.arena ? this.data.disablePerks : false,
            disableLooting: this.data.arena ? this.data.disableLooting : false,
            noLoot: this.data.arena ? this.data.noLoot : false,
            knockdowns: this.data.knockdowns,
            showEnemiesOnMap: this.data.arena ? this.data.showEnemiesOnMap : true,
            deathmatchFirstTo: this.data.deathmatchFirstTo,
            startingGuns: this.data.startingGuns,
            mapSettings: this.data.arena ? this.data.mapSettings : defaultMapSettings(),
            groupHash: this.data.arena ? this.id : undefined,
            targetGameId: teammateGameId,
            playerData,
        });
        if (isStale()) return;

        if (!res || "error" in res) {
            const errMap: Partial<Record<FindGameError, TeamMenuErrorType>> = {
                full: "find_game_full",
                invalid_protocol: "find_game_invalid_protocol",
            };
            this.failFindGame(
                (res && errMap[res.error]) || "find_game_error",
                generation,
            );
            return;
        }

        this.findGameCooldown = 0;
        this.data.lastError = "";
        if (this.data.arena) {
            this.currentArenaGameId = res.gameId;
        }

        for (const roomPlayer of queuedPlayers) {
            if (roomPlayer.room !== this) continue;
            const token = tokenMap.get(roomPlayer);

            if (!token) {
                this.teamMenu.logger.warn(`Missing token for player ${roomPlayer.name}`);
                continue;
            }

            roomPlayer.inGame = true;
            roomPlayer.gameId = res.gameId;
            if (this.isBattleRoyaleArena()) {
                this.arenaSpectators.delete(roomPlayer);
            }

            roomPlayer.send("joinGame", {
                zone: "",
                data: token,
                gameId: res.gameId,
                addrs: res.addrs,
                hosts: res.hosts,
                useHttps: res.useHttps,
            });
        }

        this.sendState();
    }

    async joinArenaPlayersToCurrentGame(players: Player[], spectator: boolean) {
        if (!this.data.arena || !this.currentArenaGameId) return;
        if (isBotDuelMiniGame(this.data.miniGame)) {
            players = players.filter((p) => this.isArenaSpectator(p));
            spectator = true;
        }

        const mode = this.teamMenu.server.modes[this.data.gameModeIdx];
        if (!mode) return;

        const mapName =
            this.data.arena && this.data.miniGame
                ? (getPrivateLobbyMiniGameMapName(this.data.miniGame) ?? mode.mapName)
                : mode.mapName;

        players = players.filter((p) => p.connected && p.room === this);
        if (!players.length) return;

        const tokenMap = new Map<Player, string>();
        const playerData = await getFindGamePlayerData(
            players.map((player) => {
                const token = randomUUID();
                tokenMap.set(player, token);
                const arenaSpectator = spectator || this.isArenaSpectator(player);
                return {
                    roomId: this.isBattleRoyaleArena()
                        ? this.getBattleRoyaleMatchRoomId(player)
                        : arenaSpectator && !this.isBattleRoyaleArena()
                          ? `${this.id}-S-${player.playerId}`
                          : this.data.arena &&
                              !this.isBattleRoyaleArena() &&
                              this.getPlayerTeam(player)
                            ? `${this.id}-${this.getPlayerTeam(player)}`
                            : this.id,
                    spectator: arenaSpectator,
                    arenaTeam:
                        this.data.arena && !this.isBattleRoyaleArena()
                            ? this.getPlayerTeam(player)
                            : undefined,
                    token,
                    userId: player.userId,
                    ip: player.ip,
                } satisfies FindGamePrivateBody["playerData"][0];
            }),
        );

        const res = await this.teamMenu.server.findGame({
            mapName,
            teamMode: this.isFreeForAllArena() ? 1 : mode.teamMode,
            autoFill: false,
            region: this.data.region,
            version: GameConfig.protocolVersion,
            arenaPrivate: true,
            miniGame: this.data.miniGame,
            amongUsImpostorCount:
                this.data.miniGame === "among_us"
                    ? this.data.amongUsImpostorCount
                    : undefined,
            disableAirstrikes: this.data.disableAirstrikes,
            movingZone: this.data.movingZone,
            zoneMode: this.data.zoneMode,
            disablePerks: this.data.disablePerks,
            disableLooting: this.data.disableLooting,
            noLoot: this.data.noLoot,
            knockdowns: this.data.knockdowns,
            showEnemiesOnMap: this.data.showEnemiesOnMap,
            deathmatchFirstTo: this.data.deathmatchFirstTo,
            startingGuns: this.data.startingGuns,
            mapSettings: this.data.mapSettings,
            groupHash: this.id,
            targetGameId: this.currentArenaGameId,
            playerData,
        });

        if (this.teamMenu.rooms.get(this.id) !== this) return;

        if (!res || "error" in res) {
            if (!spectator && this.isBattleRoyaleArena()) {
                await this.joinArenaPlayersToCurrentGame(players, true);
                return;
            }
            this.teamMenu.logger.warn(
                `Failed joining ${players.length} player(s) to current game of room ${this.id}`,
            );
            this.sendState();
            return;
        }

        for (const roomPlayer of players) {
            if (roomPlayer.room !== this) continue;
            const token = tokenMap.get(roomPlayer);
            if (!token) continue;

            roomPlayer.inGame = true;
            roomPlayer.gameId = res.gameId;
            if (spectator || res.forcedSpectator) {
                this.arenaSpectators.add(roomPlayer);
            }
            roomPlayer.send("joinGame", {
                zone: "",
                data: token,
                gameId: res.gameId,
                addrs: res.addrs,
                hosts: res.hosts,
                useHttps: res.useHttps,
            });
        }

        this.sendState();
    }

    private arenaRosterRevision = 0;
    private mmrShufflePending = false;

    private async shuffleArenaByMmr(player: Player) {
        if (
            this.mmrShufflePending ||
            !Config.database.enabled ||
            !player.connected ||
            !player.isLeader ||
            player.room !== this ||
            this.players.filter((p) => p.connected).length < 2 ||
            !privateLobbyAllowsMmrShuffle(
                this.data.arena,
                this.data.miniGame,
                this.getArenaTeamCountLimit(),
                this.getArenaTeamCapacity(),
            ) ||
            this.data.findingGame ||
            this.players.some((p) => p.inGame)
        )
            return;
        const revision = this.arenaRosterRevision;
        this.mmrShufflePending = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            const shuffled = await applyArenaMmrShuffle(
                this,
                player,
                (ids) =>
                    Promise.race([
                        readSnapshot(db, (tx) => readLobbyShuffleRatings(tx, ids)),
                        new Promise<null>((resolve) => {
                            timer = setTimeout(() => resolve(null), 2000);
                        }),
                    ]),
                () => this.arenaRosterRevision,
            );
            if (shuffled) {
                this.data.lastError = "";
                this.sendState();
            } else if (
                revision === this.arenaRosterRevision &&
                player.room === this &&
                player.isLeader
            ) {
                this.data.lastError = "mmr_shuffle_unavailable";
                this.sendState();
            }
        } catch (error) {
            this.teamMenu.logger.warn("Failed to shuffle arena by MMR", error);
            if (
                revision === this.arenaRosterRevision &&
                player.room === this &&
                player.isLeader
            ) {
                this.data.lastError = "mmr_shuffle_unavailable";
                this.sendState();
            }
        } finally {
            if (timer) clearTimeout(timer);
            this.mmrShufflePending = false;
        }
    }

    private lobbyMmrOccupants() {
        if (
            !Config.database.enabled ||
            !this.players.length ||
            !privateLobbyShowsMmr(
                this.data.arena,
                this.data.miniGame,
                this.getArenaTeamCountLimit(),
                this.getArenaTeamCapacity(),
            )
        )
            return null;
        const ids = this.players.flatMap((player) =>
            player.userId && this.getPlayerTeam(player) && !this.isArenaSpectator(player)
                ? [player.userId]
                : [],
        );
        // An empty list can still establish the open Ranked season, including
        // after Spectate All or when the lobby only contains guests.
        return ids;
    }

    readonly lobbyMmrRefresh = new LobbyMmrRefresh(
        () => this.lobbyMmrOccupants(),
        (ids) => readSnapshot(db, (tx) => readLobbyMmr(tx, ids)),
        (ratings) => this.broadcastState(ratings),
    );

    sendState() {
        this.arenaRosterRevision++;
        this.lobbyMmrRefresh.stateChanged();
    }

    private broadcastState(ratings: LobbyMmrSnapshot) {
        const getPlayersFor = (recipient: Player) => {
            const statePlayers = this.isBattleRoyaleArena()
                ? this.players.filter((p) => !p.inGame || p === recipient)
                : this.players;
            return statePlayers.map((p) => ({
                ...p.data,
                lobbyMmr: lobbyMmrValue(
                    ratings,
                    p.userId,
                    !!this.getPlayerTeam(p) && !this.isArenaSpectator(p),
                ),
                team:
                    this.data.arena && !this.isBattleRoyaleArena()
                        ? this.getPlayerTeam(p)
                        : undefined,
                spectator:
                    this.data.arena && !this.isBattleRoyaleArena()
                        ? this.isArenaSpectator(p)
                        : this.data.arena && this.isBattleRoyaleArena()
                          ? this.isArenaSpectator(p)
                          : undefined,
                brTeamCode:
                    this.data.arena &&
                    this.isBattleRoyaleArena() &&
                    !this.isArenaSpectator(p)
                        ? this.battleRoyaleTeams.get(p)
                        : undefined,
            }));
        };
        // all players must be logged in to disable it
        this.data.captchaEnabled =
            this.teamMenu.server.captchaEnabled && !this.players.every((p) => !!p.userId);
        for (const player of this.players) {
            if (!player.connected) continue;
            player.send("state", {
                localPlayerId: player.playerId,
                room: {
                    ...this.data,
                    mmrShuffleAvailable:
                        ratings !== null &&
                        privateLobbyAllowsMmrShuffle(
                            this.data.arena,
                            this.data.miniGame,
                            this.getArenaTeamCountLimit(),
                            this.getArenaTeamCapacity(),
                        ),
                },
                players: getPlayersFor(player),
                rejoinToken: player.rejoinToken,
            });
        }
    }
}

const teamCodeCharacters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz123456789";
function generateTeamCode(len = 4): string {
    let str = "";
    for (let i = 0; i < len; i++) {
        str += teamCodeCharacters.charAt(
            Math.floor(Math.random() * teamCodeCharacters.length),
        );
    }
    return `${str}`;
}

export class TeamMenu {
    rooms = new Map<string, Room>();

    logger = new ServerLogger("TeamMenu");

    playersByIp = new Map<string, Set<Player>>();
    arenaOwnerCooldowns = new Map<string, number>();

    constructor(public server: ApiServer) {
        onLobbyMmrSeasonChange(() => {
            for (const room of this.rooms.values()) {
                if (room.data.arena && room.data.miniGame === "pvp") {
                    if (room.data.lastError === "mmr_shuffle_unavailable")
                        room.data.lastError = "";
                    room.sendState();
                }
            }
        });
        setInterval(() => {
            const now = Date.now();
            for (const room of [...this.rooms.values()]) {
                if (!room.players.length) {
                    this.removeRoom(room);
                    continue;
                }

                room.checkFindGameTimeout(now);
                room.repairStaleRoundState();
                room.handOffLeaderIfAway(now);
                room.lobbyMmrRefresh.poll(now);

                for (const player of [...room.players]) {
                    if (!player.connected) continue;
                    if (player.lastServerKeepAliveTime < now - 15 * 1000) {
                        player.send("keepAlive", { request: true });
                        player.lastServerKeepAliveTime = now;
                    }
                    if (
                        !player.inGame &&
                        !player.inactive &&
                        player.lastMsgTime < now - 8 * 60 * 1000
                    ) {
                        player.send("error", { type: "lost_conn" });
                        room.removePlayer(player);
                        continue;
                    }
                    if (
                        player.lastMsgTime < now - 5 * 60 * 1000 &&
                        player.socket.readyState === 1
                    ) {
                        this.logger.info(
                            `Closing silent lobby socket of ${player.name} (no keepAlive reply in 5 minutes)`,
                        );
                        try {
                            player.socket.close(
                                SocketCloseKeepAliveTimeout,
                                "keepalive timeout",
                            );
                        } catch {}
                    }
                }
            }
        }, 1000);
    }

    allowedGameModeIdxs() {
        return this.server.modes
            .map((_, i) => i)
            .filter((i) => {
                const mode = this.server.modes[i];
                return mode.enabled && mode.teamMode > 1;
            });
    }

    allowedArenaGameModeIdxs() {
        return this.server.modes
            .map((_, i) => i)
            .filter((i) => {
                const mode = this.server.modes[i];
                return this.server.privateLobbyMaps.has(mode.mapName);
            });
    }

    getArenaOwnerCooldown(ownerKey: string) {
        return this.arenaOwnerCooldowns.get(ownerKey) ?? 0;
    }

    setArenaOwnerCooldown(ownerKey: string) {
        this.arenaOwnerCooldowns.set(ownerKey, Date.now() + 3 * 60 * 1000);
    }

    getRoomPreview(roomUrl: string, arena: boolean) {
        const roomId = roomUrl.replace(/^#/, "");
        const room = this.rooms.get(roomId);
        if (!room) {
            return null;
        }
        if (room.data.arena !== arena) {
            return null;
        }
        const mode = this.server.modes[room.data.gameModeIdx];
        if (!mode) {
            return null;
        }
        return {
            gameModeIdx: room.data.gameModeIdx,
            mapName: mode.mapName,
            teamMode: room.isFreeForAllArena() ? 1 : mode.teamMode,
            miniGame: room.data.miniGame,
            findingGame: room.data.findingGame,
            teamCount: room.data.teamCount,
            teamACount: room.getArenaTeamPlayerCount("A"),
            teamBCount: room.getArenaTeamPlayerCount("B"),
        };
    }

    init(app: Hono, upgradeWebSocket: UpgradeWebSocket) {
        const teamMenu = this;

        const httpRateLimit = new HTTPRateLimit(5, 2000);
        const wsRateLimit = new WebSocketRateLimit(50, 1000, 5);

        app.get(
            "/team_v2",
            upgradeWebSocket(async (c) => {
                const ip = getHonoIp(c, Config.apiServer.proxyIPHeader);

                let closeReason: TeamMenuErrorType | undefined;
                if (
                    !ip ||
                    httpRateLimit.isRateLimited(ip) ||
                    wsRateLimit.isIpRateLimited(ip)
                ) {
                    closeReason = "rate_limited";
                }

                if (!closeReason && (await isBanned(ip!))) {
                    closeReason = "banned";
                }

                let userId: string | null = null;
                let accountSlug = "";
                const sessionId = getCookie(c, "session") ?? null;

                if (sessionId) {
                    try {
                        const account = await validateSessionToken(sessionId);
                        userId = account.user?.id || null;
                        accountSlug = account.user?.slug || "";

                        if (account.user?.banned) {
                            userId = null;
                            accountSlug = "";
                        }
                    } catch (err) {
                        this.logger.error(`Failed to validate session:`, err);
                        userId = null;
                        accountSlug = "";
                    }
                }

                if (!closeReason && (await isBehindProxy(ip!, userId ? 0 : 3))) {
                    closeReason = "behind_proxy";
                }

                return {
                    onOpen(_event, ws) {
                        ws.raw = {
                            ip,
                            rateLimit: {},
                            player: undefined,
                            ipCounted: false,
                        };

                        if (!closeReason && wsRateLimit.isIpRateLimited(ip!)) {
                            closeReason = "rate_limited";
                        }

                        if (closeReason) {
                            ws.send(
                                JSON.stringify({
                                    type: "error",
                                    data: {
                                        type: closeReason as TeamMenuErrorType,
                                    },
                                } satisfies TeamErrorMsg),
                            );
                            teamMenu.logger.warn(`closed socket for ${closeReason}`);
                            ws.close();
                            return;
                        }
                        wsRateLimit.ipConnected(ip!);
                        (ws.raw as SocketData).ipCounted = true;
                        teamMenu.onOpen(
                            ws as WSContext<SocketData>,
                            userId,
                            accountSlug,
                            ip!,
                        );
                    },

                    onMessage(event, ws) {
                        const data = ws.raw! as SocketData;

                        if (wsRateLimit.isRateLimited(data.rateLimit)) {
                            teamMenu.logger.warn("Rate limited, closing socket.");
                            ws.close();
                            return;
                        }

                        try {
                            teamMenu.onMsg(
                                ws as WSContext<SocketData>,
                                event.data as string,
                            );
                        } catch (err) {
                            teamMenu.logger.error("Error processing message:", err);
                            ws.close();
                        }
                    },

                    onClose(event, ws) {
                        const data = ws.raw as SocketData | undefined;
                        if (data?.ipCounted) {
                            data.ipCounted = false;
                            wsRateLimit.ipDisconnected(data.ip);
                        }

                        try {
                            teamMenu.onClose(ws as WSContext<SocketData>, event.code);
                        } catch (err) {
                            teamMenu.logger.error("Error handling socket close:", err);
                        }
                    },
                };
            }),
        );
    }

    onOpen(
        ws: WSContext<SocketData>,
        userId: string | null,
        accountSlug: string,
        ip: string,
    ) {
        const player = new Player(ws, this, userId, accountSlug, ip);
        ws.raw!.player = player;

        this.trackPlayerIp(player);

        if (userId) {
            getFindGamePlayerData([
                {
                    roomId: "",
                    token: "",
                    userId,
                    ip,
                },
            ])
                .then(([playerData]) => {
                    player.clanName = playerData?.clanName ?? "";
                    player.clanTagColor = playerData?.clanTagColor ?? "";
                    player.setPlayerIcon(playerData?.loadout?.player_icon);
                    if (player.room) {
                        player.room.sendState();
                    }
                })
                .catch((err) => {
                    this.logger.warn("Failed to load lobby player data:", err);
                });
        }
    }

    trackPlayerIp(player: Player) {
        let players = this.playersByIp.get(player.encodedIp);
        if (!players) {
            players = new Set();
            this.playersByIp.set(player.encodedIp, players);
        }
        players.add(player);
    }

    untrackPlayerIp(player: Player) {
        const players = this.playersByIp.get(player.encodedIp);
        if (!players) return;
        players.delete(player);
        if (players.size === 0) {
            this.playersByIp.delete(player.encodedIp);
        }
    }

    tryRejoin(
        tempPlayer: Player,
        ws: WSContext<SocketData>,
        room: Room,
        rejoinToken: string | undefined,
    ) {
        if (!rejoinToken) return false;
        const existing = room.players.find((p) => p.rejoinToken === rejoinToken);
        if (!existing || existing === tempPlayer) return false;
        if (existing.userId !== tempPlayer.userId) return false;

        clearTimeout(tempPlayer.disconnectTimeout);
        this.untrackPlayerIp(tempPlayer);
        tempPlayer.connected = false;

        if (existing.ip !== tempPlayer.ip) {
            this.untrackPlayerIp(existing);
            existing.ip = tempPlayer.ip;
            existing.encodedIp = tempPlayer.encodedIp;
        }
        this.trackPlayerIp(existing);

        this.logger.debug(`${existing.name} rejoined room ${room.id}`);
        room.rejoinPlayer(existing, ws);
        return true;
    }

    onMsg(ws: WSContext<SocketData>, data: string) {
        let msg: ClientToServerTeamMsg;
        try {
            assert(data.length < 4096);
            msg = JSON.parse(data);
            zTeamClientMsg.parse(msg);
        } catch {
            this.logger.warn("Failed to parse message, closing socket.");
            ws.close();
            return;
        }

        const player = ws.raw?.player;
        // i really don't think this is necessary but /shrug
        if (!player) {
            this.logger.warn("Player not found, closing socket.");
            ws.close();
            return;
        }

        // handle creation and joining messages
        // other messages are handled on the player class
        if (!player.room) {
            switch (msg.type) {
                case "create": {
                    const arena = !!msg.data.arena || !!msg.data.roomData.arena;
                    if (arena && !player.userId) {
                        this.logger.warn("Guest attempted to create a private lobby");
                        player.send("error", { type: "account_required" });
                        break;
                    }
                    // don't allow creating a team if there's no team mode enabled
                    const allowedModes = arena
                        ? this.allowedArenaGameModeIdxs()
                        : this.allowedGameModeIdxs();
                    if (!allowedModes.length) {
                        this.logger.warn(
                            `Create rejected: no allowed modes (arena=${arena})`,
                        );
                        player.send("error", { type: "create_failed" });
                        break;
                    }
                    const ownerKey = player.userId || player.encodedIp;
                    if (arena) {
                        // Keep arena creation fast and resilient; don't hard-block on account/cooldown.
                        const cooldownUntil = this.getArenaOwnerCooldown(ownerKey);
                        if (Date.now() < cooldownUntil) {
                            this.logger.debug(
                                `Arena create cooldown bypass for owner ${ownerKey.slice(0, 8)}`,
                            );
                        }
                    }

                    player.setName(msg.data.playerData.name);
                    void player.setCosmetics(msg.data.playerData);

                    const room = this.createRoom({
                        ...msg.data.roomData,
                        arena,
                    });
                    if (arena) {
                        room.arenaOwnerKey = ownerKey;
                    }
                    const createJoinRes = room.addPlayer(
                        player,
                        arena &&
                            !room.isBattleRoyaleArena() &&
                            !isBotDuelMiniGame(room.data.miniGame)
                            ? { spectator: true }
                            : undefined,
                    );
                    if (!createJoinRes.ok) {
                        player.send("error", { type: createJoinRes.error });
                        break;
                    }

                    break;
                }
                case "join": {
                    const room = this.rooms.get(msg.data.roomUrl);
                    if (!room) {
                        this.logger.debug(
                            `Join rejected: room not found (${msg.data.roomUrl})`,
                        );
                        player.send("error", { type: "join_not_found" });
                        break;
                    }

                    if (!!msg.data.arena !== room.data.arena) {
                        this.logger.debug(
                            `Join rejected: arena mismatch room=${room.data.arena} req=${!!msg.data.arena}`,
                        );
                        player.send("error", { type: "join_not_found" });
                        break;
                    }

                    if (room.data.arena && !player.userId) {
                        this.logger.warn("Guest attempted to join a private lobby");
                        player.send("error", { type: "account_required" });
                        break;
                    }

                    if (this.tryRejoin(player, ws, room, msg.data.rejoinToken)) {
                        return;
                    }

                    const roomParticipantCount =
                        room.data.arena && room.isBattleRoyaleArena()
                            ? room.getBattleRoyaleArenaPlayerCount()
                            : room.data.arena
                              ? room.players.filter((p) => !room.isArenaSpectator(p))
                                    .length
                              : room.players.length;
                    const roomParticipantsFull =
                        roomParticipantCount >= room.data.maxPlayers;
                    if (roomParticipantsFull && !room.data.arena) {
                        this.logger.debug(
                            `Join rejected: room full (${roomParticipantCount}/${room.data.maxPlayers})`,
                        );
                        player.send("error", { type: "join_full" });
                        break;
                    }

                    const gameInProgress =
                        room.data.findingGame || room.players.some((p) => p.inGame);
                    const battleRoyaleLatePlayer =
                        room.isBattleRoyaleArena() &&
                        gameInProgress &&
                        room.canBattleRoyaleArenaJoinInProgressAsPlayer();
                    const wantsSpectator = room.isBattleRoyaleArena()
                        ? gameInProgress && !battleRoyaleLatePlayer
                        : !!msg.data.spectator || (room.data.arena && gameInProgress);

                    player.setName(msg.data.playerData.name);
                    void player.setCosmetics(msg.data.playerData);
                    const joinRes = room.addPlayer(player, {
                        preferredTeam: wantsSpectator
                            ? undefined
                            : msg.data.preferredTeam,
                        spectator:
                            wantsSpectator || (room.data.arena && roomParticipantsFull),
                    });
                    if (!joinRes.ok) {
                        player.send("error", { type: joinRes.error });
                        break;
                    }

                    if (
                        !wantsSpectator &&
                        room.isBattleRoyaleArena() &&
                        msg.data.teamCode
                    ) {
                        const teamJoinRes = room.setBattleRoyaleTeam(
                            player,
                            msg.data.teamCode,
                        );
                        if (!teamJoinRes.ok) {
                            player.send("error", { type: teamJoinRes.error });
                        } else {
                            room.sendState();
                        }
                    }

                    if (
                        (room.isBattleRoyaleArena() ||
                            isBotDuelMiniGame(room.data.miniGame)) &&
                        gameInProgress &&
                        room.currentArenaGameId
                    ) {
                        void room.joinArenaPlayersToCurrentGame([player], wantsSpectator);
                    }
                }
            }
        }

        // player.room is set on room.addPlayer
        // if we don't have a room at this point it meant both creation and joining failed
        // so close the socket
        if (!player.room) {
            this.logger.debug(`Player not in room after ${msg.type}, closing socket.`);
            ws.close();
            return;
        }

        // handle messages for when the player is already inside a room
        player.room.onMsg(player, msg);
    }

    onClose(ws: WSContext<SocketData>, code?: number) {
        const player = ws.raw?.player;
        if (!player) return;

        clearTimeout(player.disconnectTimeout);

        const room = player.room;
        if (room && !isIntentionalClose(code)) {
            room.onPlayerSocketLost(player);
            return;
        }

        this.untrackPlayerIp(player);
        player.connected = false;
        if (room) {
            room.removePlayer(player);
        }
    }

    createRoom(data: ClientRoomData) {
        const roomCodeLen = data.arena ? 6 : 4;
        let roomUrl = generateTeamCode(roomCodeLen);
        while (this.rooms.has(roomUrl)) {
            roomUrl = generateTeamCode(roomCodeLen);
        }

        const room = new Room(this, roomUrl, data);
        this.rooms.set(roomUrl, room);
        return room;
    }

    removeRoom(room: Room) {
        this.rooms.delete(room.id);
    }

    disconnectPlayers(encodedIp: string) {
        const players = this.playersByIp.get(encodedIp);
        if (!players) return;

        for (const player of [...players]) {
            if (player.room) {
                player.room.removePlayer(player);
            } else {
                try {
                    player.socket.close();
                } catch {}
            }
        }
        players.clear();
        this.playersByIp.delete(encodedIp);
    }
}
