import {
    ApplicationCommandOptionType,
    type ChatInputCommandInteraction,
    type SlashCommandOptionsOnlyBuilder,
    type SlashCommandSubcommandsOnlyBuilder,
} from "discord.js";
import {
    zAddClanWarCgpBody,
    zListFeaturedYoutubersBody,
    zRemoveFeaturedYoutuberBody,
    zResetFeaturedBundlesTimerBody,
    zSendFeaturedBundlesBody,
    zSetBattlePassEndBody,
    zSetBattleRoyaleModeBody,
    zSetClanCgpValueBody,
    zSetClientThemeBody,
    zSetGameModeBody,
    zSetLockClanJoinsBody,
    zSetPauseClanStatsBody,
} from "../../../server/src/utils/types";
import {
    zBanAccountParams,
    zBanIpParams,
    zDebitParams,
    zFindDiscordUserSlugParams,
    zGetGpParams,
    zGiveGpParams,
    zGiveItemParams,
    zRemoveGpParams,
    zRemoveItemParams,
    zSetAccountNameParams,
    zSetMatchDataNameParams,
    zShopBanAccountParams,
    zShopUnbanAccountParams,
    zUnbanAccountParams,
    zUnbanIpParams,
} from "../../../shared/types/moderation";
import { Command } from "../utils";
import { balanceHandler } from "./balance";
import { blackjackHandler } from "./blackjack";
import { clanCommand, handleClan } from "./clan";
import { coinFlipHandler } from "./coinflip";
import { coinFlipHistoryHandler } from "./coinflip-history";
import { gpLeaderboardHandler } from "./gp-leaderboard";
import { createCommand, createSlashCommand, genericExecute } from "./helpers";
import { listGameModesHandler } from "./list-game-modes";
import {
    mmrHandler,
    mmrHistoryHandler,
    rankedHandler,
    rankedLeaderboardHandler,
} from "./ranked";
import { rankedSessionHandler } from "./ranked-session";
import { searchIpHandler } from "./search-ip";
import { searchPlayersHandler } from "./search-player";
import { topRankPlayersHandler } from "./top-rank-players";

/**
 * for generic commands that only makes an api call and return it's meessage
 */
