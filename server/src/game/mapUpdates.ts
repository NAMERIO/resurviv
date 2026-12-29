import * as net from "../../../shared/net/net";
import type { Game } from "./game";
import type { Player } from "./objects/player";
import { isAmongUsMiniGame } from "./privateLobbyMiniGames";

/** How often the big map's stats table and quest panel are refreshed. */
const SEND_INTERVAL_MS = 1000;

function buildScores(game: Game): net.MapScoresMsg {
    const msg = new net.MapScoresMsg();
    const dm = game.deathmatchRoundManager;
    const zone = game.zoneDeathmatchManager;
    const colorTiles = game.colorTilesManager;
    const bomb = game.plantTheBombManager;
    if (dm.enabled) {
        msg.round = dm.roundNumber;
        msg.firstTo = dm.firstTo;
    } else if (zone.enabled) {
        msg.round = zone.roundNumber;
        msg.total = zone.totalGames;
    } else if (colorTiles.enabled) {
        msg.round = colorTiles.roundNumber;
        msg.total = colorTiles.totalGames;
    } else if (bomb.enabled) {
        msg.round = bomb.roundNumber;
        msg.total = bomb.settings?.totalRounds ?? 10;
    }

    // A reconnecting account gets a new Player per session: merge them into one row.
    // Guests stay one row per session, since guests on one network share an IP key.
    const rows = new Map<string, net.MapScoreRow>();
    for (const player of game.playerBarn.matchPlayers) {
        if (player.spectatorOnly) continue;
        const key =
            player.userId || player.practiceBot
                ? player.getMatchParticipantKey()
                : `guest:${player.matchDataId}`;
        const row = rows.get(key) ?? {
            name: player.name,
            kills: 0,
            deaths: 0,
            damageDealt: 0,
            damageTaken: 0,
        };
        // matchPlayers is in join order, so the latest session's name wins.
        row.name = player.name;
        // `kills` also carries kills inherited from earlier sessions in non-BR
        // modes; killedIds only holds this session's kills, so it sums safely.
        row.kills += player.killedIds.length;
        row.deaths += player.deaths;
        row.damageDealt += player.damageDealt;
        row.damageTaken += player.damageTaken;
        rows.set(key, row);
    }
    for (const row of rows.values()) {
        // Round here so sub-point damage changes don't trigger a resend.
        row.damageDealt = Math.round(row.damageDealt);
        row.damageTaken = Math.round(row.damageTaken);
    }
    msg.rows = [...rows.values()];
    return msg;
}

/**
 * Sends the big map's match stats to everyone and each logged-in player's
 * in-match quest progress, only when they change.
 */
export class MapUpdates {
    private nextSendTime = 0;
    private finished = false;
    private lastScores = "";
    private scoresSentTo = new WeakSet<Player>();
    private lastQuests = new WeakMap<Player, string>();

    send(game: Game) {
        if (this.finished) return;
        const now = performance.now();
        if (now < this.nextSendTime && !game.over) return;
        this.nextSendTime = now + SEND_INTERVAL_MS;
        // Send the final state once, then stop.
        this.finished = game.over;

        // Kills and damage would give away impostors and seekers.
        const scores =
            isAmongUsMiniGame(game.miniGame) || game.miniGame === "hide_and_seek"
                ? undefined
                : buildScores(game);
        if (scores) {
            const signature = JSON.stringify(scores);
            if (signature !== this.lastScores) {
                this.lastScores = signature;
                this.scoresSentTo = new WeakSet();
            }
        }

        let scoresPacket: Uint8Array | undefined;
        for (const player of game.playerBarn.players) {
            if (player.disconnected || player.practiceBot) continue;

            // Also catches up players who joined since the last change.
            if (scores && !this.scoresSentTo.has(player)) {
                if (!scoresPacket) {
                    const stream = new net.MsgStream(new ArrayBuffer(scores.byteLength));
                    stream.serializeMsg(net.MsgType.MapScores, scores);
                    scoresPacket = stream.getBuffer();
                }
                // Never written to after this, so every player can share it.
                player.sendData(scoresPacket);
                this.scoresSentTo.add(player);
            }

            if (game.arenaPrivate || player.spectatorOnly || !player.userId) continue;
            const quests = player.questManager.mapSnapshot();
            const signature = JSON.stringify(quests);
            if (this.lastQuests.get(player) === signature) continue;
            this.lastQuests.set(player, signature);
            player.sendMsg(net.MsgType.MapQuests, quests, quests.byteLength);
        }
    }
}
