import type { MapScoreRow, MapScoresMsg } from "../../../shared/net/net";

function scoresTitle(msg: MapScoresMsg) {
    if (msg.firstTo) return `Round ${msg.round} · First to ${msg.firstTo}`;
    if (msg.total) return `Round ${msg.round} of ${msg.total}`;
    return msg.round ? `Round ${msg.round} · Infinite` : "Match Stats";
}

function byStanding(a: MapScoreRow, b: MapScoreRow) {
    return b.kills - a.kills || a.deaths - b.deaths || b.damageDealt - a.damageDealt;
}

/** The Map/Stats toggle on the big map and the match totals table behind it. */
export function createMapScores() {
    const root = document.createElement("div");
    root.id = "map-scores";
    root.hidden = true;
    root.innerHTML = `
        <nav aria-label="Map view">
          <button type="button" data-view="map" aria-pressed="true">Map</button>
          <button type="button" data-view="stats" aria-pressed="false">Stats</button>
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
    const mapButton = root.querySelector<HTMLButtonElement>("[data-view=map]")!;
    const statsButton = root.querySelector<HTMLButtonElement>("[data-view=stats]")!;
    const view = root.querySelector("section")!;
    const title = root.querySelector("h2")!;
    const list = root.querySelector("tbody")!;

    let heading = "";
    let rows: readonly MapScoreRow[] = [];
    let mapOpen = false;

    function render() {
        if (root.hidden || view.hidden) return;
        title.textContent = heading;
        list.replaceChildren(
            ...[...rows].sort(byStanding).map((player) => {
                const row = document.createElement("tr");
                for (const value of [
                    player.name,
                    player.kills,
                    player.deaths,
                    player.damageDealt,
                    player.damageTaken,
                ]) {
                    row.insertCell().textContent = String(value);
                }
                return row;
            }),
        );
    }

    function showStats(stats: boolean) {
        view.hidden = !stats;
        mapButton.setAttribute("aria-pressed", String(!stats));
        statsButton.setAttribute("aria-pressed", String(stats));
        render();
    }

    function updateVisibility() {
        root.hidden = !mapOpen || !rows.length;
    }

    mapButton.onclick = () => showStats(false);
    statsButton.onclick = () => showStats(true);
    // Clicks and scrolling here must not reach the game's map/input handlers.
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
        /** Called when the big map opens or closes; always reopens on the map. */
        setOpen(open: boolean) {
            mapOpen = open;
            updateVisibility();
            showStats(false);
        },
        update(msg: MapScoresMsg) {
            heading = scoresTitle(msg);
            rows = msg.rows;
            updateVisibility();
            render();
        },
        destroy() {
            root.remove();
        },
    };
}
