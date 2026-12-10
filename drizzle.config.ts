import { type Config } from "drizzle-kit";

import { env } from "~/env";

export default {
  schema: "./src/server/db/schema.ts",
  dialect: "postgresql",
  dbCredentials: {
    url: env.DATABASE_URL,
  },
  // NOTE: no tablesFilter. drizzle-kit's push serializes the whole schema
  // (including the unprefixed better-auth tables) but filters introspection,
  // so a filter like "pg-drizzle_*" made push always try to CREATE the auth
  // tables and abort on the first "already exists" error — silently
  // (drizzle-kit catches the error and exits 0). Keeping all tables visible
  // lets db:push provision fresh databases (CI) and diff correctly on
  // existing ones. If you add auth columns (better-auth upgrades sometimes
  // do, e.g. session.impersonatedBy), update src/server/db/schema/auth.ts too
  // (schema.ts is a re-export barrel over the schema/ domain files).
} satisfies Config;
