export const FreeFallTicket = {
    name: "Free Fall Ticket",
    expiresAt: Date.UTC(2027, 0, 1),
} as const;

export function isFreeFallTicketLive(now = Date.now()) {
    return now < FreeFallTicket.expiresAt;
}
