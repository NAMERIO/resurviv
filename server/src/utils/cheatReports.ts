import { z } from "zod";
import { Config } from "../config";
import { defaultLogger } from "./logger";

export const zCheatReport = z.object({
    context: z.object({
        gameId: z.string().max(100).optional(),
        region: z.string().max(40).optional(),
        playerName: z.string().max(64).optional(),
        teamMode: z.number().int().optional(),
        matchStart: z.number().optional(),
        matchSeconds: z.number().optional(),
    }),
    detections: z
        .array(
            z.object({
                check: z.string().max(40),
                detail: z.string().max(600),
                strong: z.boolean(),
                code: z.string().max(25000).optional(),
            }),
        )
        .min(1)
        .max(25),
    screenshot: z
        .string()
        .max(600000)
        .regex(/^data:image\/(png|jpeg);base64,/)
        .optional(),
});

export type CheatReport = z.infer<typeof zCheatReport>;

const DEDUPE_MS = 30 * 60 * 1000;
const recentReports = new Map<string, number>();

function regionName(id: string | undefined) {
    if (!id) return "Unknown";
    const l10n = Config.regions[id]?.l10n;
    const words = l10n?.startsWith("index-") ? l10n.slice(6).split("-") : [];
    const name = words.map((w) => w[0]?.toUpperCase() + w.slice(1)).join(" ");
    return name ? `${clean(name, 40)} (${clean(id, 20)})` : clean(id, 40);
}

const teamModeNames: Record<number, string> = { 1: "Solo", 2: "Duo", 4: "Squad" };

const CHEAT_FEATURES: [string, RegExp][] = [
    [
        "Aimbot (the game aims for them)",
        /aim ?bot|aim ?assist|aim ?lock|auto ?aim|silent ?aim/i,
    ],
    ["Auto-fire / triggerbot (shoots for them)", /trigger ?bot|auto ?fire/i],
    ["ESP (sees players through walls)", /\besp\b|tracers?\b|wall ?hack/i],
    ["X-ray (sees through roofs, trees and smoke)", /x-?ray|see ?underground/i],
    ["No recoil / no spread", /no ?recoil|no ?spread/i],
    ["Zoom hack", /zoom ?hack/i],
    ["Speed hack", /speed ?hack/i],
    ["Auto loot", /auto ?loot/i],
    ["Auto reload / fast weapon swap", /auto ?reload|quick ?switch/i],
];

const SOCKET_EVIDENCE =
    "A script took over the game's connection to the server (aimbots do this to aim and shoot for them)";

type Detection = CheatReport["detections"][number];

// Checks that mean the game's own code was changed. The others also fire on ads,
// browser extensions and text on the page, so they can't cause a report.
const CODE_CHECKS = new Set(["hooked_function", "hooked_socket", "xray", "tamper"]);

function clean(text: string, limit: number) {
    const safe = text.replaceAll("@", "(at)").replaceAll("`", "'");
    return safe.length > limit ? `${safe.slice(0, limit - 1)}…` : safe;
}

function scriptNameOf(d: Detection) {
    return /Tampermonkey script "([^"]+)"/.exec(d.detail)?.[1];
}

function evidenceFor(d: Detection) {
    switch (d.check) {
        case "cheat_menu":
            return "A cheat menu was loaded on their screen";
        case "overlay_canvas":
            return "Something was drawing on top of the game (usually ESP boxes and lines)";
        case "xray":
            return "Roofs, trees or smoke were see-through on their screen";
        case "hooked_socket":
            return SOCKET_EVIDENCE;
        case "hooked_function":
            if (/WebSocket/.test(d.detail)) return SOCKET_EVIDENCE;
            if (/Canvas|WebGL|getContext|requestAnimationFrame/.test(d.detail))
                return "A script with cheat words in it hooked into how the game draws the screen";
            if (/Math|performance|Date/.test(d.detail))
                return "A script with cheat words in it changed the game's math or timing";
            return "A script changed parts of the game's code";
        case "userscript_stack": {
            const name = scriptNameOf(d);
            return name
                ? `A Tampermonkey script is running: "${clean(name, 80)}"`
                : "A browser extension was running code inside the game";
        }
        case "injected_script":
            return "An outside script was added to the game page";
        case "cheat_globals":
            return "Cheat settings were found in their browser";
        case "tamper":
            return "They tried to switch off the anti-cheat";
        default:
            return clean(d.detail, 200);
    }
}

function cheatFeatures(detections: Detection[]) {
    const text = detections.map((d) => `${d.detail}\n${d.code ?? ""}`).join("\n");
    const names = CHEAT_FEATURES.map(([name]) => name);
    const found = new Set(
        CHEAT_FEATURES.filter(([, re]) => re.test(text)).map(([name]) => name),
    );
    const [aimbot, , esp, xray] = names;
    for (const d of detections) {
        if (d.check === "hooked_socket") found.add(aimbot);
        if (d.check === "hooked_function" && /WebSocket/.test(d.detail))
            found.add(aimbot);
        if (d.check === "overlay_canvas") found.add(esp);
        if (d.check === "xray") found.add(xray);
    }
    return names.filter((name) => found.has(name));
}

