import type {
    ButtonInteraction,
    ComponentType,
    Interaction,
    Message,
    RepliableInteraction,
    StringSelectMenuInteraction,
} from "discord.js";
import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { hc } from "hono/client";
import type { PrivateRouteApp } from "../../server/src/api/routes/private/private";
import { Logger } from "../../shared/utils/logger";
import {
    API_URL,
    Config,
    DISCORD_GUILD_ID,
    DISCORD_OWNER_ROLE_ID,
    DISCORD_ROLE_ID,
} from "./config";

// we love enums
export const enum Command {
    Clan = "clan",
    Mmr = "mmr",
    MmrHistory = "mmr_history",
    Ranked = "ranked",
    RankedLeaderboard = "ranked_leaderboard",
    RankedSession = "ranked_session",
    BanIp = "ban_ip",
    FindDiscordUserSlug = "find_discord_user_slug",
    BanAccount = "ban_account",
    SearchPlayer = "search_player",
    SearchIp = "search_ip",
    UnbanAccount = "unban_account",
    ShopBan = "shop_ban",
    ShopUnban = "shop_unban",
    UnbanIp = "unban_ip",
    SetMatchDataName = "set_match_data_name",
    SetAccountName = "set_account_name",
    GiveItem = "give_item",
    RemoveItem = "remove_item",
    GiveGp = "give_gp",
    RemoveGp = "remove_gp",
    Debit = "debit",
    GetGp = "get_gp",
    AddCgp = "addcgp",
    RemoveCgp = "removecgp",
    ClanWarCgp = "clanwarcgp",
    SetKillCgp = "setkillcgp",
    SetWinCgp = "setwincgp",
    GpLeaderboard = "gp_leaderboard",
    TopRankPlayers = "rank_leadrboard",
    CoinFlip = "coinflip",
    CoinFlipHistory = "coinflip_history",
    Blackjack = "blackjack",
    Balance = "balance",
    ListGameModes = "list_game_modes",
    SetGameMode = "set_game_mode",
    SetBattleRoyaleMode = "set_battle_royale_mode",
    SetPauseClanStats = "set_pause_clan_stats",
    SetLockClanJoins = "set_lock_clan_joins",
    BattlePassEnd = "battlepass_end",
    SetClientTheme = "set_client_theme",
    FuturedYoutubers = "futured-youtubers",
    RemoveFuturedYoutubers = "remove-futured-youtubers",
    SendFeaturedBundles = "send_featured_bundles",
    ResetFeaturedBundlesTimer = "reset_featured_bundles_timer",
}

export const honoClient = hc<PrivateRouteApp>(API_URL, {
    headers: {
        "survev-api-key": Config.secrets.SURVEV_API_KEY,
    },
});

export function isAdmin(interaction: Interaction) {
    if (interaction.guild?.id !== DISCORD_GUILD_ID) {
        return false;
    }

    if (interaction.inCachedGuild()) {
        return interaction.member.permissions.has(PermissionFlagsBits.Administrator);
    }

    return false;
}

export function hasBotPermission(interaction: Interaction): boolean {
    if (interaction.guild?.id !== DISCORD_GUILD_ID) {
        return false;
    }

    if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        return true;
    }

    if (interaction.inCachedGuild()) {
        return (
            interaction.member.roles.cache.has(DISCORD_ROLE_ID) ||
            interaction.member.roles.cache.has(DISCORD_OWNER_ROLE_ID)
        );
    }

    return false;
}

export function hasOwnerPermission(interaction: Interaction): boolean {
    if (interaction.guild?.id !== DISCORD_GUILD_ID) {
        return false;
    }

    if (!interaction.inCachedGuild()) {
        return false;
    }

    return interaction.member.roles.cache.has(DISCORD_OWNER_ROLE_ID);
}

const TIMEOUT_IN_SECONDS = 60;

/**
 * generic collector that handles timeouts and only allows interactions buy the original user
 */
export function createCollector<
    T extends ButtonInteraction | StringSelectMenuInteraction,
>({
    response,
    onCollect,
    options,
}: {
    response: Message;
    onCollect: (interaction: T) => Promise<void>;
    options: {
        interaction: RepliableInteraction;
        originalUserId: string;
        componentType: ComponentType.Button | ComponentType.StringSelect;
    };
}) {
    const collector = response.createMessageComponentCollector({
        filter: (i) => i.user.id === options.originalUserId,
        componentType: options.componentType,
        time: TIMEOUT_IN_SECONDS * 1000,
    });

    collector.on("collect", async (interaction: T) => {
        await onCollect(interaction);
        collector.stop("completed");
    });

    collector.on("ignore", async (interaction: RepliableInteraction) => {
        await interaction.reply({
            content: "You are not the original creator. Please create a new command.",
            flags: MessageFlags.Ephemeral,
        });
    });

    collector.on("end", async (_, reason) => {
        if (reason === "time") {
            await options.interaction.editReply({
                content: "Timed out, please try again.",
                components: [],
                embeds: [],
            });
            return;
        }
    });
}

export const botLogger = new Logger(Config.logging, "Bot");
