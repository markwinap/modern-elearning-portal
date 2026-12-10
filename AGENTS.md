# T3 Stack + Ant Design — Agent Instructions

## Stack Overview

This is a **full-stack TypeScript** application built with:

- **Next.js 15** (App Router, React 19, Turbopack)
- **tRPC v11** — end-to-end type-safe API (server components + client hooks)
- **Drizzle ORM** — type-safe SQL, schema-first, PostgreSQL
- **better-auth v1.7** — email/password + GitHub OAuth authentication
- **Ant Design 6** — enterprise UI component library
- **TypeScript** (strict mode, no `any`)

## Core Principles — Always Follow

1. **Type safety is non-negotiable.** Never use `any`, `as unknown`, or escape hatches. Propagate types end-to-end.
2. **Server-first rendering.** Server Components are the default. Add `"use client"` only when the component needs browser APIs, event handlers, or React state.
3. **Ant Design requires `"use client"`.** All antd components must be inside Client Components. Never render antd in a Server Component directly.
4. **tRPC v11 in Server Components** — call procedures directly via `await api.router.procedure()`. Use `useQuery`/`useMutation` hooks only in Client Components.
5. **No REST routes** — all data fetching goes through tRPC procedures, not Next.js route handlers (except for better-auth `/api/auth/[...all]` and file uploads).
6. **Drizzle over raw SQL** — always use the Drizzle query builder. The committed migration chain in `drizzle/` (`0000`–`0019`) is in sync with the schema and validated against a fresh database by CI. Use `pnpm db:migrate` to provision a **fresh** database (the production deploy path); use `pnpm db:push` for day-to-day schema iteration on an existing dev DB. After editing the schema (domain files under `src/server/db/schema/`, re-exported by `schema.ts`), run `pnpm db:generate` and commit the migration — a CI job fails on any drift. This project uses **pnpm** — never `npm`/`npx`.
7. **Zod everywhere** — validate all inputs at tRPC procedure boundaries with Zod schemas. Share schemas between client and server. Note: this repo runs **Zod v4** — `z.record(key, value)` two-arg form, `z.flattenError(error.cause)`; legacy APIs like `error.issues` do not exist.

## Project Folder Structure

```text
src/
├── app/                          # Next.js App Router
│   ├── layout.tsx                # Root layout (AntdRegistry + providers)
│   ├── page.tsx                  # Homepage (Server Component)
│   ├── (auth)/                   # Auth route group (login, register, forgot/reset password, verify-email)
│   ├── (dashboard)/              # Protected learner/teacher routes
│   │   ├── layout.tsx            # Session guard layout
│   │   └── {dashboard,courses,teach,learn,my-courses,grades,messages,notifications,search,profile}/
│   ├── (admin)/                  # Admin-only route group
│   ├── _components/              # Route-group-private components (never imported across groups)
│   ├── api/
│   │   ├── auth/[...all]/route.ts  # better-auth handler
│   │   ├── trpc/[trpc]/route.ts
│   │   ├── cron/digest/route.ts    # digest email (requires CRON_SECRET)
│   │   └── upload/.../route.ts     # file uploads
│   ├── badge/ certificate/ offline/ settings/   # public/utility routes
├── components/                   # Shared UI components
│   ├── ui/                       # Primitive wrappers ("use client")
│   └── layout/                   # Layout components (header, sider, mobile nav, offline indicator)
├── hooks/                        # Shared client hooks (useDebounce, useOffline)
├── lib/                          # Shared utilities (a11y, quiz, offline-store, rate-limit-config, …)
├── server/
│   ├── better-auth/
│   │   ├── config.ts             # betterAuth() config
│   │   ├── index.ts              # re-exports auth
│   │   ├── server.ts             # getSession() server helper
│   │   └── client.ts             # authClient (createAuthClient)
│   ├── db/
│   │   ├── index.ts              # Drizzle client (prefers TEST_DATABASE_URL outside production)
│   │   ├── schema.ts             # Schema barrel — re-exports schema/ (split by domain, TECH_DEBT §10)
│   │   └── schema/               # Domain files: auth, catalog, content, learning, grades, communication, gamification, relations
│   ├── lib/                      # Server helpers (rate-limit, search, …)
│   └── api/
│       ├── trpc.ts               # tRPC init + context + procedure/middleware definitions
│       ├── ownership.ts          # Ownership/enrollment assertions (assertOwnerOrAdmin, getOwnedCourse, …)
│       ├── root.ts               # Root router (merges all 29 routers)
│       └── routers/              # Individual tRPC routers (camelCase + `Router` suffix), e.g. courseRouter.ts, quizRouter.ts
├── trpc/
│   ├── server.ts                 # Server-side tRPC caller
│   └── react.tsx                 # Client-side tRPC hooks provider
└── env.js                        # T3 env validation (t3-env-nextjs)
```

