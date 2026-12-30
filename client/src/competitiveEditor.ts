import {
    CLAN_WAR_MIN_TEAM_SIZE,
    type CompetitiveBoard,
    type CompetitiveEditorRound,
    officialMatchLabels,
    zCompetitiveWebMatch,
} from "../../shared/types/competitive";
import { api } from "./api";
import { attachSlugSuggestions } from "./competitiveSlugSuggestions";
import { createRankedStaffTools } from "./competitiveStaff";

type Match = CompetitiveBoard["matches"][number];
const el = <T extends HTMLElement = HTMLElement>(id: string) =>
    document.getElementById(id) as T;
type TeamDraft = { slugs: string[]; result: string };

export class EditorError extends Error {
    constructor(
        message: string,
        readonly status = 0,
    ) {
        super(message);
    }
}
export async function request<T>(path: string, body?: unknown): Promise<T> {
    const response = await fetch(api.resolveUrl(path), {
        credentials: "include",
        signal: AbortSignal.timeout(body ? 120000 : 15000),
        ...(body
            ? {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(body),
              }
            : {}),
    });
    const text = await response.text();
    let data;
    try {
        data = JSON.parse(text);
    } catch {
        data = null;
    }
    if (!response.ok)
        throw new EditorError(data?.error ?? text ?? "Request failed.", response.status);
    if (!data)
        throw new EditorError("Could not confirm the saved result. Retry the request.");
    return data as T;
}

