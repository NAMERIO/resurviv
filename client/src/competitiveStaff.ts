import {
    type CompetitiveBoard,
    type CompetitiveEditorReview,
    type CompetitiveEditorRewards,
    zCompetitiveWebSeason,
} from "../../shared/types/competitive";

type Match = CompetitiveBoard["matches"][number];
type Request = <T>(path: string, body?: unknown) => Promise<T>;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    return el;
}
function button(text: string, action: () => void) {
    const b = element("button", text);
    b.type = "button";
    b.className = "text-button";
    b.addEventListener("click", action);
    return b;
}
function errorMessage(e: unknown) {
    return e instanceof Error ? e.message : "Request failed.";
}
export function createRankedStaffTools({
    tools,
    board,
    currentSeason,
    request,
    onSeasonChanged,
    correct,
}: {
    tools: HTMLElement;
    board: () => CompetitiveBoard | undefined;
    currentSeason: () => number | undefined;
    request: Request;
    onSeasonChanged: (id: number) => Promise<void>;
    correct: (entry: Match, isVoid: boolean) => void;
}) {
    const controls = element("div");
    controls.className = "ranked-staff-actions";
    const dialog = element("dialog");
    dialog.className = "ranked-staff-dialog";
    const title = element("h2");
    const body = element("div");
    const status = element("p");
    status.role = "status";
    const close = button("Close", () => dialog.close());
    dialog.append(title, body, status, close);
    document.body.append(dialog);
    let busy = false;
    let locked = false;
    let revision = 0;

    function show(name: string) {
        revision++;
        title.textContent = name;
        body.replaceChildren();
        status.textContent = "";
        close.disabled = false;
        locked = busy = false;
        dialog.showModal();
    }
    dialog.addEventListener("cancel", (event) => {
        if (busy || locked) event.preventDefault();
    });
    dialog.addEventListener("close", () => revision++);
    const season = button("Season management", () => {
        const b = board();
        if (!b || b.season.id !== currentSeason() || b.season.endedAt) return;
        show("Close season and start the next");
        const form = element("form");
        const fields = element("fieldset");
        const mode = element("select");
        mode.add(new Option("Ranked Season", "ranked"));
        mode.add(new Option("Clan Season", "clan"));
        mode.value = b.season.mode === "ranked" ? "clan" : "ranked";
        const name = element("input");
        name.required = true;
        name.maxLength = 60;
        name.placeholder = "e.g. Ranked Season 1";
        const confirm = element("input");
        confirm.type = "checkbox";
        confirm.required = true;
        const modeLabel = element("label", "Next season type");
        modeLabel.append(mode);
        const nameLabel = element("label", "Next season name");
        nameLabel.append(name);
        const confirmLabel = element("label", "I confirm the current season will close.");
        confirmLabel.prepend(confirm);
        const save = element("button", "Close and start next season");
        save.className = "text-button";
        save.type = "submit";
        const explanation = element("p");
        const describe = () => {
            explanation.textContent = `Close ${b.season.name}. Final eligible Ranked standings and rewards are archived and paid automatically. Permanent MMR is preserved. ${mode.value === "clan" ? "Everyone becomes unranked and current MMR is hidden." : "Everyone starts with zero seasonal placement matches."} Finish or cancel open rounds first.`;
        };
        mode.addEventListener("change", describe);
        describe();
        fields.append(modeLabel, nameLabel, explanation, confirmLabel);
        form.append(fields, save);
        body.append(form);
        let submission: ReturnType<typeof zCompetitiveWebSeason.parse> | undefined;
        form.addEventListener("submit", async (event) => {
            event.preventDefault();
            if (busy || !form.reportValidity()) return;
            try {
                submission ??= zCompetitiveWebSeason.parse({
                    previousId: b.season.id,
                    name: name.value,
                    mode: mode.value,
                    requestId: crypto.randomUUID(),
                });
                busy = true;
                fields.disabled = close.disabled = save.disabled = true;
                status.textContent = "Closing season…";
                const next = await request<{ id: number }>(
                    "/api/competitive/editor/season",
                    submission,
                );
                submission = undefined;
                locked = false;
                dialog.close();
                await onSeasonChanged(next.id);
            } catch (e) {
                const http = e as { status?: number };
                if (http.status && http.status >= 400 && http.status < 500)
                    submission = undefined;
                locked = !!submission;
                status.textContent = locked
                    ? "Could not confirm transition. Retry the same request."
                    : errorMessage(e);
            } finally {
                busy = false;
                fields.disabled = close.disabled = locked;
                save.disabled = false;
                save.textContent = locked
                    ? "Retry transition"
                    : "Close and start next season";
            }
        });
    });
    function list(kind: "review" | "rewards") {
        const id = board()?.season.id;
        if (!id) return;
        show(kind === "review" ? "Historical results needing review" : "Reward history");
        const list = element("div");
        const paging = element("div");
        body.append(list, paging);
        async function page(offset: number) {
            const version = ++revision;
            list.replaceChildren(element("p", "Loading…"));
            paging.replaceChildren();
            try {
                const data = await request<
                    CompetitiveEditorReview | CompetitiveEditorRewards
                >(`/api/competitive/editor/${kind}`, { seasonId: id, offset });
                if (version !== revision || !dialog.open) return;
                list.replaceChildren();
                if (!data.entries.length) list.append(element("p", "No records."));
                for (const row of data.entries) {
                    const card = element("article");
                    if ("reason" in row) {
                        card.append(
                            element("strong", `${row.playedOn} · ${row.reference}`),
                            element("p", row.reason),
                            element("p", `Original teams: ${JSON.stringify(row.teams)}`),
                            element(
                                "p",
                                `Original scores: ${JSON.stringify(row.scores)}`,
                            ),
                        );
                        const teams = Array.isArray(row.teams)
                            ? row.teams
                                  .slice(0, 32)
                                  .map((t) =>
                                      Array.isArray(t)
                                          ? t
                                                .slice(0, 4)
                                                .map((p) =>
                                                    typeof p === "string" ? p : "",
                                                )
                                          : [],
                                  )
                            : [];
                        const scores = Array.isArray(row.scores)
                            ? row.scores.map((s) =>
                                  typeof s === "number" && Number.isInteger(s) ? s : NaN,
                              )
                            : null;
                        const entry: Match = {
                            ...row,
                            teams,
                            scores,
                            kind: "legacy",
                            note: "",
                            voidReason: null,
                        };
                        for (const [label, isVoid] of [
                            ["Correct", false],
                            ["Void", true],
                        ] as const)
                            card.append(
                                button(label, () => {
                                    if (board()?.season.id !== id) return;
                                    dialog.close();
                                    correct(entry, isVoid);
                                }),
                            );
                    } else {
                        card.append(
                            element(
                                "strong",
                                `#${row.place} · ${row.slug ?? "Deleted account"} · +${row.gp.toLocaleString()} GP`,
                            ),
                            element(
                                "p",
                                `${row.kind === "daily" ? "Daily" : "Season final"} · ${row.period} · Paid ${new Date(row.paidAt).toLocaleString()}`,
                            ),
                        );
                    }
                    list.append(card);
                }
                const prev = button(
                    "Previous",
                    () => void page(Math.max(0, offset - 50)),
                );
                const next = button("Next", () => void page(offset + 50));
                prev.disabled = offset === 0;
                next.disabled = !data.hasMore;
                paging.append(prev, next);
            } catch (e) {
                if (version === revision)
                    list.replaceChildren(element("p", errorMessage(e)));
            }
        }
        void page(0);
    }
    const review = button("Review flagged results", () => list("review"));
    const rewards = button("Reward history", () => list("rewards"));
    controls.append(season, review, rewards);
    tools.append(controls);
    const styles = element("style");
    styles.textContent = `
.ranked-staff-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.ranked-editor-types{display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:12px;margin-bottom:12px}
.ranked-editor-types label,.ranked-staff-dialog label{display:grid;gap:5px}
.ranked-editor-types input,.ranked-editor-types select,.ranked-staff-dialog input:not([type=checkbox]),.ranked-staff-dialog select{box-sizing:border-box;width:100%;min-width:0;background:#242930;color:#e9edf1;border:1px solid #545d68;border-radius:5px;padding:9px;font:inherit;color-scheme:dark}
.ranked-staff-dialog{width:min(570px,90vw);max-height:85vh;overflow:auto;padding:24px;background:#20252b;color:#e9edf1;border:1px solid #4d5864;border-radius:10px;box-shadow:0 16px 60px #0008;font:inherit}
.ranked-staff-dialog::backdrop{background:#0009}
.ranked-staff-dialog h2{margin:0 0 14px;font-size:1.3rem}
.ranked-staff-dialog fieldset{display:grid;gap:12px;border:0;padding:0;margin:0 0 14px;min-width:0}
.ranked-staff-dialog label:has(input[type=checkbox]){display:flex;align-items:center;gap:8px}
.ranked-staff-dialog article{padding:12px;background:#2c333a;border-radius:5px;margin:0 0 8px;overflow-wrap:anywhere}
.ranked-staff-dialog p{line-height:1.45;margin:8px 0}
.ranked-staff-dialog button{margin:4px 6px 4px 0}
.ranked-editor-types [hidden],.ranked-staff-actions[hidden]{display:none!important}
`;
    document.head.append(styles);
    return {
        update(enabled: boolean, canManageSeasons: boolean) {
            const b = board();
            controls.hidden = !enabled;
            season.hidden = !canManageSeasons;
            season.disabled = !b || b.season.id !== currentSeason() || !!b.season.endedAt;
            review.disabled = rewards.disabled = !b || b.season.id <= 0;
        },
    };
}
