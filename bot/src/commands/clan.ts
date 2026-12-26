import {
    type ChatInputCommandInteraction,
    MessageFlags,
    SlashCommandBuilder,
} from "discord.js";
import { hasBotPermission, honoClient } from "../utils";

export const clanCommand = new SlashCommandBuilder()
    .setName("clan")
    .setDescription("Manage competitive clans and season credits")
    .addSubcommandGroup((g) =>
        g
            .setName("competitive")
            .setDescription("Manage the current season")
            .addSubcommand((c) =>
                c
                    .setName("enable")
                    .setDescription(
                        "Enable competitive standings and set the season dates",
                    )
                    .addStringOption((o) =>
                        o
                            .setName("start")
                            .setDescription("Season start ISO timestamp with timezone")
                            .setRequired(true),
                    )
                    .addStringOption((o) =>
                        o
                            .setName("playoffs")
                            .setDescription("Playoffs ISO timestamp with timezone")
                            .setRequired(true),
                    ),
            )
            .addSubcommand((c) =>
                c.setName("disable").setDescription("Hide the competitive leaderboard"),
            )
            .addSubcommand((c) => c.setName("open").setDescription("Open registration"))
            .addSubcommand((c) => c.setName("close").setDescription("Close registration"))
            .addSubcommand((c) =>
                c
                    .setName("register")
                    .setDescription("Confirm five willing members and register a clan")
                    .addStringOption((o) =>
                        o.setName("clan").setDescription("Clan slug").setRequired(true),
                    )
                    .addUserOption((o) =>
                        o
                            .setName("representative")
                            .setDescription("Discord representative")
                            .setRequired(true),
                    ),
            )
            .addSubcommand((c) =>
                c
                    .setName("unregister")
                    .setDescription("Remove a clan before roster lock")
                    .addStringOption((o) =>
                        o.setName("clan").setDescription("Clan slug").setRequired(true),
                    ),
            ),
    )
    .addSubcommand((c) =>
        c
            .setName("weekly")
            .setDescription("Review mandatory war participation this UTC week"),
    )
    .addSubcommand((c) =>
        c
            .setName("schedule")
            .setDescription("Schedule an official war")
            .addStringOption((o) =>
                o.setName("clan").setDescription("Home slug").setRequired(true),
            )
            .addStringOption((o) =>
                o.setName("opponent").setDescription("Away slug").setRequired(true),
            )
            .addStringOption((o) =>
                o
                    .setName("start")
                    .setDescription("ISO timestamp with timezone")
                    .setRequired(true),
            ),
    )
    .addSubcommand((c) =>
        c
            .setName("result")
            .setDescription("Record fixture result or no-show")
            .addStringOption((o) =>
                o.setName("reference").setDescription("Fixture number").setRequired(true),
            )
            .addStringOption((o) =>
                o
                    .setName("outcome")
                    .setDescription("Winner or absence")
                    .setRequired(true)
                    .addChoices(
                        ...["home", "away", "draw", "home_absent", "away_absent"].map(
                            (value) => ({ name: value, value }),
                        ),
                    ),
            ),
    )
    .addSubcommand((c) =>
        c
            .setName("audit")
            .setDescription("Review recent clan credits")
            .addStringOption((o) =>
                o.setName("clan").setDescription("Clan slug").setRequired(true),
            ),
    )
    .addSubcommand((c) =>
        c
            .setName("reverse")
            .setDescription("Reverse one illegitimate public match credit")
            .addStringOption((o) =>
                o
                    .setName("reference")
                    .setDescription("Credit ID from audit")
                    .setRequired(true),
            )
            .addStringOption((o) =>
                o
                    .setName("reason")
                    .setDescription("Audit reason")
                    .setRequired(true)
                    .setMaxLength(160),
            ),
    );
export async function handleClan(i: ChatInputCommandInteraction) {
    if (!hasBotPermission(i)) return;
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const opt = (k: string) => i.options.getString(k) ?? undefined;
    const res = await honoClient.clan_staff.$post({
        json: {
            actor: i.user.id,
            interaction: i.id,
            action: i.options.getSubcommand() as
                | "register"
                | "unregister"
                | "open"
                | "close"
                | "enable"
                | "disable"
                | "schedule"
                | "result"
                | "weekly"
                | "audit"
                | "reverse",
            representative: i.options.getUser("representative")?.id,
            clan: opt("clan"),
            opponent: opt("opponent"),
            start: opt("start"),
            playoffs: opt("playoffs"),
            reference: opt("reference"),
            reason: opt("reason"),
            outcome: opt("outcome") as
                | "home"
                | "away"
                | "draw"
                | "home_absent"
                | "away_absent"
                | undefined,
        },
    });
    const body = await res.json();
    await i.editReply({
        content:
            "message" in body
                ? String(body.message).slice(0, 1900)
                : "Check the clan command arguments.",
        allowedMentions: { parse: [] },
    });
}
