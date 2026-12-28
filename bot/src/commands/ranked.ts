import {
    type ChatInputCommandInteraction,
    EmbedBuilder,
    escapeMarkdown,
    MessageFlags,
    SlashCommandBuilder,
} from "discord.js";
import {
    type CompetitiveBoard,
    officialMatchLabel,
    WHR_SETTINGS,
} from "../../../shared/types/competitive";
import type {
    DiscordRankedPlayer,
    DiscordRatingChange,
} from "../../../shared/types/rankedDiscord";
import { API_URL } from "../config";
import { Command, honoClient } from "../utils";
import { readWhrResponse } from "./whr-api";

const color = 0x33a4dc;
const number = (value: number) => Math.round(value).toLocaleString("en-US");
const time = (value: string, style: "D" | "R" = "D") =>
    `<t:${Math.floor(Date.parse(value) / 1000)}:${style}>`;
const safeName = (name: string, max = 70) => escapeMarkdown(name.slice(0, max));
const noMentions = { parse: [] };
type Visible = Extract<DiscordRankedPlayer, { hidden: false }>;

function statusText(player: Visible) {
    const { status } = player;
    if (status.ranked) return "Ranked";
    if (!status.qualified) return "Unranked · Placements";
    if (status.inactive) return "Unranked · Inactive";
    return "Unranked";
}

function statusLines(player: Visible) {
    const { status } = player;
    const lines = [
        `**Status:** ${statusText(player)}`,
        `**Placements:** ${status.placements}/${WHR_SETTINGS.placementGames}`,
        `**Ranked matches this season:** ${status.games}`,
        `**Last Ranked match:** ${status.lastRankedAt ? time(status.lastRankedAt) : "None"}`,
    ];
    if (!status.qualified)
        lines.push(
            `Complete ${WHR_SETTINGS.placementGames - status.placements} more Ranked match(es) to qualify.`,
        );
    else if (status.inactive)
        lines.push("Complete one official Ranked match to return to the leaderboard.");
    else if (status.lastRankedAt) {
        const expiry = new Date(
            Date.parse(status.lastRankedAt) + 14 * 86400000,
        ).toISOString();
        lines.push(`**Activity expires:** ${time(expiry, "R")}`);
    }
    return lines;
}

function historyLine(change: DiscordRatingChange) {
    const delta = Math.round(change.after) - Math.round(change.before);
    const kind =
        change.kind && change.kind !== "legacy"
            ? officialMatchLabel(change.kind)
            : "Historical match";
    const reason =
        change.action === "import"
            ? "Historical import"
            : change.action === "void"
              ? "Voided result"
              : change.action === "correct"
                ? "Corrected result"
                : kind;
    const adjustment = change.action !== "import" && !change.direct ? " · Indirect" : "";
    return `${change.playedOn ?? time(change.occurredAt)} · ${reason}${adjustment} · **${delta >= 0 ? "+" : ""}${number(delta)}** (${number(change.before)} → ${number(change.after)})`;
}

