export const day = 86400000,
    week = 7 * day,
    month = 30 * day,
    grace = 78 * 3600000;
export const unit = 10000;
export function initialState(start: number, created: number) {
    const first = start + week;
    return {
        first,
        next: first + week + ((((created - first) % week) + week) % week),
        monthly: first + month,
        bank: 0,
        strikes: 0,
        deadline: 0,
    };
}
export type ActivityState = ReturnType<typeof initialState>;
export type Credit = { at: number; amount: number };
export function advance(state: ActivityState, now: number, credits: Credit[]) {
    const events: string[] = [];
    const earned = (start: number, end: number) =>
        Math.max(
            0,
            credits.reduce((v, c) => v + (c.at >= start && c.at < end ? c.amount : 0), 0),
        );
    while (now >= state.next && state.strikes < 2) {
        const score = earned(Math.max(state.first, state.next - week), state.next);
        if (score + state.bank >= 50 * unit) {
            if (state.strikes) events.push("Activity restored");
            state.strikes = 0;
        } else
            events.push(
                ++state.strikes === 1 ? "Inactivity warning" : "Leaderboard suspended",
            );
        state.bank = Math.min(50 * unit, Math.max(0, score - 50 * unit));
        state.next += week;
    }
    const rolling = earned(Math.max(state.monthly - month, now - month), now + 1);
    if (!state.deadline && now >= state.monthly && rolling < 100 * unit) {
        state.deadline = now + grace;
        events.push("Pending deletion");
    }
    const weekly = earned(Math.max(state.first, state.next - week), now + 1);
    return {
        events,
        weekly: weekly / unit,
        monthly: rolling / unit,
        expired: !!state.deadline && now >= state.deadline,
    };
}
export function recover(state: ActivityState, now: number) {
    const cost = state.deadline ? 750 : state.strikes >= 2 ? 500 : 0;
    if (!cost || (state.deadline && now >= state.deadline)) return 0;
    if (state.deadline) state.monthly = now + month;
    state.bank = state.strikes = state.deadline = 0;
    state.first = now;
    while (state.next < now + week) state.next += week;
    return cost;
}
export function spots(n: number) {
    return n < 2 ? 0 : n < 5 ? 2 : 4;
}
