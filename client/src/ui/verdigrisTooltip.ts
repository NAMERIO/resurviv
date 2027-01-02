import type { activeVerdigrisQuest } from "../../../shared/verdigrisQuestRules";

export type VerdigrisTooltipData = NonNullable<ReturnType<typeof activeVerdigrisQuest>>;
let closeCurrent: (() => void) | undefined;

export function bindVerdigrisTooltip(
    button: HTMLButtonElement,
    quest: VerdigrisTooltipData,
) {
    const format = (n: number) =>
        quest.unit === "seconds" ? n + "s" : n.toLocaleString("en-US");
    const progress =
        quest.unit === "seconds"
            ? Math.floor(quest.progress / 60) +
              "m " +
              format(quest.progress % 60) +
              " / 120m"
            : format(quest.progress) + " / " + format(quest.target) + " " + quest.unit;
    button.setAttribute(
        "aria-label",
        "Stage " +
            quest.unlocksStage +
            ". " +
            quest.title +
            ". " +
            quest.description +
            ". " +
            progress,
    );
    button.classList.add("verdigris-next");
    let hide: (() => void) | undefined;
    function show() {
        if (hide) return;
        closeCurrent?.();
        const tip = document.createElement("div");
        tip.id = "verdigris-quest-tip";
        tip.setAttribute("role", "tooltip");
        const heading = document.createElement("strong");
        heading.textContent = quest.title;
        const task = document.createElement("div");
        task.textContent = quest.description;
        const bar = document.createElement("div");
        bar.className = "verdigris-bar";
        const fill = document.createElement("div");
        fill.style.width = Math.min(100, (100 * quest.progress) / quest.target) + "%";
        bar.append(fill);
        const label = document.createElement("small");
        label.textContent = progress;
        tip.append(heading, task, bar, label);
        document.body.append(tip);
        button.setAttribute("aria-describedby", tip.id);
        const escape = (e: KeyboardEvent) => {
            if (e.key === "Escape") hide?.();
        };
        document.addEventListener("keydown", escape);
        let frame = 0;
        hide = closeCurrent = () => {
            cancelAnimationFrame(frame);
            document.removeEventListener("keydown", escape);
            tip.remove();
            button.removeAttribute("aria-describedby");
            hide = closeCurrent = undefined;
        };
        function position() {
            const r = button.getBoundingClientRect();
            const list = button.parentElement?.getBoundingClientRect();
            if (!r.width || !list || r.bottom <= list.top || r.top >= list.bottom) {
                hide?.();
                return;
            }
            const left = r.left > innerWidth - r.right;
            tip.classList.toggle("on-left", left);
            tip.style.maxWidth =
                Math.max(0, (left ? r.left : innerWidth - r.right) - 20) + "px";
            const y = r.top + r.height / 2;
            const top = Math.max(
                6,
                Math.min(innerHeight - tip.offsetHeight - 6, y - tip.offsetHeight / 2),
            );
            tip.style.left = (left ? r.left - 12 - tip.offsetWidth : r.right + 12) + "px";
            tip.style.top = top + "px";
            tip.style.setProperty(
                "--pointer-y",
                Math.max(10, Math.min(tip.offsetHeight - 10, y - top)) + "px",
            );
            frame = requestAnimationFrame(position);
        }
        position();
    }
    button.addEventListener("pointerenter", show);
    button.addEventListener("pointerleave", () => hide?.());
    button.addEventListener("focus", show);
    button.addEventListener("blur", () => hide?.());
    button.addEventListener("click", show);
}
