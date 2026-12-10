/**
 * Database schema barrel.
 *
 * The schema is split by domain under `schema/` (TECH_DEBT §10) — auth tables,
 * catalog, content, learning state, grades, communication, gamification — with
 * all `relations()` config in `schema/relations.ts`. This file re-exports
 * everything so consumers keep importing `~/server/db/schema` and
 * drizzle.config.ts keeps pointing here. Add new tables to the matching
 * domain file, not to this barrel.
 */

export * from "./schema/primitives";
export * from "./schema/auth";
export * from "./schema/catalog";
export * from "./schema/content";
export * from "./schema/learning";
export * from "./schema/grades";
export * from "./schema/communication";
export * from "./schema/gamification";
export * from "./schema/relations";