Top-level directories outside `src/`:

```text
e2e/                              # Playwright end-to-end tests (see E2E Testing below)
├── auth.setup.ts                 # Signs in teacher/student/admin, saves session state to e2e/.auth/
├── accessibility/                # axe-core checks (public + authenticated pages)
├── admin/                        # Admin-only flows
├── student/                      # Student-only flows
├── mobile/                       # Mobile-viewport flows
└── *.spec.ts                     # Top-level feature specs (catalog, quiz editor, ...)
scripts/                          # One-off maintenance scripts (seed-e2e.ts, migrations)
tests/                            # Vitest unit & integration tests (tests/integration/ uses a real DB)
```

## Code Style

- Use `function` keyword for React components and tRPC routers (not arrow functions at top-level)
- Named exports everywhere — no `export default` except for Next.js special files (`page.tsx`, `layout.tsx`, `route.ts`, `error.tsx`, `loading.tsx`)
- `interface` over `type` for object shapes; `type` for unions and primitives
- Prefer `const` — never use `var`
- All async functions must handle errors. Wrap tRPC procedures in try/catch or use `.catch()`
- Use path aliases: `~/` maps to `src/`

## Naming Conventions

- **Files**: `kebab-case.tsx` for components, `camelCase.ts` for utilities/routers
- **Components**: `PascalCase`
- **tRPC routers**: `camelCase` files with a `Router` suffix (e.g., `courseRouter.ts`, `enrollmentRouter.ts`). Co-locate Zod input schemas at the top of the router file (no `src/lib/validators/` folder)
- **Drizzle tables**: `camelCase` exported symbols; app tables use the `createTable` factory (adds a `pg-drizzle_` prefix) with integer identity PKs; auth tables (`user`, `session`, `account`, `verification`) use `pgTable` with `text` PKs (managed by better-auth)
- **Env vars**: `SCREAMING_SNAKE_CASE`, always validated via `src/env.js`

## Security Rules

- Never expose server-only code to the client. Use `server-only` package for server modules.
- Pick the right procedure for the job (all defined in `src/server/api/trpc.ts`):
  - `publicProcedure` — unauthenticated reads only (rate-limited)
  - `protectedProcedure` — any signed-in user (mutating personal resources: enrollments, quiz attempts, messages)
  - `teacherProcedure` — teacher or admin (course authoring, gradebook)
  - `adminProcedure` — admin only (user management, platform settings)
- Never trust client-provided IDs — always verify ownership in the procedure. Use the shared
  helpers in `src/server/api/ownership.ts` (`assertOwnerOrAdmin`, `getOwnedCourse`,
  `assertActivityOwnership`, `assertEnrolled`) instead of hand-rolling the check.
- Re-check enrollment/ownership at every step of multi-procedure flows (e.g. quiz submit
  re-verifies enrollment, quiz answers mask `correctAnswer` for non-owners).
- Banned users are rejected by all auth middlewares — don't add session checks that bypass them.
- Validate and sanitize all user input with Zod before database operations.
- Use `getSession()` from `~/server/better-auth/server` for session checks in Server Components.
- Rate limits: apply the specialized middlewares (`strictRateLimitMiddleware`,
  `quizAttemptRateLimitMiddleware`, `adminMutationRateLimitMiddleware`) to abuse-prone mutations.

## Verify Before Finishing

Run these after every non-trivial change, in order — do not report done until they pass:

