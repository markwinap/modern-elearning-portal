---
name: trpc-router
description: Add or extend a tRPC router in this T3 Stack + Drizzle + better-auth project. Use when creating a new API feature, adding procedures to an existing router, wiring schema changes, or writing router integration tests.
metadata:
  author: modern-elearning-portal
  version: "1.0"
---

# tRPC Router Workflow (this repo)

Every API surface in this project is a tRPC procedure. There are no REST routes (except
better-auth and file uploads) and no raw SQL. Follow this workflow end-to-end; skip nothing.

## 0. Before you start

- Read `AGENTS.md` (conventions) and, if schema changes are involved, `docs/TECH_DEBT.md` §1–2.
- Find an existing router that does something similar — match its shape:
  `ls src/server/api/routers/` (29 routers: course, quiz, gradebook, workshop, …).
- This repo runs **Zod v4**: `z.record(key, value)` takes two args, errors flatten via
  `z.flattenError(error.cause)`, and legacy APIs (`error.issues`, `zod-error` helpers) don't exist.

## 1. Schema (if the feature needs new tables/columns)

Edit `src/server/db/schema.ts` (single source of truth, ~1,900 lines):

- App tables: `createTable` factory (adds the `pg-drizzle_` prefix), integer identity PK:
  `d.integer().primaryKey().generatedByDefaultAsIdentity()`
- Auth tables (`user`, `session`, `account`, `verification`) are better-auth-managed — don't touch.
- FKs to app tables are `integer`; FKs to `user` are `text`. Index every FK, status column, and slug.
- Export `$inferSelect` / `$inferInsert` types for each new table.

After editing `schema.ts`, run **`pnpm db:generate`** and commit the migration — the chain in
`drizzle/` (`0000`–`0018`) is in sync with `schema.ts` and CI fails on any drift. `pnpm db:migrate`
applies the chain (the fresh-DB / production path); `pnpm db:push` is the dev-iteration tool for an
existing dev DB. If `TEST_DATABASE_URL` is set, keep both databases in sync: push both with
`pnpm db:push` / `DATABASE_URL=<test-url> pnpm db:push`.

Watch for: every `db:push` drops/recreates ~30 FKs due to truncated constraint names
(`docs/TECH_DEBT.md` §1) — expected noise, not a bug you introduced. Never re-add `tablesFilter`.

## 2. Router file

Create/extend `src/server/api/routers/[feature]Router.ts` (`camelCase` + `Router` suffix):

- **Co-locate Zod input schemas at the top** of the file (no `src/lib/validators/` folder):
  `create[Feature]Schema`, `update[Feature]Schema` (partial + `id: z.number().int()`),
  `[feature]FilterSchema` for lists.
- Use `createTRPCRouter` from `~/server/api/trpc`.
- Pick the procedure by who may act (all exported from `~/server/api/trpc`):

  | Procedure | Who | Use for |
  | --- | --- | --- |
  | `publicProcedure` | anyone | public reads only (catalog, published courses) |
  | `protectedProcedure` | signed-in user | own resources: enrollments, quiz attempts, messages |
  | `teacherProcedure` | teacher or admin | course authoring, sections, gradebook |
  | `adminProcedure` | admin only | user management, platform settings |

- Mutations must never trust client-provided IDs. Use the shared ownership helpers
  (`src/server/api/ownership.ts`) instead of hand-rolled checks:
  - `assertOwnerOrAdmin(ctx, ownerId)` — pure check, throws FORBIDDEN
  - `getOwnedCourse(db, ctx, courseId)` — resolves course + asserts teacher/admin
  - `getActivityCourse`, `assertActivityOwnership` — activity → owning course chain
  - `assertEnrolled(db, ctx, ...)` — student enrollment re-check (use in quiz submit flows)
  - `assertActivityAccess` — visibility + release rules for learner-facing content
- Multi-step flows re-check at each step (e.g. quiz submit re-verifies enrollment;
  correct answers are masked for non-owners).
- Abuse-prone mutations: compose `strictRateLimitMiddleware`, `quizAttemptRateLimitMiddleware`,
  or `adminMutationRateLimitMiddleware`.
- Throw typed `TRPCError`s (`NOT_FOUND`, `FORBIDDEN`, `BAD_REQUEST`, `CONFLICT`) rather than
  returning error objects.
- Use `function`-style routers and named exports; `interface` over `type` for shapes; `~/` alias.

## 3. Register

Add to `src/server/api/root.ts`: import the router and add `[feature]: [feature]Router`
to `appRouter`. Unregistered routers are invisible to clients — a classic silent failure.

## 4. Client usage

- **Server Components**: call directly — `const data = await api.course.list({ ... })`
  (via `~/trpc/server`). No hooks, no `"use client"`.
- **Client Components** (`"use client"` required for antd anyway): `api.useQuery(...)` /
  `api.useMutation(...)` from `~/trpc/react`. Never call procedures with hooks in RSCs.
- Mutations that change server data should invalidate related queries.

## 5. Tests (required for security-relevant mutations)

Integration tests live in `tests/integration/[feature]Router.test.ts` (Vitest, real DB):

- `// @vitest-environment node` at the top.
- Build a caller with `createCallerFactory(appRouter)`; pass `db` + a session from
  `createTestSession(...)` (`tests/helpers.ts`) or `session: null` for public procedures.
- Create rows with `tests/factories.ts` (`createTestUser`, `createTestCourse`,
  `createTestSection`, `createTestActivity`, `getOrCreateTestCategory`); track created IDs
  and clean up in `afterAll` (`deleteTestCourses`, `deleteTestUsers`).
- Mirror the patterns in `tests/integration/authz.test.ts`: unauthorized → 401/403,
  wrong-owner → FORBIDDEN, happy path → expected shape.
- Pure logic (no DB) goes in `tests/*.test.ts` unit files instead.

## 6. Verify before done

```bash
pnpm typecheck          # 0 errors — tRPC types flow end-to-end
pnpm lint && pnpm format:check
pnpm test               # unit + integration (needs running Postgres)
pnpm test:e2e           # if auth/quiz/learning/admin flows changed (pnpm seed:e2e first)
```

## Common pitfalls

1. Registering the router but forgetting it in `root.ts` → client gets "No procedure found".
2. Using `protectedProcedure` where `teacherProcedure`/`adminProcedure` belongs (or vice versa).
3. Hand-rolling ownership checks instead of `ownership.ts` helpers.
4. Zod v3 idioms in a v4 repo (`z.record()` one-arg, `error.issues`).
5. Editing `schema.ts` without `pnpm db:generate` + committing the migration — CI fails on drift.
6. antd components in Server Components — antd requires `"use client"`.
7. Returning `correctAnswer`/internal fields from learner-facing queries — mask server-side.