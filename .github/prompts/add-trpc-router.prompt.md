---
description: "Scaffold a complete tRPC router with CRUD operations, Drizzle schema, Zod validators, and register it in root.ts"
---

Create a complete tRPC feature module for: **[FEATURE_NAME]**

Follow these steps in order:

## Step 1 — Drizzle Schema

Add the table definition to the matching domain file under `src/server/db/schema/`
(`auth.ts`, `catalog.ts`, `content.ts`, `learning.ts`, `grades.ts`, `communication.ts`,
`gamification.ts`) using the `createTable` factory (applies the `pg-drizzle_` prefix).
`schema.ts` is a re-export barrel — consumers and drizzle-kit pick new tables up
automatically, so don't edit the barrel:

- Integer identity primary key: `d.integer().primaryKey().generatedByDefaultAsIdentity()`
- Appropriate columns with correct pg types and constraints
- `createdAt` and `updatedAt` timestamps
- Foreign keys with `onDelete: "cascade"` where appropriate (FKs to `user` are `varchar`/`text`)
- Indexes on frequently queried columns (foreign keys, status, slug)
- Export `$inferSelect` and `$inferInsert` types

## Step 2 — Zod Input Schemas (co-located)

Define Zod schemas at the **top of the router file** (this project has no `src/lib/validators/` folder):

- `create[Feature]Schema` — input validation for create mutations
- `update[Feature]Schema` — partial of create schema + `id: z.number().int()`
- `[feature]FilterSchema` — for list/search queries with pagination

## Step 3 — tRPC Router

Create `src/server/api/routers/[feature]Router.ts` with:

- `getAll` — publicProcedure or protectedProcedure, returns paginated list
- `getById` — publicProcedure with `z.number().int()` input, throws NOT_FOUND if missing
- `create` — `teacherProcedure` (or `protectedProcedure` for personal resources), validates with Zod, returns created record
- `update` — authenticated procedure, verifies ownership, partial update
- `delete` — authenticated procedure, verifies ownership before deleting

Authorization rules (all enforced in `src/server/api/trpc.ts` and `src/server/api/ownership.ts`):

- Use `teacherProcedure` for course-authoring mutations, `adminProcedure` for admin-only ones; default to `protectedProcedure` for signed-in users acting on their own resources
- Verify ownership with the shared helpers (`assertOwnerOrAdmin`, `getOwnedCourse`, `getOwnedActivity`, enrollment checks) — never hand-roll the check or trust client-provided IDs

## Step 4 — Register Router

Add to `src/server/api/root.ts`:

```typescript
import { [feature]Router } from "./routers/[feature]Router";
// Add to appRouter:
[feature]: [feature]Router,
```

## Step 5 — Apply Schema

After editing `schema.ts`, run `pnpm db:generate` and commit the migration (`drizzle/`) — the
chain is in sync with `schema.ts` and CI fails on drift. For an existing dev DB, iterate with
`pnpm db:push`; if `TEST_DATABASE_URL` is set, also run `DATABASE_URL=<test-url> pnpm db:push`.
`pnpm db:migrate` provisions a fresh database (production path).

## Step 6 — Verify

```bash
pnpm typecheck          # 0 errors
pnpm lint && pnpm format:check
pnpm test               # add an integration test in tests/integration/ using tests/factories.ts
                        # for any security-relevant mutation (follow tests/integration/authz.test.ts)
```
