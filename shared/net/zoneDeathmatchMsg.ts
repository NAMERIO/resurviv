import { type AbstractMsg, type BitStream, Constants } from "./net";

export class ZoneDeathmatchMsg implements AbstractMsg {
    firstTo = 1;
    roundNumber = 1;
    respawnsClosed = false;
    roundOver = false;
    matchOver = false;
    nextRoundIn = 0;
    roundWinner = "";
    firstRoundShown = 1;
    roundResults: { name: string; wins: number }[] = [];

    serialize(s: BitStream) {
        s.writeUint8(this.firstTo);
        s.writeUint16(this.roundNumber);
        s.writeBoolean(this.respawnsClosed);
        s.writeBoolean(this.roundOver);
        s.writeBoolean(this.matchOver);
        s.writeUint8(Math.ceil(this.nextRoundIn));
        s.writeString(this.roundWinner, Constants.PlayerNameMaxLen);
        s.writeUint16(this.firstRoundShown);
        s.writeArray(this.roundResults, 8, ({ name, wins }) => {
            s.writeString(name, Constants.PlayerNameMaxLen);
            s.writeUint8(wins);
        });
    }

    deserialize(s: BitStream) {
        this.firstTo = s.readUint8();
        this.roundNumber = s.readUint16();
        this.respawnsClosed = s.readBoolean();
        this.roundOver = s.readBoolean();
        this.matchOver = s.readBoolean();
        this.nextRoundIn = s.readUint8();
        this.roundWinner = s.readString(Constants.PlayerNameMaxLen);
        this.firstRoundShown = s.readUint16();
        this.roundResults = s.readArray(8, () => ({
            name: s.readString(Constants.PlayerNameMaxLen),
            wins: s.readUint8(),
        }));
    }
}
