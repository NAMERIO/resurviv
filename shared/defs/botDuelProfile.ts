/** Shared by the private-arena roster and the actual practice opponent. */
export interface BotDuelProfile {
    name: string;
    outfit: string;
    difficulty: string;
}

export const BotDuelProfiles: Record<string, BotDuelProfile> = {
    bot_duel_easy: {
        name: "Cluck Cluck",
        outfit: "outfitCluckin",
        difficulty: "Level 1",
    },
    bot_duel_medium: {
        name: "Regular",
        outfit: "outfitFireball",
        difficulty: "Level 2",
    },
    bot_duel_hard: {
        name: "Sweat",
        outfit: "outfitGhoulFire",
        difficulty: "Level 3",
    },
    bot_duel_toxic: {
        name: "Final Boss",
        outfit: "outfitToxicFire",
        difficulty: "Level 4",
    },
};

export function getBotDuelProfile(miniGame?: string): BotDuelProfile | undefined {
    return miniGame && Object.hasOwn(BotDuelProfiles, miniGame)
        ? BotDuelProfiles[miniGame]
        : undefined;
}
