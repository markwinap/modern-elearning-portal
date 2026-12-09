import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { env } from "~/env";
import * as schema from "./schema";

/**
 * Cache the database connection in development. This avoids creating a new connection on every HMR
 * update.
 */
const globalForDb = globalThis as typeof globalThis & {
  conn?: postgres.Sql;
};

/**
 * TEST_DATABASE_URL is only honored outside production — a stray test URL in
 * a production deploy must never silently redirect the app to another database.
 */
const databaseUrl =
  env.NODE_ENV === "production"
    ? env.DATABASE_URL
    : (env.TEST_DATABASE_URL ?? env.DATABASE_URL);
const conn = globalForDb.conn ?? postgres(databaseUrl);
if (env.NODE_ENV !== "production") globalForDb.conn = conn;

export const db = drizzle(conn, { schema });