```bash
pnpm typecheck        # tsc --noEmit — must be 0 errors
pnpm lint             # ESLint
pnpm format:check     # Prettier (run format:write if it fails)
pnpm test             # Vitest unit + integration (needs a running Postgres)
```

Run `pnpm test:e2e` (after `pnpm seed:e2e`) when you touched auth, quiz, learning, or
admin flows, and `pnpm build` when you touched routing, RSC boundaries, or config.
`pnpm audit` must stay at 0 known vulnerabilities (see `.github/CONTRIBUTING.md`).

## Project Docs & Skills

- `docs/ARCHITECTURE.md` — stack, request lifecycle, authz model, testing architecture
- `docs/TECH_DEBT.md` — known issues; read before touching DB schema or migrations
- `docs/PENDING_ITEMS.md` — session state and environment gotchas (read first when picking up work)
- `ROLE_PERMISSION_MATRIX.md` — who can do what
- `.agents/skills/` — agent skills: `trpc-router` (adding/extending routers),
  `accessibility` (WCAG 2.2 audits), `bash-defensive-patterns` (shell scripts),
  `typescript-advanced-types` (advanced type patterns)

## E2E Testing (Playwright)

End-to-end tests live in `e2e/` and run with `@playwright/test` against a real
Next.js dev server (auto-started by the `webServer` config on `http://localhost:3000`).
Unit/integration tests use Vitest and live in `tests/` — don't mix the two.

### Running tests

```bash
pnpm test:e2e:install   # one-time: browser binaries + system deps (sudo apt)
pnpm seed:e2e           # one-time per DB: E2E users + quiz fixture data
pnpm db:reset:e2e       # clean spec-created rows (courses/paths/disposable 2FA users)
pnpm test:e2e           # full suite (setup project runs first)
pnpm test:e2e --grep "quiz"          # filter by test name
pnpm test:e2e e2e/accessibility      # run a subset directory
```

### Setup requirements

- **Database**: runs locally in Docker (`postgres:16`, container
  `modern-elearning-portal-postgres`, port 5432). The Drizzle client prefers
  `TEST_DATABASE_URL` over `DATABASE_URL` when set — push the schema to both databases
  (`pnpm db:push`, and once with `DATABASE_URL` overridden to the test URL).
- `E2E_TEACHER_EMAIL`/`E2E_TEACHER_PASSWORD`, `E2E_STUDENT_EMAIL`/`E2E_STUDENT_PASSWORD`,
  `E2E_ADMIN_EMAIL`/`E2E_ADMIN_PASSWORD` must be set in `.env` (see `.env.example`).
  These are read directly by Playwright/seed scripts — they are **not** validated by `src/env.js`.
- `pnpm seed:e2e` creates the three users (roles: teacher/student/admin), an
  "E2E Quiz Course" with a quiz, and writes seeded IDs to `e2e/e2e-fixtures.json`.
  Specs that need fixture data read that file — never hardcode IDs.
- Requires a running PostgreSQL database (`DATABASE_URL`).

### Conventions for writing tests

- **Auth**: never sign in inside individual specs. `e2e/auth.setup.ts` signs in once
  per role and saves storage state to `e2e/.auth/{teacher,student,admin}.json`;
  the Playwright projects (`chromium`, `chromium-student`, `chromium-admin`,
  `mobile-student`) inject the right state automatically. Pick the project that
  matches the role/viewport you're testing.
- **Artifacts are gitignored**: `e2e/.auth/`, `e2e/e2e-fixtures.json`,
  `playwright-report/`, `test-results/` — never commit session cookies or reports.
- **Headless-first**: tests must pass headless on a Linux server (no Xvfb needed).
  Avoid fixed `waitForTimeout` sleeps; use Playwright auto-waiting assertions
  (`expect(page).toHaveURL(...)`, `toBeVisible()`).
- **Ant Design timing**: antd animations/transitions can lag assertions — prefer
  web-first assertions over arbitrary waits.
- **Accessibility**: new user-facing pages should get axe-core coverage in
  `e2e/accessibility/` (uses `@axe-core/playwright`); CI runs these.
- Keep `workers: 1` semantics in mind: tests share one database and must not
  depend on execution order beyond the `setup` project dependency.
