/**
 * Shared schema building blocks: the prefixed-table factory and the
 * tsvector full-text-search column type.
 */

import { customType, pgTableCreator } from "drizzle-orm/pg-core";

// PostgreSQL full-text search vector column type
export const tsvector = customType<{
  data: string;
  notNull: false;
  default: false;
}>({
  dataType() {
    return "tsvector";
  },
  toDriver(value: string) {
    return value;
  },
  fromDriver(value: unknown): string {
    return String(value);
  },
});

// ─── App table factory (applies "pg-drizzle_" prefix) ────────────────────────
export const createTable = pgTableCreator((name) => `pg-drizzle_${name}`);