async function self(
    interaction: ChatInputCommandInteraction,
    view: "mmr" | "status" | "history",
) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
        const before =
            view === "history"
                ? (interaction.options.getString("before") ?? undefined)
                : undefined;
        if (before && !/^\d{1,18}$/.test(before)) {
            await interaction.editReply({
                content: "Use the history cursor shown on the previous page.",
            });
            return;
        }
        const player = await readWhrResponse<DiscordRankedPlayer>(
            await honoClient.competitive["discord-player"].$post(
                {
                    json: {
                        discordId: interaction.user.id,
                        view: view === "history" ? "history" : "status",
                        before,
                    },
                },
                { init: { signal: AbortSignal.timeout(15000) } },
            ),
        );
        if (!player.ok) {
            await interaction.editReply({
                content: player.message,
                allowedMentions: noMentions,
            });
            return;
        }
        const title =
            view === "history"
                ? "MMR History"
                : view === "mmr"
                  ? "Your MMR"
                  : "Ranked Status";
        const embed = new EmbedBuilder()
            .setTitle(title)
            .setColor(color)
            .setAuthor({ name: player.username.slice(0, 100) })
            .setFooter({ text: player.seasonName.slice(0, 100) });
        if (player.hidden) {
            embed.setDescription(
                "Ranked is currently closed. You are unranked. Permanent MMR continues updating in the background and is hidden during Clan Seasons.",
            );
        } else if (view === "history") {
            embed.setDescription(
                [
                    `**Current MMR: ${number(player.rating)}**`,
                    ...player.changes.map(historyLine),
                    ...(player.changes.length === 0
                        ? ["No rating changes on this page."]
                        : []),
                    ...(player.nextBefore
                        ? [
                              `For older changes, use \`/mmr_history before:${player.nextBefore}\`.`,
                          ]
                        : []),
                ].join("\n"),
            );
        } else {
            const lines = statusLines(player);
            if (view === "mmr")
                lines.unshift(
                    `**Permanent MMR: ${number(player.rating)}**`,
                    `**Lifetime rated matches:** ${player.lifetimeGames}`,
                );
            embed.setDescription(lines.join("\n"));
        }
        await interaction.editReply({ embeds: [embed], allowedMentions: noMentions });
    } catch (error) {
        await interaction.editReply({
            content:
                error instanceof Error
                    ? error.message.slice(0, 1000)
                    : "Could not load Ranked information.",
            allowedMentions: noMentions,
        });
    }
}
export const mmrHandler = {
    command: new SlashCommandBuilder()
        .setName(Command.Mmr)
        .setDescription("View your permanent MMR privately"),
    execute: (interaction: ChatInputCommandInteraction) => self(interaction, "mmr"),
};
export const mmrHistoryHandler = {
    command: new SlashCommandBuilder()
        .setName(Command.MmrHistory)
        .setDescription("View your private MMR gain and loss history")
        .addStringOption((opt) =>
            opt
                .setName("before")
                .setDescription("History cursor for older entries")
                .setMaxLength(18),
        ),
    execute: (interaction: ChatInputCommandInteraction) => self(interaction, "history"),
};
export const rankedHandler = {
    command: new SlashCommandBuilder()
        .setName(Command.Ranked)
        .setDescription("Check your Ranked qualification and activity"),
    execute: (interaction: ChatInputCommandInteraction) => self(interaction, "status"),
};
export const rankedLeaderboardHandler = {
    command: new SlashCommandBuilder()
        .setName(Command.RankedLeaderboard)
        .setDescription("View the top 15 active Ranked players"),
    async execute(interaction: ChatInputCommandInteraction) {
        await interaction.deferReply();
        try {
            const url = new URL(API_URL);
            url.pathname = "/api/competitive";
            url.search = "";
            const board = await readWhrResponse<CompetitiveBoard>(
                await fetch(url, { signal: AbortSignal.timeout(15000) }),
            );
            const embed = new EmbedBuilder()
                .setTitle("Ranked Leaderboard")
                .setColor(color)
                .setFooter({ text: board.season.name.slice(0, 100) });
            if (board.season.mode !== "ranked" || board.season.endedAt) {
                embed.setDescription(
                    "Ranked is currently closed. Current ratings are hidden.",
                );
            } else {
                const lines = board.players
                    .filter((p) => p.rank !== null)
                    .sort((a, b) => a.rank! - b.rank!)
                    .slice(0, 15)
                    .map(
                        (p) =>
                            `**#${p.rank}** ${safeName(p.slug)} — **${number(p.rating)} MMR** · ${p.games} matches`,
                    );
                embed.setDescription(
                    lines.join("\n") ||
                        `No ranked players yet. Complete ${board.placementGames} official Ranked matches to qualify.`,
                );
            }
            await interaction.editReply({ embeds: [embed], allowedMentions: noMentions });
        } catch (error) {
            await interaction.editReply({
                content:
                    error instanceof Error
                        ? error.message.slice(0, 1000)
                        : "Could not load the leaderboard.",
                allowedMentions: noMentions,
            });
        }
    },
};
