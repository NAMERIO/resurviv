import { Hono } from "hono";
import { competitiveRouter } from "./competitive";
import { itemHoldersRouter } from "./item_holders";
import { leaderboardRouter } from "./leaderboard";
import { matchDataRouter } from "./match_data";
import { matchHistoryRouter } from "./match_history";
import { UserStatsRouter } from "./user_stats";
import { weaponHistoryRouter } from "./weapon_history";

export const StatsRouter = new Hono();
StatsRouter.route("/competitive", competitiveRouter);

StatsRouter.route("/user_stats", UserStatsRouter);
StatsRouter.route("/match_history", matchHistoryRouter);
StatsRouter.route("/match_data", matchDataRouter);
StatsRouter.route("/leaderboard", leaderboardRouter);
StatsRouter.route("/weapon_history", weaponHistoryRouter);
StatsRouter.route("/item_holders", itemHoldersRouter);
