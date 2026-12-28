import { Cron } from "croner";
import { runRankedRewards } from "./service";

/** Recover on startup, retry after downtime, and settle at Central midnight.
 * The DB enforces exactly-once even with multiple API processes. */
export function startRankedRewards(report: (error: unknown) => void) {
    const tick = () => runRankedRewards().catch(report);
    void tick();
    return new Cron(
        "*/5 * * * *",
        { timezone: "America/Chicago", protect: true },
        async () => {
            await tick();
        },
    );
}
