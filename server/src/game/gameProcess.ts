import NanoTimer from "nanotimer";
import { platform } from "os";
import type { NetTransportKind } from "../../../shared/net/netcode";
import { Config } from "../config";
import { logErrorToWebhook } from "../utils/serverHelpers";
import { type ProcessMsg, ProcessMsgType } from "../utils/types";
import { Game } from "./game";

let game: Game | undefined;

function sendMsg(msg: ProcessMsg) {
    process.send!(msg);
}

process.on("disconnect", () => {
    process.exit();
});

const socketMsgs: Array<{
    socketId: string;
    data: Uint8Array;
}> = [];

const socketDatagrams: Array<{
    socketId: string;
    data: Uint8Array;
}> = [];

const socketIps = new Map<string, string>();

function flushSocketMsgs() {
    if (!socketMsgs.length && !socketDatagrams.length) return;
    sendMsg({
        type: ProcessMsgType.ServerSocketMsg,
        msgs: socketMsgs,
        datagrams: socketDatagrams.length ? socketDatagrams : undefined,
    });
    socketMsgs.length = 0;
    socketDatagrams.length = 0;
}

const socketTransports = new Map<
    string,
    { transport: NetTransportKind; datagrams: boolean }
>();

let lastMsgTime = Date.now();

process.on("message", async (msg: ProcessMsg) => {
    if (msg.type) {
        lastMsgTime = Date.now();
    }

    if (msg.type === ProcessMsgType.Create && !game) {
        game = new Game(
            msg.id,
            msg.config,
            (id, data) => {
                socketMsgs.push({
                    socketId: id,
                    data,
                });
            },
            (id, reason) => {
                sendMsg({
                    type: ProcessMsgType.SocketClose,
                    socketId: id,
                    reason,
                });
            },
            (msg) => {
                sendMsg(msg);
                if (msg.stopped) {
                    game = undefined;
                }
            },
        );

        game.netSockets = socketTransports;
        game.sendSocketDatagram = (id, data) => {
            socketDatagrams.push({ socketId: id, data });
        };

        await game.init();
        sendMsg({
            type: ProcessMsgType.Created,
        });
    }

    if (msg.type === ProcessMsgType.SocketOpen) {
        socketIps.set(msg.socketId, msg.ip);
        socketTransports.set(msg.socketId, {
            transport: msg.transport ?? "websocket",
            datagrams: !!msg.datagrams,
        });
        return;
    }
    if (msg.type === ProcessMsgType.SocketClose) {
        socketIps.delete(msg.socketId);
        socketTransports.delete(msg.socketId);
    }

    if (!game) return;

    switch (msg.type) {
        case ProcessMsgType.AddJoinToken:
            game.addJoinTokens(msg.tokens, msg.autoFill);
            break;
        case ProcessMsgType.KickPlayerByIP:
            game.kickPlayerByIP(msg.encodedIp);
            break;
        case ProcessMsgType.ClientSocketMsg:
            game.handleMsg(
                msg.data as ArrayBuffer,
                msg.socketId,
                socketIps.get(msg.socketId) ?? "",
            );
            break;
        case ProcessMsgType.SocketClose:
            game.handleSocketClose(msg.socketId);
            break;
        case ProcessMsgType.ClientDatagram:
            for (const dgram of msg.datagrams) {
                game.handleDatagram(
                    dgram.data instanceof Uint8Array
                        ? dgram.data
                        : new Uint8Array(dgram.data),
                    dgram.socketId,
                );
            }
            break;
        case ProcessMsgType.SocketCongestion:
            game.setSocketCongested(msg.socketId, msg.congested);
            break;
        case ProcessMsgType.SocketStats:
            game.setSocketStats(msg.stats);
            break;
    }
});

setInterval(() => {
    if (Date.now() - lastMsgTime > 60000) {
        console.log("Game process has not received a message in 60 seconds, exiting");
        process.exit();
    }

    if (game) {
        game?.updateData();
    } else {
        sendMsg({
            type: ProcessMsgType.KeepAlive,
        });
    }
}, 5000);

// setInterval on windows sucks
// and doesn't give accurate timings
if (platform() === "win32") {
    new NanoTimer().setInterval(
        () => {
            game?.update();
        },
        "",
        `${1000 / Config.gameTps}m`,
    );

    new NanoTimer().setInterval(
        () => {
            game?.netSync();
            flushSocketMsgs();
        },
        "",
        `${1000 / Config.netSyncTps}m`,
    );
} else {
    setInterval(() => {
        game?.update();
    }, 1000 / Config.gameTps);

    setInterval(() => {
        game?.netSync();
        flushSocketMsgs();
    }, 1000 / Config.netSyncTps);
}

process.on("uncaughtException", async (err) => {
    console.error(err);
    game = undefined;

    await logErrorToWebhook("server", "Game process error", err);

    process.exit(1);
});
