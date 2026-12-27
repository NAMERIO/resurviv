import { expect, test, vi } from "vitest";

vi.mock("../../server/src/api/db", () => ({
    get db() {
        throw new Error("These requests must not reach the database");
    },
}));
vi.mock("../../server/src/api/auth/middleware", () => {
    const pass = (_c: unknown, next: () => Promise<void>) => next();
    return { databaseEnabledMiddleware: pass, rateLimitMiddleware: () => pass };
});

const { itemHoldersRouter } = await import(
    "../../server/src/api/routes/stats/item_holders"
);

test.each([
    "not_an_item",
    "ak47",
    "constructor",
])("%s has no holders page", async (type) => {
    expect((await itemHoldersRouter.request(`/${type}`)).status).toBe(404);
});

test.each([
    "count=0",
    "count=101",
    "offset=-1",
    "count=abc",
])("rejects %s", async (query) => {
    const res = await itemHoldersRouter.request(`/outfitParma?${query}`);
    expect(res.status).toBe(400);
});

test("default items are reported as owned by everyone", async () => {
    const res = await itemHoldersRouter.request("/outfitBase");
    expect(await res.json()).toEqual({
        type: "outfitBase",
        everyone: true,
        total: 0,
        holders: [],
    });
});
