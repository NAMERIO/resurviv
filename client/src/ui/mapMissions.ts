import { OutfitDefs } from "../../../shared/defs/gameObjects/outfitDefs";
import { CurrentPassType, PassDefs } from "../../../shared/defs/gameObjects/passDefs";
import { QuestDefs } from "../../../shared/defs/gameObjects/questDefs";
import type { Account } from "../account";
import type { Game } from "../game";
import type { Localization } from "./localization";

/** Dispatched on window when the server sends new in-match quest progress. */
export const MAP_QUESTS_EVENT = "map-quest-progress";

type OwnedItem = {
    type: string;
    progressiveKills?: number;
    progressiveActive?: boolean;
};

type Goal = {
    name: string;
    reward: string;
    current: number;
    target: number;
    seconds?: boolean;
};

function outfitGoals(items: readonly OwnedItem[], matchKills: number) {
    const goals: Goal[] = [];
    const pass = PassDefs[CurrentPassType];
    if (!pass) return goals;
    const owned = new Map(items.map((item) => [item.type, item] as const));
    for (const reward of [...pass.items, ...(pass.premiumItems ?? [])]) {
        if (!("item" in reward)) continue;
        const base = reward.item;
        const item = owned.get(base);
        const def = OutfitDefs[base];
        const p = def?.progressive;
        if (
            !def ||
            !p ||
            p.stage !== 1 ||
            p.passType !== CurrentPassType ||
            p.baseOutfit !== base ||
            !item?.progressiveActive
        )
            continue;

        const current = (item.progressiveKills ?? 0) + matchKills;
        const next = Object.entries(OutfitDefs)
            .filter(([id, style]) => {
                const step = style.progressive;
                return (
                    step?.baseOutfit === base &&
                    step.passType === CurrentPassType &&
                    step.requiredKills > current &&
                    !owned.has(id)
                );
            })
            .sort(([, a], [, b]) => a.progressive!.stage - b.progressive!.stage)[0];
        const step = next?.[1].progressive;
        if (!step) continue;
        goals.push({
            name: def.name,
            reward: `Tier ${step.stage}`,
            current,
            target: step.requiredKills,
        });
    }
    return goals;
}

function readQuests(
    account: Account,
    localization: Localization,
    side: boolean,
    snapshot: Game["m_mapQuests"],
) {
    const goals: Goal[] = [];
    for (const quest of side ? account.sideQuests : account.quests) {
        const def = QuestDefs[quest.type];
        if (!def || quest.complete || quest.target <= 0) continue;
        // Snapshots replace previous match deltas. Account totals are saved separately.
        const entry = snapshot?.entries.find((e) => e.id === quest.type);
        const current = (entry?.reset ? 0 : quest.progress) + (entry?.delta ?? 0);
        if (current >= quest.target) continue;
        const name =
            "title" in quest
                ? quest.title
                : localization.translate(quest.type) || quest.type;
        const reward =
            "gpReward" in quest
                ? `${quest.gpReward.toLocaleString()} GP`
                : `${def.xp} XP`;
        goals.push({
            name,
            reward,
            current,
            target: quest.target,
            seconds: def.event === "survived",
        });
    }
    return goals;
}

function showTime(seconds: number) {
    return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function addGroup(panel: HTMLElement, title: string, kind: string, goals: Goal[]) {
    if (!goals.length) return;
    const group = document.createElement("section");
    group.className = kind;
    const header = document.createElement("header");
    header.textContent = title;
    group.append(header);
    for (const goal of goals) {
        const row = document.createElement("article");
        const label = document.createElement("span");
        label.textContent = goal.name;
        const reward = document.createElement("small");
        reward.textContent = goal.reward;
        const count = document.createElement("span");
        count.className = "map-count";
        count.textContent = goal.seconds
            ? `${showTime(goal.current)}/${showTime(goal.target)}`
            : `${Math.floor(goal.current)}/${goal.target}`;
        const track = document.createElement("div");
        track.className = "map-track";
        const fill = document.createElement("div");
        fill.style.width = `${(100 * goal.current) / goal.target}%`;
        track.append(fill);
        row.append(label, reward, track, count);
        if (kind === "map-style") {
            const more = document.createElement("div");
            more.className = "map-remaining";
            const left = goal.target - goal.current;
            more.textContent =
                left + (left === 1 ? " kill to next tier" : " kills to next tier");
            row.append(more);
        }
        group.append(row);
    }
    panel.append(group);
}

export function installMapMissions(
    account: Account,
    localization: Localization,
    getGame: () => Game | null,
) {
    const panel = document.getElementById("map-missions");
    positionSpectatorControls();
    const leaderboard = document.getElementById("ui-leaderboard-wrapper");
    if (!panel || !leaderboard) return;

    let pending = false;
    const update = () => {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => {
            pending = false;
            if (!panel.getClientRects().length) return;
            panel.replaceChildren();
            const game = getGame();
            if (!account.loggedIn || !game || game.m_spectatorOnly) return;
            const bottom = leaderboard.getBoundingClientRect().bottom;
            const top = bottom ? `${Math.ceil(bottom + 8)}px` : "";
            if (panel.style.top !== top) panel.style.top = top;
            const snapshot = game.m_arenaPrivate ? undefined : game.m_mapQuests;
            const title = document.getElementById(
                "pass-missions-title-text",
            )?.textContent;
            addGroup(
                panel,
                title?.trim() || "MISSIONS",
                "map-main",
                readQuests(account, localization, false, snapshot),
            );
            addGroup(
                panel,
                "Side Quests",
                "map-side",
                readQuests(account, localization, true, snapshot),
            );
            addGroup(
                panel,
                "Outfit Progress",
                "map-style",
                outfitGoals(account.items, snapshot?.kills ?? 0),
            );
        });
    };

    // The map toggle sets display on .js-ui-map-show. No per-frame polling.
    const observer = new MutationObserver(update);
    observer.observe(panel, { attributeFilter: ["class", "hidden", "style"] });
    window.addEventListener(MAP_QUESTS_EVENT, update);
    new ResizeObserver(update).observe(leaderboard);
    window.addEventListener("resize", update);
    for (const event of ["pass", "items", "login"])
        account.addEventListener(event, update);
    update();
}

// The team list, leaderboard and performance counters can all change height.
function positionSpectatorControls() {
    const hud = document.getElementById("ui-top-left");
    const buttons = document.getElementById("ui-spectate-options-wrapper");
    if (!hud || !buttons) return;
    const place = () => {
        const bottom = hud.getBoundingClientRect().bottom;
        const top = Math.max(12, Math.ceil(bottom + 8));
        buttons.style.setProperty("--spectator-top", `${top}px`);
    };
    const observer = new ResizeObserver(place);
    observer.observe(hud);
    window.addEventListener("resize", place);
    place();
}
