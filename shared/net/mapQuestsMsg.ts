import type { AbstractMsg, BitStream } from "./net";

export type MapQuestEntry = { id: string; delta: number; reset: boolean };

/** A player's unsaved quest progress for this match, shown next to the big map. */
export class MapQuestsMsg implements AbstractMsg {
    kills = 0;
    entries: MapQuestEntry[] = [];

    get byteLength() {
        // msg type + kills + entry count, then each entry's
        // null-terminated id + uint32 delta + uint8 reset flag.
        return (
            1 +
            2 +
            1 +
            this.entries.reduce((total, entry) => total + entry.id.length + 1 + 4 + 1, 0)
        );
    }

    serialize(s: BitStream) {
        s.writeUint16(this.kills);
        s.writeArray(this.entries, 8, (entry) => {
            s.writeString(entry.id);
            s.writeUint32(entry.delta);
            s.writeBoolean(entry.reset);
        });
    }

    deserialize(s: BitStream) {
        this.kills = s.readUint16();
        this.entries = s.readArray(8, () => ({
            id: s.readString(),
            delta: s.readUint32(),
            reset: s.readBoolean(),
        }));
    }
}
