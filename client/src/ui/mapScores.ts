import type { MapScoreRow as ScoreRow } from "../../../shared/net/net";

export function createMapScores() {
    const root = document.createElement("div");
    root.id = "map-scores";
    root.hidden = true;
    root.innerHTML = `
        <nav aria-label="Map view">
          <button type="button" aria-pressed="true">Map</button>
          <button type="button" aria-pressed="false">Stats</button>
        </nav>
        <section hidden>
          <h2></h2>
          <div class="scores-scroll">
            <table aria-label="Match totals">
              <thead><tr><th>Player</th><th>Kills</th><th>Deaths</th>
                <th>Damage dealt</th><th>Damage taken</th></tr></thead>
              <tbody></tbody>
            </table>
          </div>
        </section>`;
    const view = root.querySelector("section")!;
    const title = root.querySelector("h2")!;
    const list = root.querySelector("tbody")!;
    const buttons = root.querySelectorAll("button");
    let heading = "";
    let rows: readonly ScoreRow[] = [];
    let opened = false;
    function render() {
        if (root.hidden || view.hidden) return;
        title.textContent = heading;
        const fragment = document.createDocumentFragment();
        for (const player of [...rows].sort(
            (a, b) =>
                b.kills - a.kills || a.deaths - b.deaths || b.damageDealt - a.damageDealt,
        )) {
            const row = document.createElement("tr");
            for (const value of [
                player.name,
                player.kills,
                player.deaths,
                Math.round(player.damageDealt),
                Math.round(player.damageTaken),
            ]) {
                row.insertCell().textContent = String(value);
            }
            fragment.append(row);
        }
        list.replaceChildren(fragment);
    }
    function select(stats: boolean) {
        view.hidden = !stats;
        buttons[0]!.setAttribute("aria-pressed", String(!stats));
        buttons[1]!.setAttribute("aria-pressed", String(stats));
        render();
    }
    buttons[0]!.onclick = () => select(false);
    buttons[1]!.onclick = () => select(true);
    for (const event of [
        "mousedown",
        "mouseup",
        "pointerdown",
        "pointerup",
        "click",
        "touchstart",
        "touchend",
        "wheel",
    ]) {
        root.addEventListener(event, (e) => e.stopPropagation());
    }
    document.getElementById("big-map")!.append(root);
    return {
        setOpen(show: boolean) {
            opened = show;
            root.hidden = !show || !rows.length;
            select(false);
        },
        update(label: string, players: readonly ScoreRow[]) {
            heading = label;
            rows = players;
            root.hidden = !opened || !rows.length;
            render();
        },
        destroy() {
            root.remove();
        },
    };
}
