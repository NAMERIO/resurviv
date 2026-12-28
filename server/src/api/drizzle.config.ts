import { defineConfig } from "drizzle-kit";
import { Config } from "../config";

export default defineConfig({
    dialect: "postgresql",
    schema: "src/api/db/schema.ts",
    out: "./src/api/db/drizzle",
    tablesFilter: [
        "!clan_policy",
        "!clan_activity",
        "!clan_log",
        "!clan_credits",
        "!clan_entries",
        "!clan_fixtures",
        "!clan_staff_audit",
    ],
    dbCredentials: {
        ...Config.database,
        ssl: false,
    },
});
