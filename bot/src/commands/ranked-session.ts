import { createHash } from "node:crypto";
import {
    type ChatInputCommandInteraction,
    EmbedBuilder,
    escapeMarkdown,
    MessageFlags,
    SlashCommandBuilder,
    type SlashCommandSubcommandBuilder,
} from "discord.js";
import type { z } from "zod";
import type { sessionRequest } from "../../../server/src/api/competitive/sessions";
import { Command, hasBotPermission, honoClient } from "../utils";
import { sendNoPermissionMessage } from "./helpers";
import { readWhrResponse } from "./whr-api";

type SessionRequest = z.infer<typeof sessionRequest>;
type Summary = { id: string; name: string; size: number; version: number };
type SessionDetail = {
    session: Summary & { closed_at: string | null };
    players: { slug: string; offline: boolean; banned: boolean; played: number }[];
    round: { id: string; slugs: string[][]; team_totals: number[] } | null;
};
const safe = (value: string, max = 70) => escapeMarkdown(value.slice(0, max));
const noMentions = { parse: [] };
const color = 0x33a4dc;
const sessionId = (cmd: SlashCommandSubcommandBuilder) =>
    cmd.addStringOption((opt) =>
        opt
            .setName("session")
            .setDescription("Full session ID from list or create")
            .setRequired(true)
            .setMinLength(36)
            .setMaxLength(36),
    );
const player = (cmd: SlashCommandSubcommandBuilder) =>
    cmd.addStringOption((opt) =>
        opt
            .setName("player")
            .setDescription("Exact game account slug")
            .setRequired(true)
            .setMaxLength(100),
    );
const page = (cmd: SlashCommandSubcommandBuilder) =>
    cmd.addIntegerOption((opt) =>
        opt
            .setName("page")
            .setDescription("Page number")
            .setMinValue(1)
            .setMaxValue(1000),
    );
