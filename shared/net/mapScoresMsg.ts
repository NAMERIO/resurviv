import { type AbstractMsg, type BitStream, Constants } from "./net";

export type MapScoreRow = {
    name: string;
    kills: number;
    deaths: number;
    damageDealt: number;
    damageTaken: number;
};

/** Match totals shown on the big map's "Stats" tab. */
export class MapScoresMsg implements AbstractMsg {
    round = 0;
    total = 0;
    firstTo = 0;
    rows: MapScoreRow[] = [];

    get byteLength() {
        // msg type + round + total + firstTo + row count, then fixed-size rows.
        return 1 + 4 + 2 + 2 + 2 + this.rows.length * (Constants.PlayerNameMaxLen + 16);
    }

    serialize(s: BitStream) {
        s.writeUint32(this.round);
        s.writeUint16(this.total);
        s.writeUint16(this.firstTo);
        s.writeArray(this.rows, 16, (row) => {
            s.writeString(row.name, Constants.PlayerNameMaxLen);
            s.writeUint32(row.kills);
            s.writeUint32(row.deaths);
            s.writeUint32(Math.round(row.damageDealt));
            s.writeUint32(Math.round(row.damageTaken));
        });
    }

    deserialize(s: BitStream) {
        this.round = s.readUint32();
        this.total = s.readUint16();
        this.firstTo = s.readUint16();
        this.rows = s.readArray(16, () => ({
            name: s.readString(Constants.PlayerNameMaxLen),
            kills: s.readUint32(),
            deaths: s.readUint32(),
            damageDealt: s.readUint32(),
            damageTaken: s.readUint32(),
        }));
    }
}
