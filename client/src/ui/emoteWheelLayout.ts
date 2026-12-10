import { EmoteSlot } from "../../../shared/gameConfig";

export type EmoteWheelSlotCount = 4 | 6 | 8;

export const EmoteWheelSlotCounts: EmoteWheelSlotCount[] = [4, 6, 8];

const slotOrder: Record<EmoteWheelSlotCount, EmoteSlot[]> = {
    4: [EmoteSlot.Top, EmoteSlot.Right, EmoteSlot.Bottom, EmoteSlot.Left],
    6: [
        EmoteSlot.Top,
        EmoteSlot.TopRight,
        EmoteSlot.BottomRight,
        EmoteSlot.Bottom,
        EmoteSlot.BottomLeft,
        EmoteSlot.TopLeft,
    ],
    8: [
        EmoteSlot.Top,
        EmoteSlot.TopRight,
        EmoteSlot.Right,
        EmoteSlot.BottomRight,
        EmoteSlot.Bottom,
        EmoteSlot.BottomLeft,
        EmoteSlot.Left,
        EmoteSlot.TopLeft,
    ],
};

const wedgeInfo: Record<
    EmoteWheelSlotCount,
    { name: string; baseRot: number; radius: number }
> = {
    4: { name: "quarter", baseRot: 0, radius: 78 },
    6: { name: "sixth", baseRot: 0, radius: 82 },
    8: { name: "eighth", baseRot: 67.5, radius: 86 },
};

const wedgeClasses = [
    "ui-emote8",
    "ui-emote8-n",
    "ui-emote8-ne",
    "ui-emote8-e",
    "ui-emote8-se",
    "ui-emote8-s",
    "ui-emote8-sw",
    "ui-emote8-w",
    "ui-emote8-nw",
    "ui-emote-quarter",
    "ui-emote-sixth",
    "ui-emote-eighth",
].join(" ");

const bgClasses = "ui-emote-bg-quarter ui-emote-bg-sixth ui-emote-bg-eighth";

export interface EmoteWheelSlotLayout {
    slot: EmoteSlot;
    angle: number;
    halfWidth: number;
}

export function getEmoteWheelSlots(count: EmoteWheelSlotCount): EmoteSlot[] {
    return slotOrder[count];
}

export function normalizeEmoteWheelSlots(count: unknown): EmoteWheelSlotCount {
    return count === 4 || count === 6 ? count : 8;
}

export function getEmoteWheelLayout(
    count: EmoteWheelSlotCount,
    rotated: boolean,
): EmoteWheelSlotLayout[] {
    const step = 360 / count;
    return slotOrder[count].map((slot, i) => ({
        slot,
        angle: i * step + (rotated ? step / 2 : 0),
        halfWidth: step / 2,
    }));
}

export function applyEmoteWheelLayout(
    elems: Map<EmoteSlot, JQuery<HTMLElement>>,
    count: EmoteWheelSlotCount,
    rotated: boolean,
) {
    const info = wedgeInfo[count];
    const layout = getEmoteWheelLayout(count, rotated);
    const used = new Set(layout.map((l) => l.slot));

    for (const [slot, elem] of elems) {
        if (!used.has(slot)) {
            elem.css("display", "none");
        }
    }

    for (const l of layout) {
        const elem = elems.get(l.slot);
        if (!elem) continue;
        elem.css("display", "")
            .removeClass(wedgeClasses)
            .addClass(`ui-emote-${info.name}`);
        elem.children(".ui-emote")
            .css(
                "transform",
                `translate(-50%, -50%) rotate(${l.angle + info.baseRot}deg)`,
            )
            .filter(".ui-emote-bg-quarter, .ui-emote-bg-sixth, .ui-emote-bg-eighth")
            .removeClass(bgClasses)
            .addClass(`ui-emote-bg-${info.name}`);
        const rad = (l.angle * Math.PI) / 180;
        elem.children(".ui-emote-image, .customize-col").css({
            "margin-left": `${Math.round(Math.sin(rad) * info.radius)}px`,
            "margin-top": `${Math.round(-Math.cos(rad) * info.radius)}px`,
        });
    }
}