const slugs = (value: string) => value.split(",").map((s) => s.trim());
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function requestId(interactionId: string) {
    // Deterministic UUID so duplicate Discord deliveries cannot create two sessions.
    const h = createHash("sha256")
        .update(`ranked-session:${interactionId}`)
        .digest("hex");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function load(executorId: string, id?: string) {
    return readWhrResponse<SessionDetail | Summary[]>(
        await honoClient.competitive.sessions.$post(
            { json: { executorId, sessionId: id } },
            { init: { signal: AbortSignal.timeout(15000) } },
        ),
    );
}
async function save(json: SessionRequest) {
    return readWhrResponse<SessionDetail>(
        await honoClient.competitive.session.$post(
            { json },
            { init: { signal: AbortSignal.timeout(15000) } },
        ),
    );
}

function sessionEmbed(detail: SessionDetail, pageNumber = 1) {
    const { session: room, players, round } = detail;
    const pages = Math.max(1, Math.ceil(players.length / 15));
    const p = Math.min(pageNumber, pages);
    const summary = new EmbedBuilder()
        .setTitle(safe(room.name, 80))
        .setColor(color)
        .setDescription(
            `**${room.size}v${room.size} · ${room.closed_at ? "Closed" : round ? "Round in progress" : "Waiting for next round"}**\nSession ID: \`${room.id}\`\n${players.length} participants · Version ${room.version}`,
        );
    if (round) {
        for (let i = 0; i < round.slugs.length; i++) {
            summary.addFields({
                name: `Team ${i + 1}`,
                value:
                    round.slugs[i].map((slug) => safe(slug, 70)).join("\n") +
                    `\nAverage MMR: ${Math.round(round.team_totals[i] / round.slugs[i].length)}`,
                inline: true,
            });
        }
        summary.addFields({
            name: "Round ID for website submission",
            value: `\`${round.id}\`\nSubmit the actual result on the staff website after the match.`,
        });
    }
    const entries = players
        .slice((p - 1) * 15, p * 15)
        .map(
            (entry) =>
                `${safe(entry.slug, 45)} · ${entry.banned ? "Unavailable" : entry.offline ? "Disconnected" : "Ready"} · ${entry.played} played`,
        );
    // Split across fields at a conservative size to stay within Discord's per-field limit.
    for (let i = 0; i < entries.length; i += 5)
        summary.addFields({
            name: i === 0 ? `Roster (${p}/${pages})` : "Roster continued",
            value: entries.slice(i, i + 5).join("\n"),
        });
    if (!entries.length)
        summary.addFields({ name: "Roster", value: "No participants yet." });
    return summary;
}

export const rankedSessionHandler = {
    command: new SlashCommandBuilder()
        .setName(Command.RankedSession)
        .setDescription("Organize and balance official Ranked sessions (staff)")
        .addSubcommand((cmd) =>
            cmd
                .setName("create")
                .setDescription("Create a new Ranked session")
                .addStringOption((opt) =>
                    opt
                        .setName("name")
                        .setDescription("Session name")
                        .setRequired(true)
                        .setMaxLength(80),
                )
                .addIntegerOption((opt) =>
                    opt
                        .setName("size")
                        .setDescription("Players per team")
                        .setRequired(true)
                        .setMinValue(1)
                        .setMaxValue(4),
                ),
        )
        .addSubcommand((cmd) =>
            page(cmd.setName("list").setDescription("List open Ranked sessions")),
        )
        .addSubcommand((cmd) =>
            page(sessionId(cmd.setName("view").setDescription("View roster and round"))),
        )
        .addSubcommand((cmd) =>
            sessionId(
                cmd.setName("add").setDescription("Add participants"),
            ).addStringOption((opt) =>
                opt
                    .setName("players")
                    .setDescription("Exact game slugs separated by commas")
                    .setRequired(true)
                    .setMaxLength(1000),
            ),
        )
        .addSubcommand((cmd) =>
            player(
                sessionId(
                    cmd
                        .setName("remove")
                        .setDescription("Remove a participant between rounds"),
                ),
            ),
        )
        .addSubcommand((cmd) =>
            player(
                sessionId(
                    cmd
                        .setName("disconnect")
                        .setDescription("Mark a participant disconnected"),
                ),
            ),
        )
        .addSubcommand((cmd) =>
            player(
                sessionId(
                    cmd
                        .setName("reconnect")
                        .setDescription("Mark a participant reconnected"),
                ),
            ),
        )
        .addSubcommand((cmd) =>
            player(
                sessionId(
                    cmd
                        .setName("substitute")
                        .setDescription("Replace a participant between rounds"),
                ),
            ).addStringOption((opt) =>
                opt
                    .setName("replacement")
                    .setDescription("Exact game slug of substitute")
                    .setMaxLength(100)
                    .setRequired(true),
            ),
        )
        .addSubcommand((cmd) =>
            sessionId(
                cmd
                    .setName("start")
                    .setDescription("Generate balanced teams and lock the round"),
            ).addStringOption((opt) =>
                opt
                    .setName("players")
                    .setDescription(
                        "Optional full roster of comma-separated slugs; otherwise rotate automatically",
                    )
                    .setMaxLength(850),
            ),
        )
        .addSubcommand((cmd) =>
            sessionId(
                cmd
                    .setName("cancel")
                    .setDescription("Cancel a round without rating changes"),
            ).addStringOption((opt) =>
                opt
                    .setName("reason")
                    .setDescription("Reason for cancellation")
                    .setRequired(true)
                    .setMinLength(3)
                    .setMaxLength(300),
            ),
        )
        .addSubcommand((cmd) =>
            sessionId(
                cmd
                    .setName("close")
                    .setDescription("Close a session with no active round"),
            ),
        ),
    async execute(interaction: ChatInputCommandInteraction) {
        if (!hasBotPermission(interaction)) {
            await sendNoPermissionMessage(interaction);
            return;
        }
        // Staff-only preparation/results overview. The generated lineup is public
        // so participants can see it; all other management replies are private.
        const action = interaction.options.getSubcommand();
        await interaction.deferReply(
            action === "start" ? {} : { flags: MessageFlags.Ephemeral },
        );
        const options = interaction.options;
        const executorId = interaction.user.id;
        const base = { executorId, requestId: requestId(interaction.id) };
        try {
            if (action === "list") {
                const data = await load(executorId);
                if (!Array.isArray(data)) throw new Error("Could not load sessions.");
                const pages = Math.max(1, Math.ceil(data.length / 10));
                const p = Math.min(options.getInteger("page") ?? 1, pages);
                const description =
                    data
                        .slice((p - 1) * 10, p * 10)
                        .map(
                            (s) =>
                                `**${safe(s.name, 80)}** · ${s.size}v${s.size}\n\`${s.id}\``,
                        )
                        .join("\n") || "No open sessions.";
                await interaction.editReply({
                    embeds: [
                        new EmbedBuilder()
                            .setTitle("Ranked Sessions")
                            .setColor(color)
                            .setDescription(description)
                            .setFooter({ text: `Page ${p}/${pages}` }),
                    ],
                    allowedMentions: noMentions,
                });
                return;
            }
            let detail: SessionDetail;
            if (action === "create") {
                detail = await save({
                    ...base,
                    action,
                    name: options.getString("name", true),
                    size: options.getInteger("size", true),
                });
            } else {
                const id = options.getString("session", true);
                if (!uuid.test(id))
                    throw new Error("Paste a full session ID from /ranked_session list.");
                const current = await load(executorId, id);
                if (Array.isArray(current))
                    throw new Error("Could not load the session.");
                if (action === "view") {
                    await interaction.editReply({
                        embeds: [sessionEmbed(current, options.getInteger("page") ?? 1)],
                        allowedMentions: noMentions,
                    });
                    return;
                }
                const change = {
                    ...base,
                    sessionId: id,
                    version: current.session.version,
                };
                let input: SessionRequest;
                switch (action) {
                    case "add":
                        input = {
                            ...change,
                            action: "join",
                            players: slugs(options.getString("players", true)),
                        };
                        break;
                    case "remove":
                        input = {
                            ...change,
                            action: "leave",
                            player: options.getString("player", true),
                        };
                        break;
                    case "disconnect":
                    case "reconnect":
                        input = {
                            ...change,
                            action,
                            player: options.getString("player", true),
                        };
                        break;
                    case "substitute":
                        input = {
                            ...change,
                            action,
                            player: options.getString("player", true),
                            replacement: options.getString("replacement", true),
                        };
                        break;
                    case "start": {
                        const requested = options.getString("players");
                        input = {
                            ...change,
                            action,
                            players: requested === null ? undefined : slugs(requested),
                        };
                        break;
                    }
                    case "cancel":
                        input = {
                            ...change,
                            action,
                            reason: options.getString("reason", true),
                        };
                        break;
                    case "close":
                        input = { ...change, action };
                        break;
                    default:
                        throw new Error("Unknown session action.");
                }
                detail = await save(input);
            }
            // For a public lineup, omit the waiting roster and include only the
            // actual teams, round ID and session details.
            const shown =
                action === "start"
                    ? {
                          ...detail,
                          players: detail.players.filter((p) =>
                              detail.round?.slugs.flat().includes(p.slug),
                          ),
                      }
                    : detail;
            await interaction.editReply({
                embeds: [sessionEmbed(shown)],
                allowedMentions: noMentions,
            });
        } catch (error) {
            await interaction.editReply({
                content:
                    error instanceof Error
                        ? error.message.slice(0, 1000)
                        : "Session request failed. Refresh before trying again.",
                allowedMentions: noMentions,
            });
        }
    },
};
