import { ColorTilesPhase } from "../deathmatch/colorTiles";
import { type AbstractMsg, type BitStream, Constants } from "./net";

export class ColorTilesMsg implements AbstractMsg {
    totalGames = 1;
    roundNumber = 1;
    callNumber = 0;
    phase = ColorTilesPhase.Ready;
    targetColor = 0;
    timeLeft = 0;
    phaseTime = 0;
    aliveCount = 0;
    roundOver = false;
    matchOver = false;
    nextRoundIn = 0;
    roundWinner = "";
    matchWinner = "";
    tiles: number[] = [];
    standings: { name: string; points: number }[] = [];

    serialize(s: BitStream) {
        s.writeUint8(this.totalGames);
        s.writeUint8(this.roundNumber);
        s.writeUint16(this.callNumber);
        s.writeUint8(this.phase);
        s.writeUint8(this.targetColor);
        s.writeFloat(this.timeLeft, 0, 10, 10);
        s.writeFloat(this.phaseTime, 0, 10, 10);
        s.writeUint8(this.aliveCount);
        s.writeBoolean(this.roundOver);
        s.writeBoolean(this.matchOver);
        s.writeUint8(Math.ceil(this.nextRoundIn));
        s.writeString(this.roundWinner, Constants.PlayerNameMaxLen);
        s.writeString(this.matchWinner, Constants.PlayerNameMaxLen);
        s.writeArray(this.tiles, 8, (tile) => s.writeBits(tile, 4));
        s.writeArray(this.standings, 8, ({ name, points }) => {
            s.writeString(name, Constants.PlayerNameMaxLen);
            s.writeUint8(points);
        });
    }

    deserialize(s: BitStream) {
        this.totalGames = s.readUint8();
        this.roundNumber = s.readUint8();
        this.callNumber = s.readUint16();
        this.phase = s.readUint8();
        this.targetColor = s.readUint8();
        this.timeLeft = s.readFloat(0, 10, 10);
        this.phaseTime = s.readFloat(0, 10, 10);
        this.aliveCount = s.readUint8();
        this.roundOver = s.readBoolean();
        this.matchOver = s.readBoolean();
        this.nextRoundIn = s.readUint8();
        this.roundWinner = s.readString(Constants.PlayerNameMaxLen);
        this.matchWinner = s.readString(Constants.PlayerNameMaxLen);
        this.tiles = s.readArray(8, () => s.readBits(4));
        this.standings = s.readArray(8, () => ({
            name: s.readString(Constants.PlayerNameMaxLen),
            points: s.readUint8(),
        }));
    }
}
