import { randomInt } from "node:crypto";
import {
    type ArenaTeam,
    type PrivateLobbyMiniGame,
    privateLobbyAllowsMmrShuffle,
} from "../../../shared/defs/miniGame";
import { WHR_SETTINGS } from "../../../shared/types/competitive";
import { balance } from "../api/competitive/sessions";

interface LobbyPlayer {
    isLeader: boolean;
    inGame: boolean;
}

interface ArenaRoster<P extends LobbyPlayer> {
    players: P[];
    data: { arena: boolean; findingGame: boolean; maxPlayers: number };
    arenaTeams: Map<P, ArenaTeam>;
    arenaSpectators: Set<P>;
    battleRoyaleTeams: Map<P, string>;
    isBattleRoyaleArena(): boolean;
    getActiveArenaTeams(): ArenaTeam[];
    getArenaTeamCapacity(): number;
    getBattleRoyaleTeamCapacity(): number;
    generateBattleRoyaleTeamCode(): string;
}

function shuffled<T>(values: T[], pick: (n: number) => number = randomInt): T[] {
    const result = [...values];
    for (let i = result.length - 1; i > 0; i--) {
        const j = pick(i + 1);
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

function canChangeRoster<P extends LobbyPlayer>(room: ArenaRoster<P>, actor: P) {
    return (
        room.data.arena &&
        actor.isLeader &&
        room.players.includes(actor) &&
        !room.data.findingGame &&
        !room.players.some((player) => player.inGame)
    );
}

function resetRoster<P extends LobbyPlayer>(room: ArenaRoster<P>) {
    room.arenaTeams.clear();
    room.battleRoyaleTeams.clear();
    room.arenaSpectators.clear();
    for (const player of room.players) room.arenaSpectators.add(player);
}

/** One owner-only lobby mutation; never move rosters during a running match. */
export function applyArenaRosterAction<P extends LobbyPlayer>(
    room: ArenaRoster<P>,
    actor: P,
    action: "spectateAll" | "shuffleTeams",
): boolean {
    if (!canChangeRoster(room, actor)) return false;
    resetRoster(room);
    if (action === "spectateAll") return true;

    const players = shuffled(room.players);
    if (room.isBattleRoyaleArena()) {
        const entrants = players.slice(0, room.data.maxPlayers);
        const teamCount = Math.ceil(entrants.length / room.getBattleRoyaleTeamCapacity());
        const codes: string[] = [];
        entrants.forEach((player, i) => {
            const team = i % teamCount;
            codes[team] ??= room.generateBattleRoyaleTeamCode();
            room.battleRoyaleTeams.set(player, codes[team]);
            room.arenaSpectators.delete(player);
        });
    } else {
        const teams = shuffled(room.getActiveArenaTeams());
        players
            .slice(0, teams.length * room.getArenaTeamCapacity())
            .forEach((player, i) => {
                room.arenaTeams.set(player, teams[i % teams.length]);
                room.arenaSpectators.delete(player);
            });
    }
    return true;
}

interface RatedLobbyPlayer extends LobbyPlayer {
    connected: boolean;
    userId: string | null;
}

type RatedArenaRoster<P extends RatedLobbyPlayer> = ArenaRoster<P> & {
    data: { miniGame: PrivateLobbyMiniGame };
};

/**
 * Reuse Ranked session balancing, but never record a match or change rating.
 * Choose entrants as the regular shuffle does, keeping equal sides; a leftover
 * player or any players beyond capacity remain spectators.
 */
export async function applyArenaMmrShuffle<P extends RatedLobbyPlayer>(
    room: RatedArenaRoster<P>,
    actor: P,
    readRatings: (ids: readonly string[]) => Promise<ReadonlyMap<string, number> | null>,
    revision: () => number,
    pick: (n: number) => number = randomInt,
): Promise<boolean> {
    const eligible = () =>
        actor.connected &&
        canChangeRoster(room, actor) &&
        !room.isBattleRoyaleArena() &&
        privateLobbyAllowsMmrShuffle(
            room.data.arena,
            room.data.miniGame,
            room.getActiveArenaTeams().length,
            room.getArenaTeamCapacity(),
        );
    if (!eligible()) return false;

    const initialRevision = revision();
    const roster = room.players.filter((p) => p.connected);
    const teamSize = Math.min(room.getArenaTeamCapacity(), Math.floor(roster.length / 2));
    if (!teamSize) return false;
    const entrants = shuffled(roster, pick).slice(0, 2 * teamSize);
    const ratings = await readRatings(
        entrants.flatMap((p) => (p.userId ? [p.userId] : [])),
    );
    if (
        ratings === null ||
        revision() !== initialRevision ||
        !eligible() ||
        entrants.some((p) => !p.connected || !room.players.includes(p))
    )
        return false;

    const { teams } = balance(
        entrants.map((p, i) => ({
            id: String(i),
            rating: (p.userId ? ratings.get(p.userId) : undefined) ?? WHR_SETTINGS.mean,
        })),
        pick,
    );

    // Only mutate after the entire lookup, authorization and split succeeded.
    resetRoster(room);
    const sides = room.getActiveArenaTeams();
    teams.forEach((members, i) => {
        for (const member of members) {
            const p = entrants[Number(member)];
            room.arenaTeams.set(p, sides[i]);
            room.arenaSpectators.delete(p);
        }
    });
    return true;
}