function confidenceOf(evidence: string[], features: string[], detections: Detection[]) {
    const sure =
        detections.some((d) => d.check === "cheat_menu" || d.check === "xray") ||
        (features.length > 0 && evidence.length >= 2) ||
        evidence.length >= 3;
    if (sure) return { label: "🔴 High — almost certainly cheating", color: 0xd3132f };
    if (features.length > 0 || evidence.length >= 2) {
        return {
            label: "🟠 Medium — probably cheating, check the replay",
            color: 0xf59e0b,
        };
    }
    return { label: "🟡 Low — suspicious, don't ban on this alone", color: 0xfacc15 };
}

export async function postCheatReport(
    report: CheatReport,
    reporter: { encodedIp: string; userId?: string; username?: string; slug?: string },
) {
    const webhook = Config.webhooks?.cheatReports;
    if (!webhook) return;

    const strong = report.detections.filter((d) => d.strong && CODE_CHECKS.has(d.check));
    if (!strong.length) return;

    const now = Date.now();
    for (const [key, time] of recentReports) {
        if (now - time > DEDUPE_MS) recentReports.delete(key);
    }
    const dedupeKey = `${reporter.encodedIp}|${report.context.gameId ?? ""}|${report.context.matchStart ?? ""}|${strong
        .map((d) => `${d.check}:${d.detail}`)
        .sort()
        .join(",")}`;
    if (recentReports.has(dedupeKey)) return;
    recentReports.set(dedupeKey, now);

    const { context } = report;
    const features = cheatFeatures(strong);
    const evidence = [...new Set(strong.map(evidenceFor))];
    const confidence = confidenceOf(evidence, features, strong);

    const description = [
        "**Cheats detected**",
        features.length
            ? features.map((f) => `❌ ${f}`).join("\n")
            : "A cheat is running, but we couldn't tell which features it has",
        "",
        "**Why we think so**",
        evidence.map((e) => `• ${e}`).join("\n"),
        "",
        `**How sure:** ${confidence.label}`,
    ].join("\n");

    const playerName = context.playerName
        ? clean(context.playerName, 64)
        : "(reported from the menu, no in-game name yet)";

    const account = reporter.userId
        ? `${clean(reporter.username || "(no username)", 64)} (${clean(reporter.slug ?? "", 64)})`
        : "Guest (not logged in)";

    const mode = context.teamMode
        ? (teamModeNames[context.teamMode] ?? `mode ${context.teamMode}`)
        : "?";
    const matchTime =
        context.matchSeconds !== undefined
            ? `${Math.floor(context.matchSeconds / 60)}m ${context.matchSeconds % 60}s into the match`
            : "on the menu, not in a match yet";

    const fields = [
        {
            name: "Player",
            value: playerName,
            inline: true,
        },
        { name: "Account", value: account, inline: true },
        { name: "IP (encoded)", value: `\`${reporter.encodedIp}\``, inline: true },
        { name: "Region", value: regionName(context.region), inline: true },
        { name: "When", value: `${mode} • ${matchTime}`, inline: true },
    ];

    const formData = new FormData();

    let imageName: string | undefined;
    const image = /^data:image\/(png|jpeg);base64,(.*)$/s.exec(report.screenshot ?? "");
    if (image) {
        const bytes = Buffer.from(image[2], "base64");
        const isPng = bytes
            .subarray(0, 8)
            .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
        const isJpeg = bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
        if ((image[1] === "png" && isPng) || (image[1] === "jpeg" && isJpeg)) {
            imageName = image[1] === "png" ? "screenshot.png" : "screenshot.jpg";
            formData.append(
                "files[0]",
                new Blob([new Uint8Array(bytes)], { type: `image/${image[1]}` }),
                imageName,
            );
        }
    }

    formData.append(
        "payload_json",
        JSON.stringify({
            username: "Resurviv Anti-Cheat",
            allowed_mentions: { parse: [] },
            embeds: [
                {
                    title: `🚨 Possible cheater: ${playerName}`,
                    description: clean(description, 4000),
                    color: confidence.color,
                    fields,
                    image: imageName ? { url: `attachment://${imageName}` } : undefined,
                    footer: imageName
                        ? { text: "Screenshot = their screen when the report was sent" }
                        : undefined,
                    timestamp: new Date().toISOString(),
                },
            ],
        }),
    );

    try {
        const res = await fetch(webhook, { method: "POST", body: formData });
        if (!res.ok) {
            defaultLogger.warn(`Cheat report webhook returned HTTP ${res.status}`);
        }
    } catch (err) {
        defaultLogger.error("Failed to post cheat report:", err);
    }
}
