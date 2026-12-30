import { DeadlyTrailsPhase } from "../deathmatch/deadlyTrails";
import type { Vec2 } from "../utils/v2";
import { type AbstractMsg, type BitStream, Constants } from "./net";

export class DeadlyTrailsMsg implements AbstractMsg {
    totalGames = 1;
    roundNumber = 1;
    phase = DeadlyTrailsPhase.Ready;
    timeLeft = 0;
    phaseTime = 0;
    zoneFrom = 0;
    zoneTo = 0;
    aliveCount = 0;
    roundOver = false;
    matchOver = false;
    nextRoundIn = 0;
    roundWinner = "";
    matchWinner = "";
    riders: { playerId: number; color: number }[] = [];
    standings: { name: string; points: number; color: number }[] = [];

    serialize(s: BitStream) {
        s.writeUint8(this.totalGames);
        s.writeUint8(this.roundNumber);
        s.writeUint8(this.phase);
        s.writeFloat(this.timeLeft, 0, 64, 12);
        s.writeFloat(this.phaseTime, 0, 64, 12);
        s.writeFloat(this.zoneFrom, 0, 128, 12);
        s.writeFloat(this.zoneTo, 0, 128, 12);
        s.writeUint8(this.aliveCount);
        s.writeBoolean(this.roundOver);
        s.writeBoolean(this.matchOver);
        s.writeUint8(Math.ceil(this.nextRoundIn));
        s.writeString(this.roundWinner, Constants.PlayerNameMaxLen);
        s.writeString(this.matchWinner, Constants.PlayerNameMaxLen);
        s.writeArray(this.riders, 8, ({ playerId, color }) => {
            s.writeUint16(playerId);
            s.writeUint8(color);
        });
        s.writeArray(this.standings, 8, ({ name, points, color }) => {
            s.writeString(name, Constants.PlayerNameMaxLen);
            s.writeUint8(points);
            s.writeUint8(color);
        });
    }

    deserialize(s: BitStream) {
        this.totalGames = s.readUint8();
        this.roundNumber = s.readUint8();
        this.phase = s.readUint8();
        this.timeLeft = s.readFloat(0, 64, 12);
        this.phaseTime = s.readFloat(0, 64, 12);
        this.zoneFrom = s.readFloat(0, 128, 12);
        this.zoneTo = s.readFloat(0, 128, 12);
        this.aliveCount = s.readUint8();
        this.roundOver = s.readBoolean();
        this.matchOver = s.readBoolean();
        this.nextRoundIn = s.readUint8();
        this.roundWinner = s.readString(Constants.PlayerNameMaxLen);
        this.matchWinner = s.readString(Constants.PlayerNameMaxLen);
        this.riders = s.readArray(8, () => ({
            playerId: s.readUint16(),
            color: s.readUint8(),
        }));
        this.standings = s.readArray(8, () => ({
            name: s.readString(Constants.PlayerNameMaxLen),
            points: s.readUint8(),
            color: s.readUint8(),
        }));
    }
}

export class DeadlyTrailsPointsMsg implements AbstractMsg {
    trails: { color: number; points: Vec2[] }[] = [];

    serialize(s: BitStream) {
        s.writeArray(this.trails, 8, ({ color, points }) => {
            s.writeUint8(color);
            s.writeArray(points, 8, (point) => s.writeMapPos(point));
        });
    }

    deserialize(s: BitStream) {
        this.trails = s.readArray(8, () => ({
            color: s.readUint8(),
            points: s.readArray(8, () => s.readMapPos()),
        }));
    }
}
