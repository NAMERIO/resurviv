import { type AbstractMsg, type BitStream, Constants } from "./net";

export class ZoneDeathmatchMsg implements AbstractMsg {
    totalGames = 1;
    roundNumber = 1;
    respawnsClosed = false;
    roundOver = false;
    matchOver = false;
    nextRoundIn = 0;
    roundWinner = "";
    matchWinner = "";
    standings: { name: string; halfPoints: number }[] = [];

    serialize(s: BitStream) {
        s.writeUint8(this.totalGames);
        s.writeUint16(this.roundNumber);
        s.writeBoolean(this.respawnsClosed);
        s.writeBoolean(this.roundOver);
        s.writeBoolean(this.matchOver);
        s.writeUint8(Math.ceil(this.nextRoundIn));
        s.writeString(this.roundWinner, Constants.PlayerNameMaxLen);
        s.writeString(this.matchWinner, Constants.PlayerNameMaxLen);
        s.writeArray(this.standings, 8, ({ name, halfPoints }) => {
            s.writeString(name, Constants.PlayerNameMaxLen);
            s.writeUint16(halfPoints);
        });
    }

    deserialize(s: BitStream) {
        this.totalGames = s.readUint8();
        this.roundNumber = s.readUint16();
        this.respawnsClosed = s.readBoolean();
        this.roundOver = s.readBoolean();
        this.matchOver = s.readBoolean();
        this.nextRoundIn = s.readUint8();
        this.roundWinner = s.readString(Constants.PlayerNameMaxLen);
        this.matchWinner = s.readString(Constants.PlayerNameMaxLen);
        this.standings = s.readArray(8, () => ({
            name: s.readString(Constants.PlayerNameMaxLen),
            halfPoints: s.readUint16(),
        }));
    }
}