export function createCompetitiveEditor(options: {
    board: () => CompetitiveBoard | undefined;
    currentSeason: () => number | undefined;
    onToggle: () => void;
    onSaved: () => Promise<void>;
    onSeasonChanged: (id: number) => Promise<void>;
}) {
    const toggle = el<HTMLButtonElement>("dev-status");
    const tools = el("dev-tools");
    const add = el<HTMLButtonElement>("add-result");
    const dialog = el<HTMLDialogElement>("whr-editor");
    const form = el<HTMLFormElement>("whr-editor-form");
    const fields = el<HTMLFieldSetElement>("editor-fields");
    const mode = el<HTMLSelectElement>("editor-mode");
    const count = el<HTMLSelectElement>("editor-team-count");
    const size = el<HTMLSelectElement>("editor-team-size");
    const date = el<HTMLInputElement>("editor-date");
    const reason = el<HTMLTextAreaElement>("editor-void-reason");
    const error = el("editor-error");
    const save = el<HTMLButtonElement>("editor-save");
    const close = el<HTMLButtonElement>("editor-close");
    let canEdit = false;
    let canManageSeasons = false;
    let enabled = false;
    let match: Match | undefined;
    let voiding = false;
    let seasonId = 0;
    let busy = false;
    let winnerTeam: number | undefined;
    let exactOriginal: string | undefined;
    let exactOriginalInput = "";
    let rounds: CompetitiveEditorRound[] = [];
    let roundVersion = 0;
    let roundsLoading = false;
    const kind = document.createElement("select");
    kind.id = "editor-match-kind";
    kind.required = true;
    const round = document.createElement("select");
    round.id = "editor-round";
    const at = document.createElement("input");
    at.type = "datetime-local";
    at.step = "1";
    at.id = "editor-played-at";
    const roundLabel = document.createElement("label");
    const types = document.createElement("div");
    types.className = "ranked-editor-types";
    function label(text: string, input: HTMLElement) {
        const wrapper = document.createElement("label");
        wrapper.append(text, input);
        return wrapper;
    }
    roundLabel.append("Ranked session round", round);
    types.append(label("Session type", kind), roundLabel, label("Play time (local)", at));
    el("editor-result-fields").prepend(types);
    const staff = createRankedStaffTools({
        tools,
        board: options.board,
        currentSeason: options.currentSeason,
        request,
        onSeasonChanged: options.onSeasonChanged,
        correct: (entry, isVoid) => open(entry, isVoid),
    });
    function localTime(iso: string) {
        const d = new Date(iso);
        return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
            .toISOString()
            .slice(0, 19);
    }
    function setTime(iso?: string) {
        exactOriginal = iso;
        at.value = iso ? localTime(iso) : "";
        exactOriginalInput = at.value;
    }
    function chosenTime() {
        return at.value
            ? exactOriginal && exactOriginalInput === at.value
                ? exactOriginal
                : new Date(at.value).toISOString()
            : undefined;
    }
    function updateDate() {
        date.readOnly = !!at.value;
        if (at.value) date.value = chosenTime()!.slice(0, 10);
        at.required =
            kind.value === "ranked" &&
            !match &&
            options.board()?.season.mode === "ranked";
    }
    function linked() {
        return !!match?.roundId || !!round.value;
    }
    function updateSave() {
        save.disabled = !canEdit || busy || (!voiding && (!kind.value || roundsLoading));
    }
    function applyMatchType() {
        const minimum = kind.value === "clan_war" ? CLAN_WAR_MIN_TEAM_SIZE : 1;
        for (const option of Array.from(size.options))
            option.disabled = Number(option.value) < minimum;
        if (Number(size.value) < minimum) size.value = String(minimum);
    }
    function refreshLocks() {
        count.disabled = size.disabled = linked();
        mode.disabled = linked();
        kind.disabled = !!match?.roundId;
        el("editor-teams")
            .querySelectorAll<HTMLInputElement>(".editor-slug")
            .forEach((input) => {
                input.readOnly = linked();
            });
    }
    function applyRound() {
        const selected = rounds.find((r) => r.id === round.value);
        if (selected) {
            count.value = String(selected.teams.length);
            size.value = String(selected.teams[0].length);
            mode.value = "deathmatch";
            setTime(new Date().toISOString());
            renderTeams(selected.teams.map((slugs) => ({ slugs, result: "" })));
        } else if (!match) {
            renderTeams();
        }
        updateDate();
    }
    async function refreshRounds() {
        const version = ++roundVersion;
        roundLabel.hidden =
            kind.value !== "ranked" ||
            !!match ||
            options.board()?.season.mode !== "ranked";
        roundsLoading = !roundLabel.hidden;
        updateSave();
        round.disabled = true;
        round.replaceChildren(new Option("No linked session round", ""));
        if (roundLabel.hidden) return;
        round.replaceChildren(new Option("Loading rounds…", ""));
        try {
            const loadedRounds = await request<CompetitiveEditorRound[]>(
                "/api/competitive/editor/rounds",
                {},
            );
            if (version !== roundVersion) return;
            rounds = loadedRounds;
            round.replaceChildren(
                new Option("Standalone Ranked match", ""),
                ...rounds.map((r) => {
                    const option = new Option(
                        r.sessionName +
                            " · " +
                            new Date(r.startedAt).toLocaleString() +
                            (r.ready ? "" : " (offline player)"),
                        r.id,
                    );
                    option.disabled = !r.ready;
                    return option;
                }),
            );
            round.disabled = false;
            roundsLoading = false;
            updateSave();
        } catch {
            if (version !== roundVersion) return;
            round.replaceChildren(
                new Option("Could not load rounds — reopen editor", ""),
            );
        }
    }
    at.addEventListener("change", updateDate);
    round.addEventListener("change", applyRound);
    kind.addEventListener("change", () => {
        if (kind.value === "ranked" && !match && !at.value)
            setTime(new Date().toISOString());
        applyMatchType();
        void refreshRounds();
        renderTeams();
        updateDate();
    });
    let closeSuggestions: (() => void)[] = [];
    let submission: { path: string; body: unknown } | undefined;

    for (let i = 2; i <= 32; i++) count.add(new Option(String(i), String(i)));
    for (let i = 1; i <= 4; i++) size.add(new Option(String(i), String(i)));

    function update() {
        toggle.hidden = !canEdit;
        toggle.textContent = `${canManageSeasons ? "Dev" : "Host"} mode ${enabled ? "ON" : "OFF"}`;
        toggle.setAttribute("aria-pressed", String(enabled));
        toggle.classList.toggle("enabled", enabled);
        tools.hidden = !canEdit || !enabled;
        const board = options.board();
        add.disabled =
            !board ||
            board.season.id !== options.currentSeason() ||
            !!board.season.endedAt;
        staff.update(canEdit && enabled, canManageSeasons);
        el("dev-help").textContent = add.disabled
            ? "Select the current season to add results. Existing results can be corrected below."
            : "Add results or open a match's Details to correct or void it.";
    }
    async function refreshAccess() {
        try {
            ({ canEdit, canManageSeasons } = await request<{
                canEdit: boolean;
                canManageSeasons: boolean;
            }>("/api/competitive/permissions"));
        } catch {
            canEdit = canManageSeasons = false;
        }
        if (!canEdit) enabled = false;
        update();
        options.onToggle();
    }
    function readTeams(): TeamDraft[] {
        return Array.from(
            el("editor-teams").querySelectorAll<HTMLFieldSetElement>(".editor-team"),
        ).map((team) => ({
            slugs: Array.from(
                team.querySelectorAll<HTMLInputElement>(".editor-slug"),
            ).map((input) => input.value.trim()),
            result: team.querySelector<HTMLInputElement>(".editor-result")!.value,
        }));
    }
    function renderWinner() {
        const container = el("editor-winner-options");
        container.replaceChildren();
        el("editor-outcome").hidden = mode.value !== "deathmatch";
        if (mode.value !== "deathmatch") {
            winnerTeam = undefined;
            return;
        }
        const teams = readTeams();
        const scores = teams.map((team) =>
            team.result === "" ? NaN : Number(team.result),
        );
        winnerTeam = undefined;
        if (
            scores.every((score) => Number.isInteger(score) && score >= 0) &&
            new Set(scores).size === scores.length &&
            Math.max(...scores) > 0
        )
            winnerTeam = scores.indexOf(Math.max(...scores));
        el("editor-outcome-help").textContent =
            "The team with the highest score wins. Ties are not rated.";
        const result = document.createElement("strong");
        result.textContent =
            winnerTeam === undefined
                ? "Enter distinct scores for every team."
                : "Winner: " +
                  (teams[winnerTeam].slugs.filter(Boolean).join(" + ") ||
                      `Team ${winnerTeam + 1}`);
        container.append(result);
    }
    function renderTeams(drafts: TeamDraft[] = readTeams()) {
        closeSuggestions.forEach((close) => close());
        closeSuggestions = [];
        const teams = Array.from({ length: Number(count.value) }, (_, teamIndex) => {
            const team = document.createElement("fieldset");
            team.className = "editor-team";
            const legend = document.createElement("legend");
            legend.textContent = `Team ${teamIndex + 1}`;
            team.append(legend);
            for (let i = 0; i < Number(size.value); i++) {
                const label = document.createElement("label");
                label.append(`Player ${i + 1} game slug`);
                const input = document.createElement("input");
                input.className = "editor-slug";
                input.required = true;
                input.maxLength = 100;
                input.placeholder = "Exact slug from their profile URL";
                input.autocomplete = "off";
                input.spellcheck = false;
                input.value = drafts[teamIndex]?.slugs[i] ?? "";
                label.append(input);
                if (!linked())
                    closeSuggestions.push(
                        attachSlugSuggestions(input, () =>
                            Array.from(
                                el("editor-teams").querySelectorAll<HTMLInputElement>(
                                    ".editor-slug",
                                ),
                            )
                                .filter((other) => other !== input)
                                .map((other) => other.value.trim()),
                        ),
                    );
                team.append(label);
            }
            const label = document.createElement("label");
            label.append(mode.value === "deathmatch" ? "Team score" : "Finishing place");
            const input = document.createElement("input");
            input.type = "number";
            input.className = "editor-result";
            input.required = true;
            input.min = mode.value === "deathmatch" ? "0" : "1";
            input.max = mode.value === "deathmatch" ? "1000" : count.value;
            input.step = "1";
            input.value = drafts[teamIndex]?.result ?? "";
            label.append(input);
            team.append(label);
            return team;
        });
        el("editor-teams").replaceChildren(...teams);
        renderWinner();
        refreshLocks();
    }
    function open(target?: Match, isVoid = false) {
        const board = options.board();
        if (
            !enabled ||
            !canEdit ||
            !board ||
            (target?.voidReason !== null && target !== undefined)
        )
            return;
        if (!target && board.season.id !== options.currentSeason()) return;
        match = target;
        seasonId = board.season.id;
        voiding = isVoid;
        submission = undefined;
        fields.disabled = false;
        error.textContent = "";
        reason.value = "";
        reason.required = voiding;
        el("editor-void-fields").hidden = !voiding;
        el("editor-result-fields").hidden = voiding;
        el("editor-title").textContent = voiding
            ? "Void Result"
            : target
              ? "Correct Result"
              : "Add Result";
        el("editor-help").textContent = voiding
            ? "This result will stop counting toward ratings and standings. Staff audit records retain the reason."
            : target
              ? "Save a corrected result. The original is retained in staff audit records and no longer counts."
              : `Record a match in ${board.season.name}. Fill in every team below, then save once.`;
        save.textContent = voiding ? "Void result" : "Save result";
        mode.value = target && !target.scores ? "battle_royale" : "deathmatch";
        count.value = String(Math.min(32, Math.max(2, target?.teams.length ?? 2)));
        size.value = String(
            Math.min(4, Math.max(1, ...(target?.teams.map((t) => t.length) ?? [1]))),
        );
        kind.replaceChildren(
            new Option("Choose session type", ""),
            ...Object.entries(officialMatchLabels).map(([value, name]) => {
                return new Option(name, value);
            }),
        );
        kind.value =
            target?.kind && Object.hasOwn(officialMatchLabels, target.kind)
                ? target.kind
                : "";
        if (target?.roundId || target?.kind === "rated_scrim") kind.value = "ranked";
        applyMatchType();
        roundsLoading = false;
        updateSave();
        setTime(target ? (target.playedAt ?? undefined) : new Date().toISOString());
        round.replaceChildren(new Option("", ""));
        updateDate();
        date.max = new Date().toISOString().slice(0, 10);
        date.value = target?.playedOn ?? date.max;
        updateDate();
        winnerTeam = undefined;
        renderTeams(
            target?.teams.map((slugs, i) => ({
                slugs,
                result: target.scores ? String(target.scores[i] ?? "") : String(i + 1),
            })) ?? [],
        );
        // Hidden controls must not participate in native form validation.
        el<HTMLFieldSetElement>("editor-result-fields").disabled = voiding;
        el<HTMLFieldSetElement>("editor-void-fields").disabled = !voiding;
        dialog.showModal();
        if (!voiding) void refreshRounds();
    }
    function closeEditor() {
        if (busy || submission) return;
        dialog.close();
    }
    toggle.addEventListener("click", () => {
        enabled = !enabled && canEdit;
        update();
        options.onToggle();
    });
    add.addEventListener("click", () => open());
    close.addEventListener("click", closeEditor);
    dialog.addEventListener("close", () => {
        roundVersion++;
        closeSuggestions.forEach((close) => close());
    });
    dialog.addEventListener("cancel", (event) => {
        if (busy || submission) event.preventDefault();
    });
    el("editor-teams").addEventListener("input", renderWinner);
    el("editor-teams").addEventListener("change", renderWinner);
    count.addEventListener("change", () => {
        winnerTeam = undefined;
        renderTeams();
    });
    size.addEventListener("change", () => {
        winnerTeam = undefined;
        renderTeams();
    });
    mode.addEventListener("change", () =>
        renderTeams(readTeams().map((team) => ({ ...team, result: "" }))),
    );
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (
            busy ||
            !canEdit ||
            !enabled ||
            (!voiding && !kind.value) ||
            !form.reportValidity()
        )
            return;
        error.textContent = "";
        try {
            if (!submission) {
                if (voiding)
                    submission = {
                        path: "/api/competitive/editor/void",
                        body: { matchId: match!.id, reason: reason.value.trim() },
                    };
                else {
                    if (roundsLoading)
                        throw new Error(
                            "Wait for Ranked round selection to load, or reopen the editor.",
                        );
                    let teams = readTeams();
                    if (mode.value === "deathmatch" && winnerTeam === undefined)
                        throw new Error(
                            "Enter a distinct score for each team. The highest score wins.",
                        );
                    if (mode.value === "battle_royale") {
                        if (
                            new Set(teams.map((team) => Number(team.result))).size !==
                            teams.length
                        )
                            throw new Error(
                                "Each team needs a different finishing place.",
                            );
                        teams = teams.sort((a, b) => Number(a.result) - Number(b.result));
                    }
                    const parsed = zCompetitiveWebMatch.safeParse({
                        teams: teams.map((team) => team.slugs),
                        scores:
                            mode.value === "deathmatch"
                                ? teams.map((team) => Number(team.result))
                                : undefined,
                        winnerTeam: mode.value === "deathmatch" ? winnerTeam : undefined,
                        kind: kind.value,
                        roundId: match?.roundId ?? (round.value || undefined),
                        playedAt: chosenTime(),
                        playedOn: chosenTime()?.slice(0, 10) ?? date.value,
                        seasonId,
                        matchId: match?.id,
                        requestId: crypto.randomUUID(),
                    });
                    if (!parsed.success) throw new Error(parsed.error.issues[0].message);
                    submission = {
                        path: "/api/competitive/editor/result",
                        body: parsed.data,
                    };
                }
            }
            busy = true;
            closeSuggestions.forEach((close) => close());
            fields.disabled = true;
            save.disabled = close.disabled = true;
            save.textContent = "Saving...";
            await request(submission.path, submission.body);
            submission = undefined;
            dialog.close();
            await options.onSaved();
        } catch (failure) {
            const knownFailure =
                failure instanceof EditorError &&
                failure.status >= 400 &&
                failure.status < 500;
            if (knownFailure) submission = undefined;
            if (
                failure instanceof EditorError &&
                (failure.status === 401 || failure.status === 403)
            ) {
                canEdit = enabled = false;
                update();
                options.onToggle();
            }
            error.textContent = submission
                ? "Could not confirm the save. Retry below with the same result to avoid a duplicate."
                : failure instanceof Error
                  ? failure.message
                  : "Could not save the result.";
        } finally {
            busy = false;
            fields.disabled = close.disabled = !!submission;
            updateSave();
            save.textContent = submission
                ? "Retry save"
                : voiding
                  ? "Void result"
                  : "Save result";
        }
    });
    return {
        update,
        refreshAccess,
        decorate(container: HTMLElement, entry: Match) {
            if (!canEdit || !enabled || entry.voidReason !== null) return;
            const actions = document.createElement("div");
            actions.className = "match-editor-actions";
            for (const [label, isVoid] of [
                ["Edit result", false],
                ["Void result", true],
            ] as const) {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "text-button";
                button.textContent = label;
                button.addEventListener("click", () => open(entry, isVoid));
                actions.append(button);
            }
            container.append(actions);
        },
    };
}
