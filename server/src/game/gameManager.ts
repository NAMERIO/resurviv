import type { GameConnection } from "../net/connection";
import type { FindGamePrivateBody, GameData } from "../utils/types";

export abstract class GameManager {
    abstract sockets: Map<string, GameConnection>;

    abstract getPlayerCount(): number;

    abstract getById(id: string): GameData | undefined;

    abstract findGame(
        body: FindGamePrivateBody,
    ): Promise<{ gameId: string; forcedSpectator?: boolean }>;

    abstract kickPlayerByIP(encodedIp: string): void;

    abstract onOpen(conn: GameConnection): void;

    abstract onMsg(socketId: string, msg: ArrayBuffer): void;

    abstract onDatagram(socketId: string, data: Uint8Array): void;

    abstract onDrain(socketId: string): void;

    abstract onClose(socketId: string): void;
}
