import * as net from "../../../shared/net/net";
import { isBattleRoyaleMapName } from "../battleroyale/helpers";
import type { Game } from "./game";
import type { Player } from "./objects/player";

function scores(game: Game) {
    const msg = new net.MapScoresMsg();
    const dm = game.deathmatchRoundManager;
    const zone = game.zoneDeathmatchManager;
    const bomb = game.plantTheBombManager;
    if (dm.enabled) {
        msg.round = dm.roundNumber;
        msg.firstTo = dm.firstTo;
    } else if (zone.enabled) {
        msg.round = zone.roundNumber;
        msg.total = zone.totalGames;
    } else if (bomb.enabled) {
        msg.round = bomb.roundNumber;
        msg.total = bomb.settings?.totalRounds ?? 10;
    }

    const br = isBattleRoyaleMapName(game.mapName);
    const rows = new Map<string, net.MapScoreRow>();
    for (const player of game.playerBarn.matchPlayers) {
        if (player.spectatorOnly) continue;
        // Guests sharing a network must remain separate. Never send account keys.
        const key = player.userId
            ? player.getMatchParticipantKey()
            : `guest:${player.matchDataId}`;
        const row = rows.get(key) ?? {
            name: player.name,
            kills: 0,
            deaths: 0,
            damageDealt: 0,
            damageTaken: 0,
        };
        row.name = player.name;
        // Non-BR reconnects already inherit the previous kill count.
        row.kills = !player.userId
            ? player.killedIds.length
            : br
              ? row.kills + player.kills
              : Math.max(row.kills, player.kills);
        row.deaths += player.mapDeaths;
        row.damageDealt += player.damageDealt;
        row.damageTaken += player.damageTaken;
        rows.set(key, row);
    }
    msg.rows = Array.from(rows.values(), (row) => ({
        ...row,
        damageDealt: Math.round(row.damageDealt),
        damageTaken: Math.round(row.damageTaken),
    }));
    return msg;
}

export class MapUpdates {
    private next = 0;
    private finished = false;
    private lastScores = "";
    private delivered = new WeakSet<Player>();
    private personal = new WeakMap<Player, string>();

    send(game: Game) {
        const now = performance.now();
        if (this.finished || (now < this.next && !game.over)) return;
        this.next = now + 500;
        this.finished = game.over;

        // Avoid disclosing hidden roles or revealing the identity of seekers.
        const board =
            game.miniGame === "among_us" || game.miniGame === "hide_and_seek"
                ? null
                : scores(game);
        const key = JSON.stringify(board);
        if (key !== this.lastScores) {
            this.lastScores = key;
            this.delivered = new WeakSet<Player>();
        }
        let packet: Uint8Array | undefined;
        for (const player of game.playerBarn.players) {
            if (player.disconnected) continue;
            if (board && !this.delivered.has(player)) {
                if (!packet) {
                    const stream = new net.MsgStream(
                        new ArrayBuffer(
                            9 + board.rows.length * (net.Constants.PlayerNameMaxLen + 12),
                        ),
                    );
                    stream.serializeMsg(net.MsgType.MapScores, board);
                    packet = stream.getBuffer();
                }
                player.sendData(packet.slice());
                this.delivered.add(player);
            }
            if (game.arenaPrivate || player.spectatorOnly || !player.userId) continue;
            const msg = player.questManager.mapSnapshot();
            const signature = JSON.stringify(msg);
            if (this.personal.get(player) === signature) continue;
            this.personal.set(player, signature);
            const bytes =
                4 + msg.entries.reduce((n, entry) => n + entry.id.length + 6, 0);
            player.sendMsg(net.MsgType.MapQuests, msg, bytes);
        }
    }
}