const commands = {
    [Command.BanIp]: createCommand({
        name: Command.BanIp,
        description: "ban an IP",
        optionValidator: zBanIpParams,
        options: [
            {
                name: "ips",
                description: "The IP to ban",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "ban_reason",
                description: "The reason for the ban",
                required: false,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "is_encoded",
                description: "If the IP is encoded or raw (defaults to true)",
                required: false,
                type: ApplicationCommandOptionType.Boolean,
            },
            {
                name: "ip_ban_duration",
                description: "The duration for the IP ban (defaults to 7 days)",
                required: false,
                type: ApplicationCommandOptionType.Integer,
            },
            {
                name: "permanent",
                description: "If the IP ban is permanent, will ignore the duration",
                required: false,
                type: ApplicationCommandOptionType.Boolean,
            },
        ],
    }),
    [Command.BanAccount]: createCommand({
        name: Command.BanAccount,
        description: "ban an account",
        optionValidator: zBanAccountParams,
        options: [
            {
                name: "slug",
                description: "The account slug to ban",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "ban_reason",
                description: "The reason for the ban",
                required: false,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "ip_ban_duration",
                description: "The duration for the IP ban (defaults to 7 days)",
                required: false,
                type: ApplicationCommandOptionType.Integer,
            },
            {
                name: "ip_ban_permanent",
                description: "If the IP ban is permanent, will ignore the duration",
                required: false,
                type: ApplicationCommandOptionType.Boolean,
            },
        ],
    }),
    [Command.UnbanAccount]: createCommand({
        name: Command.UnbanAccount,
        description: "unban an account",
        optionValidator: zUnbanAccountParams,
        options: [
            {
                name: "slug",
                description: "The account slug to unban",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
        ],
    }),
    [Command.ShopBan]: createCommand({
        name: Command.ShopBan,
        description: "ban an account from the shop, market and GP transfers",
        optionValidator: zShopBanAccountParams,
        options: [
            {
                name: "slug",
                description: "The account slug to shop ban",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "ban_reason",
                description: "The reason for the shop ban",
                required: false,
                type: ApplicationCommandOptionType.String,
            },
        ],
    }),
    [Command.ShopUnban]: createCommand({
        name: Command.ShopUnban,
        description: "remove a shop ban from an account",
        optionValidator: zShopUnbanAccountParams,
        options: [
            {
                name: "slug",
                description: "The account slug to remove the shop ban from",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
        ],
    }),
    [Command.UnbanIp]: createCommand({
        name: Command.UnbanIp,
        description: "unban an ip",
        optionValidator: zUnbanIpParams,
        options: [
            {
                name: "ip",
                description: "The ip to unban",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "is_encoded",
                description: "If the IP is encoded or raw (defaults to true)",
                required: false,
                type: ApplicationCommandOptionType.Boolean,
            },
        ],
    }),
    [Command.SetMatchDataName]: createCommand({
        name: Command.SetMatchDataName,
        description:
            "update the name of a player in a game, useful for purging bad names from leaderboards",
        optionValidator: zSetMatchDataNameParams,
        options: [
            {
                name: "current_name",
                description: "The current name of the player",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "new_name",
                description: "The new name of the player",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
        ],
    }),
    [Command.SetAccountName]: createCommand({
        name: Command.SetAccountName,
        description: "update the username of an account",
        optionValidator: zSetAccountNameParams,
        options: [
            {
                name: "current_slug",
                description: "The current slug of the account",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "new_name",
                description:
                    "The new name of the account (get randomized if not provided)",
                required: false,
                type: ApplicationCommandOptionType.String,
            },
        ],
    }),
    [Command.FindDiscordUserSlug]: createCommand({
        name: Command.FindDiscordUserSlug,
        description: "Find the slug for a discord user",
        optionValidator: zFindDiscordUserSlugParams,
        options: [
            {
                name: "discord_user",
                description: "find the in game slug for a discord user",
                required: true,
                type: ApplicationCommandOptionType.User,
            },
        ],
    }),
    [Command.GiveItem]: createCommand({
        name: Command.GiveItem,
        description: "Give an item to a user",
        optionValidator: zGiveItemParams,
        isPrivateRoute: true,
        options: [
            {
                name: "item",
                description: "The item to give",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "slug",
                description: "The account slug to give the item to",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "source",
                description: "The source of the item",
                required: false,
                type: ApplicationCommandOptionType.String,
            },
        ],
    }),
    [Command.RemoveItem]: createCommand({
        name: Command.RemoveItem,
        description: "remove an item from a user",
        optionValidator: zRemoveItemParams,
        isPrivateRoute: true,
        options: [
            {
                name: "item",
                description: "The item to remove",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "slug",
                description: "The account slug to remove the item from",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
        ],
    }),
    [Command.GiveGp]: createCommand({
        name: Command.GiveGp,
        description: "Give GP to a user",
        optionValidator: zGiveGpParams,
        isPrivateRoute: true,
        ownerOnly: true,
        options: [
            {
                name: "slug",
                description: "The account slug to give GP to",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "value",
                description: "The amount of GP to add",
                required: true,
                type: ApplicationCommandOptionType.Integer,
            },
        ],
    }),
    [Command.RemoveGp]: createCommand({
        name: Command.RemoveGp,
        description: "Remove GP from a user",
        optionValidator: zRemoveGpParams,
        isPrivateRoute: true,
        ownerOnly: true,
        options: [
            {
                name: "slug",
                description: "The account slug to remove GP from",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "value",
                description: "The amount of GP to remove",
                required: true,
                type: ApplicationCommandOptionType.Integer,
            },
        ],
    }),
    [Command.Debit]: createCommand({
        name: Command.Debit,
        description:
            "Take GP from a user, putting them in debt if they don't have enough",
        optionValidator: zDebitParams,
        isPrivateRoute: true,
        ownerOnly: true,
        options: [
            {
                name: "slug",
                description: "The account slug to debit",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "value",
                description: "The amount of GP to take",
                required: true,
                type: ApplicationCommandOptionType.Integer,
            },
        ],
    }),
    [Command.GetGp]: createCommand({
        name: Command.GetGp,
        description: "Get a user's GP balance",
        optionValidator: zGetGpParams,
        isPrivateRoute: true,
        ownerOnly: true,
        options: [
            {
                name: "slug",
                description: "The account slug to check",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
        ],
    }),
    [Command.AddCgp]: createCommand({
        name: Command.AddCgp,
        description: "Add clan war CGP to a clan",
        optionValidator: zAddClanWarCgpBody,
        isPrivateRoute: true,
        ownerOrAdmin: true,
        options: [
            {
                name: "clan",
                description: "Clan name, slug, or id",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "amount",
                description: "CGP amount to award",
                required: true,
                type: ApplicationCommandOptionType.Integer,
            },
            {
                name: "opponent",
                description: "Opponent clan name",
                required: false,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "result",
                description: "Result: win, loss, or draw",
                required: false,
                type: ApplicationCommandOptionType.String,
            },
        ],
    }),
    [Command.RemoveCgp]: createCommand({
        name: Command.RemoveCgp,
        description: "Remove clan war CGP from a clan",
        optionValidator: zAddClanWarCgpBody,
        isPrivateRoute: true,
        ownerOrAdmin: true,
        options: [
            {
                name: "clan",
                description: "Clan name, slug, or id",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "amount",
                description: "CGP amount to remove",
                required: true,
                type: ApplicationCommandOptionType.Integer,
            },
            {
                name: "opponent",
                description: "Adjustment note",
                required: false,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "result",
                description: "Result: win, loss, or draw",
                required: false,
                type: ApplicationCommandOptionType.String,
            },
        ],
    }),
    [Command.ClanWarCgp]: createCommand({
        name: Command.ClanWarCgp,
        description: "Add clan war CGP to a clan",
        optionValidator: zAddClanWarCgpBody,
        isPrivateRoute: true,
        ownerOrAdmin: true,
        options: [
            {
                name: "clan",
                description: "Clan name, slug, or id",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "amount",
                description: "CGP amount to award",
                required: true,
                type: ApplicationCommandOptionType.Integer,
            },
            {
                name: "opponent",
                description: "Opponent clan name",
                required: false,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "result",
                description: "Result: win, loss, or draw",
                required: false,
                type: ApplicationCommandOptionType.String,
            },
        ],
    }),
    [Command.SetKillCgp]: createCommand({
        name: Command.SetKillCgp,
        description: "Set CGP earned per kill",
        optionValidator: zSetClanCgpValueBody,
        isPrivateRoute: true,
        ownerOnly: true,
        options: [
            {
                name: "value",
                description: "CGP per kill before multipliers",
                required: true,
                type: ApplicationCommandOptionType.Number,
            },
        ],
    }),
    [Command.SetWinCgp]: createCommand({
        name: Command.SetWinCgp,
        description: "Set CGP earned per win",
        optionValidator: zSetClanCgpValueBody,
        isPrivateRoute: true,
        ownerOnly: true,
        options: [
            {
                name: "value",
                description: "CGP per win",
                required: true,
                type: ApplicationCommandOptionType.Number,
            },
        ],
    }),
    [Command.SetGameMode]: createCommand({
        name: Command.SetGameMode,
        description: "Sets a game mode in the API",
        optionValidator: zSetGameModeBody,
        isPrivateRoute: true,
        options: [
            {
                name: "index",
                description: "The mode index, e.g 0 for solo / first play button",
                required: true,
                type: ApplicationCommandOptionType.Integer,
            },
            {
                name: "mode_type",
                description: "deathmatch or br",
                required: true,
                type: ApplicationCommandOptionType.String,
                choices: [
                    { name: "Deathmatch", value: "deathmatch" },
                    { name: "Battle Royale", value: "br" },
                ],
            },
            {
                name: "map_name",
                description: "The map name",
                required: false,
                type: ApplicationCommandOptionType.String,
            },
            {
                name: "team_mode",
                description: "The team mode",
                required: false,
                type: ApplicationCommandOptionType.Integer,
            },
            {
                name: "enabled",
                description: "If the mode is enabled",
                required: false,
                type: ApplicationCommandOptionType.Boolean,
            },
        ],
    }),
    [Command.SetBattleRoyaleMode]: createCommand({
        name: Command.SetBattleRoyaleMode,
        description: "Enable or disable Battle Royale mode",
        optionValidator: zSetBattleRoyaleModeBody,
        isPrivateRoute: true,
        options: [
            {
                name: "enabled",
                description: "If Battle Royale mode is enabled",
                required: true,
                type: ApplicationCommandOptionType.Boolean,
            },
        ],
    }),
    [Command.SetPauseClanStats]: createCommand({
        name: Command.SetPauseClanStats,
        description: "Pause or resume clan kill and win tracking",
        optionValidator: zSetPauseClanStatsBody,
        isPrivateRoute: true,
        options: [
            {
                name: "enabled",
                description: "If clan stat tracking is paused",
                required: true,
                type: ApplicationCommandOptionType.Boolean,
            },
        ],
    }),
    [Command.SetLockClanJoins]: createCommand({
        name: Command.SetLockClanJoins,
        description: "Lock or unlock all clan joins and join requests",
        optionValidator: zSetLockClanJoinsBody,
        isPrivateRoute: true,
        options: [
            {
                name: "locked",
                description: "If clan joining is locked",
                required: true,
                type: ApplicationCommandOptionType.Boolean,
            },
        ],
    }),
    [Command.BattlePassEnd]: createCommand({
        name: Command.BattlePassEnd,
        description: "Set the battle pass season end countdown",
        optionValidator: zSetBattlePassEndBody,
        isPrivateRoute: true,
        ownerOnly: true,
        options: [
            {
                name: "days",
                description: "Days from now until the season ends",
                required: true,
                type: ApplicationCommandOptionType.Integer,
            },
        ],
    }),
    [Command.SetClientTheme]: createCommand({
        name: Command.SetClientTheme,
        description: "Sets the client theme in the API",
        optionValidator: zSetClientThemeBody,
        isPrivateRoute: true,
        options: [
            {
                name: "theme",
                description: "The client theme",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
        ],
    }),
    [Command.FuturedYoutubers]: createCommand({
        name: Command.FuturedYoutubers,
        description: "List featured YouTubers",
        optionValidator: zListFeaturedYoutubersBody,
        isPrivateRoute: true,
        ownerOnly: true,
        options: [],
    }),
    [Command.RemoveFuturedYoutubers]: createCommand({
        name: Command.RemoveFuturedYoutubers,
        description: "Remove a featured YouTuber by name",
        optionValidator: zRemoveFeaturedYoutuberBody,
        isPrivateRoute: true,
        ownerOnly: true,
        options: [
            {
                name: "name",
                description: "Featured YouTuber name to remove",
                required: true,
                type: ApplicationCommandOptionType.String,
            },
        ],
    }),
    [Command.SendFeaturedBundles]: createCommand({
        name: Command.SendFeaturedBundles,
        description: "Send the current featured bundles to the shop webhook",
        optionValidator: zSendFeaturedBundlesBody,
        isPrivateRoute: true,
        ownerOnly: true,
        options: [],
    }),
    [Command.ResetFeaturedBundlesTimer]: createCommand({
        name: Command.ResetFeaturedBundlesTimer,
        description: "Restart the featured bundle countdown from now",
        optionValidator: zResetFeaturedBundlesTimerBody,
        isPrivateRoute: true,
        ownerOnly: true,
        options: [],
    }),
} as unknown as Record<
    Exclude<
        Command,
        | "clan"
        | "search_player"
        | "search_ip"
        | "coinflip"
        | "coinflip_history"
        | "blackjack"
        | "balance"
        | "gp_leaderboard"
        | "rank_leadrboard"
        | "list_game_modes"
        | "mmr"
        | "mmr_history"
        | "ranked"
        | "ranked_leaderboard"
        | "ranked_session"
    >,
    ReturnType<typeof createCommand>
>;

export type CommandHandlers = {
    [key in Command]: (interaction: ChatInputCommandInteraction) => Promise<void>;
};

export const commandHandlers: CommandHandlers = (
    Object.keys(commands) as Array<keyof typeof commands>
).reduce(
    (obj, key) => {
        obj[key] = (interaction) =>
            genericExecute(
                key,
                interaction,
                commands[key].optionValidator,
                commands[key].isPrivateRoute,
                commands[key].ownerOnly,
                commands[key].ownerOrAdmin,
            );
        return obj;
    },
    {
        // add non generic commands here
        [Command.Clan]: handleClan,
        [Command.Mmr]: mmrHandler.execute,
        [Command.MmrHistory]: mmrHistoryHandler.execute,
        [Command.Ranked]: rankedHandler.execute,
        [Command.RankedLeaderboard]: rankedLeaderboardHandler.execute,
        [Command.RankedSession]: rankedSessionHandler.execute,
        [Command.SearchPlayer]: searchPlayersHandler.execute,
        [Command.SearchIp]: searchIpHandler.execute,
        [Command.CoinFlip]: coinFlipHandler.execute,
        [Command.CoinFlipHistory]: coinFlipHistoryHandler.execute,
        [Command.Blackjack]: blackjackHandler.execute,
        [Command.Balance]: balanceHandler.execute,
        [Command.GpLeaderboard]: gpLeaderboardHandler.execute,
        [Command.TopRankPlayers]: topRankPlayersHandler.execute,
        [Command.ListGameModes]: listGameModesHandler.execute,
    } as CommandHandlers,
);

export const commandsToRegister: (
    | SlashCommandOptionsOnlyBuilder
    | SlashCommandSubcommandsOnlyBuilder
)[] = [
    clanCommand,
    ...Object.values(commands).map(createSlashCommand),
    // add non generic commands here
    mmrHandler.command,
    mmrHistoryHandler.command,
    rankedHandler.command,
    rankedLeaderboardHandler.command,
    rankedSessionHandler.command,
    searchPlayersHandler.command,
    searchIpHandler.command,
    coinFlipHandler.command,
    coinFlipHistoryHandler.command,
    blackjackHandler.command,
    balanceHandler.command,
    gpLeaderboardHandler.command,
    topRankPlayersHandler.command,
    listGameModesHandler.command,
];
