# Architecture — Deep Analysis

> Last updated: 2026-12-11 (post Batch A–C remediation: security gating, XSS sanitization,
> integration coverage; migration range corrected to `0000`–`0021`).
> Companion docs: [TECH_DEBT.md](TECH_DEBT.md), [MISSING_FEATURES.md](MISSING_FEATURES.md),
> [SUGGESTIONS.md](SUGGESTIONS.md), [USER_FLOWS.md](USER_FLOWS.md), [PENDING_ITEMS.md](PENDING_ITEMS.md).
> Conventions for agents live in [`AGENTS.md`](../AGENTS.md); the role permission matrix lives in
> [`ROLE_PERMISSION_MATRIX.md`](../ROLE_PERMISSION_MATRIX.md).

## 1. Stack (current, verified 2026-12-09)

| Layer | Technology | Version |
| --- | --- | --- |
| Framework | Next.js (App Router, React 19, Turbopack) | 15.5.29 |
| API | tRPC | 11.36.8 |
| Database | Drizzle ORM / drizzle-kit | 0.45.4 / 0.31.11 |
| Auth | better-auth (email/password + GitHub OAuth, admin plugin) | 1.7.30 |
| Validation | zod | 4.6.7 |
| UI | Ant Design | 6.x |
| Language | TypeScript (strict, `noUncheckedIndexedAccess`-era config) | 5.8.x |
| Unit/integration | Vitest + jsdom | 4.1.12 |
| E2E | Playwright | 1.62.x |
| Package manager | pnpm | 10.22.0 |

`pnpm audit` currently reports **0 known vulnerabilities**. The dependency tree is kept clean via
direct upgrades plus a `pnpm.overrides` block in `package.json` (see §7 for why overrides exist).

## 2. Request lifecycle

Every API call flows through one pipeline. Understanding it is the key to working in this repo.

```
Browser / Server Component
        │
        ▼
/api/trpc/[trpc]  ── or ──  await api.router.procedure()  (SSR, trpc/server.ts)
        │
        ▼
tRPC middleware chain (src/server/api/trpc.ts):
  1. timingMiddleware          — logs duration, adds x-trpc-… headers
  2. rate-limit middleware     — sliding window (src/server/lib/rate-limit.ts),
                                 keyed by user id (authed) or client IP (anon)
  3. authMiddleware / requireTeacher / requireAdmin
                               — getSession() via better-auth; ALSO rejects banned users
                                 (admin plugin `banned`/`banExpires` fields)
  4. procedure-level Zod input — every router co-locates its input schema at the top of the file
        │
        ▼
Procedure body:
  - ownership checks via src/server/api/ownership.ts helpers
      getOwnedCourse() / getActivityCourse() / assertActivityOwnership()
      assertEnrolled() / assertActivityAccess()
  - Drizzle query builder only (no raw SQL except deliberate FTS/index scripts)
  - writes to audit log where security-relevant (src/server/lib/audit.ts)
        │
        ▼
PostgreSQL (src/server/db — prefers TEST_DATABASE_URL outside production)
```

Middleware order per procedure type:

- `publicProcedure`: timing + public rate limit (60 req/min).
- `protectedProcedure`: timing + auth + protected rate limit (120 req/min).
- `teacherProcedure`: timing + teacher/admin role check + protected rate limit.
- `adminProcedure`: timing + admin role check + admin mutation rate limit (30 req/min).

All three role middlewares reject **banned** users before the procedure runs.

## 3. Authorization model

Three layers, all server-side (navigation is never a boundary):

1. **Role middleware** (`protectedProcedure` / `teacherProcedure` / `adminProcedure`).
   Roles: `student` < `teacher` < `admin` (enum `user_role` on the better-auth `user` table).
   Admins are accepted by teacher procedures.
2. **Resource ownership** (`src/server/api/ownership.ts`):
   - `getOwnedCourse(courseId, user, isAdmin)` — throws `FORBIDDEN` unless the caller is the
     assigned teacher or an admin.
   - `getActivityCourse(activityId, …)` — resolves an activity to its course and applies the
     ownership rule (the common footgun: an activity id from course A must not authorize writes
     in course B).
   - `assertEnrolled(activityId/courseId, userId)` — active enrollment required for learning
     actions; teachers/admins bypass.
   - `assertActivityAccess(...)` — enrollment **plus** release-rule evaluation for drip content.
3. **Field-level masking**: `quizRouter.listQuestions` returns full rows (including
   `correctAnswer`) to the course owner/admin; everyone else receives `correctAnswer: null`
   (the field is kept, not omitted, so frontend union types stay consistent).

Search is scoped the same way: `searchRouter` accepts a `scope: { userId, isAdmin }` and restricts
discussion/wiki branches to the caller's own content unless they are an admin.

## 4. Authentication

- **better-auth 1.7** with the Drizzle adapter (`better-auth/adapters/drizzle`) and the **admin
  plugin** (role, banned, banReason, banExpires on `user`; `session.impersonatedBy` added during
  the 1.7 upgrade — see TECH_DEBT for the schema-sync lesson).
- Config: `src/server/better-auth/config.ts`; server helper `getSession()` in
  `src/server/better-auth/server.ts`; client in `src/server/better-auth/client.ts`.
- Route handlers: `/api/auth/[...all]` (the only REST-ish surface besides uploads).
- Email/password + optional GitHub OAuth; email verification page exists
  (`/(auth)/verify-email`); Resend powers transactional email (`RESEND_API_KEY`).
- **Two-factor auth** (better-auth `twoFactor` plugin): any user can enable/disable 2FA from the
  profile page (`profile/_components/two-factor-section.tsx`); backup codes live in `two_factor`.
- **Admin impersonation** (better-auth `admin` plugin): admins can impersonate a user — the session
  carries `impersonatedBy`, the swap/stop is audit-logged, and other admins cannot be impersonated.
- Route-group guards: `(dashboard)/layout.tsx` requires a session; `(admin)/layout.tsx` requires
  the admin role. Both use `getSession()` server-side.

## 5. Data layer

- **Schema split by domain** under `src/server/db/schema/` — `primitives.ts` (table factory +
  tsvector), `auth.ts`, `catalog.ts`, `content.ts`, `learning.ts`, `grades.ts`,
  `communication.ts`, `gamification.ts`, and `relations.ts` (all `relations()` config, so domain
  files stay free of cross-imports). `src/server/db/schema.ts` is a re-export barrel, so consumers
  keep importing `~/server/db/schema` and `drizzle.config.ts` is unchanged (TECH_DEBT §10).
- App tables use the `createTable` factory → `pg-drizzle_` prefix, integer identity PKs.
- Auth tables (`user`, `session`, `account`, `verification`, `two_factor`) use bare `pgTable` with
  text PKs — declared in `schema/auth.ts` and **managed by `pnpm db:push`** (the historic
  `tablesFilter` that excluded them was removed 2026-12-09; see TECH_DEBT §1).
- Enums: `user_role`, `activity_type` (9 types — assignment added in migration `0021`),
  `course_status`, `course_location_type`,
  `enrollment_status`, `enrollment_role`, plus release-rule and gamification enums.
- Client: `src/server/db/index.ts` — prefers `TEST_DATABASE_URL` over `DATABASE_URL` **outside
  production only** (guard added during hardening so a prod deploy can never hit the test DB).
- Migrations: `drizzle/` holds 22 committed migrations (`0000`–`0021`), in sync with the schema and
  validated against a **fresh** database by CI; `db:migrate` is the fresh/production deploy path.
  **Gotcha:** the dev/test DBs' `drizzle.__drizzle_migrations` journal stops at `0018` —
  migrations `0019`–`0021` (2FA, announcement scheduling, assignments) were applied via
  `db:push`/by hand, so `db:migrate` on an existing dev/test DB would re-apply them and fail.
  Use `db:push` for dev/test iteration (TECH_DEBT §2).

### Domain map (top-level entities)

- **Catalog**: `categories` (self-referencing tree) → `courses` (slug, status, location, schedule,
  enrollment mode + access key) → `course_sessions`.
- **Content**: `course_sections` → `activities` (type-discriminated) → per-type payload tables
  (`quizzes`+`quiz_questions`+`quiz_attempts`+`quiz_answers`, `lessons` node graphs, `pages`,
  `text_media_blocks`, `urls`, `wiki_pages`+`wiki_revisions`, `workshops`+`workshop_rubrics`+
  `workshop_submissions`+`workshop_assessments`, `files`).
- **Release control**: `activity_release_rules` / `section_release_rules` (date, enrollment
  offset, prerequisite activity/score, manual).
- **Learning state**: `enrollments`, `activity_progress`, `course_progress`, `grades` +
  `grade_categories`, `quiz_attempts`.
- **People**: auth `user`; `messages` threads; `notifications`; `announcements`; `discussions`.
- **Achievement**: `certificate_templates` → `certificates` (serial, SVG, expiry, revoke) →
  `badge_assertions` (Open Badges 2.0); gamification: `points_ledger`, `user_level`, `user_streak`,
  `badge_definition`, `badge_assertion`, `leaderboard_snapshot`, `gamification_config`.
- **Skills/paths**: `skills`, `skill_categories`, course/activity↔skill mappings,
  `learning_paths` + `path_courses` + `path_enrollments` + `path_skill_targets`.
- **Reuse**: `question_bank_entries` + `question_tags` + `question_bank_entry_tag` (CSV/GIFT
  import, randomized draws, item analysis).
- **Ops**: `audit_log`, `email_log`.

## 6. Frontend rendering model

- Server Components by default; `"use client"` only where needed (antd components, hooks,
  handlers). antd **must never render in a Server Component** — all antd usage sits behind client
  wrappers in `src/components/ui/`.
- SSR data access goes through `src/trpc/server.ts` (`await api.x.y()`); client components use
  `useQuery`/`useMutation` from `src/trpc/react.tsx`.
- Theme: `src/components/theme/theme-provider.tsx` (light/dark). Light-mode `colorError` is
  overridden to `#CF1322` to pass WCAG AA contrast (antd default `#ff4d4f` fails at 3.26:1).
- PWA: custom service worker (`public/sw.js`), IndexedDB offline store
  (`src/lib/offline-store.ts`), mobile bottom nav; SW disabled in dev.
- Search palette: `Ctrl/Cmd+K` in the app header.

## 7. Dependency policy

- **pnpm only** (`package-lock.json` was deleted 2026-12-09). Never `npm`/`npx`.
- `pnpm.overrides` in `package.json` pins vulnerable transitives that direct upgrades can't reach:
  `postcss`, `sharp`, `js-yaml`, `nanoid`, `source-map-js`, `zod ^4.6.7`, `vite 8.4.2`,
  `@typescript-eslint/* ^8.75.0`, `minimatch>brace-expansion ^1.1.22`,
  `@vercel/blob>undici ^6.29.2`.
- **vite is an explicit devDependency** — pnpm does not apply overrides to auto-installed *peer*
  deps, so `@vitejs/plugin-react`/`vitest` would otherwise keep a vulnerable vite 8.1.5.
- `zod` must stay ≥4.6.6 (better-auth 1.7 requirement + advisory boundary). Zod v4 API notes:
  `z.record(keySchema, valueSchema)` (two args) and `z.flattenError(error.cause)` — used in
  `src/lib/quiz.ts`, `src/lib/activity-content.ts`, `learningPathRouter.ts`, `workshopRouter.ts`,
  `trpc.ts`.
- Upgrades intentionally stay on majors: next 15.5.x (not 16), vitest 4.x (not 5), eslint 9.x.

## 8. Infrastructure hardening (added 2026-12-09)

- **Rate limiting** (`src/server/lib/rate-limit.ts` + `src/lib/rate-limit-config.ts`): sliding
  window, in-memory store with eviction past 10k keys. Client IP honors `X-Forwarded-For`/
  `X-Real-IP` only when `TRUST_PROXY=true` (auto-detected on Vercel); untrusted → shared
  `ip:unknown` bucket. Limits: public 60/min, protected 120/min, strict 10/min, quizAttempt
  20/min, adminMutation 30/min.
- **Cron** (`/api/cron/digest`): requires `CRON_SECRET` in **every** environment (fails closed,
  500 when unset). Scheduled by `vercel.json` (Vercel Cron, daily 13:00 UTC — Vercel injects the
  `Bearer $CRON_SECRET` header); off-Vercel deployments need an external scheduler.
- **Uploads** (`/api/upload/cover-image`): 5 MB cap, generic error messages, Vercel Blob.
- **Audit log**: security-relevant mutations write to `audit_log` (`src/server/lib/audit.ts`),
  surfaced in `/admin/security` via `auditRouter`.
- **Env validation**: `src/env.js` (t3-env) validates everything except `E2E_*` (read directly by
  Playwright/seed) and `TRUST_PROXY` (read from `process.env` in the rate limiter).

## 9. Testing architecture

| Tier | Location | Runner | Scope |
| --- | --- | --- | --- |
| Unit | `tests/*.test.ts`, `tests/unit/`, `tests/components/` | Vitest + jsdom | Pure logic (quiz scoring, grade utils, email, insight utils, a11y helpers) |
| Integration | `tests/integration/*.test.ts` | Vitest + real Postgres (`TEST_DATABASE_URL`) | tRPC callers via `createCallerFactory`; factories in `tests/factories.ts` |
| Authorization | `tests/integration/authz.test.ts`, `tests/security.test.ts`, `tests/trpc-ownership.test.ts` | Vitest | Ownership/enrollment/masking rules |
| E2E | `e2e/**` | Playwright | Full-stack browser flows, 4 projects (see below) |

Playwright projects (`playwright.config.ts`):

- `setup` — `auth.setup.ts` signs in teacher/student/admin once, saves storage state to
  `e2e/.auth/*.json` (gitignored).
- `chromium` (teacher session) — everything except `student/`, `mobile/`, `admin/` dirs
  (`testIgnore` prevents admin specs running under the teacher session).
- `chromium-student`, `chromium-admin`, `mobile-student` (375×667) — role/viewport-specific.

Key e2e gotchas (hit during this repo's history — read before writing specs):

- Anonymous contexts must pass `storageState: { cookies: [], origins: [] }` explicitly;
  `browser.newContext()` otherwise inherits the project storage state.
- SSR headings are visible pre-hydration — wait for client-side tRPC data before clicking
  (learning-paths hydration race, fixed 2026-12-09).
- antd animations lag assertions; prefer web-first assertions, no `waitForTimeout`.
- Specs read seeded IDs from `e2e/e2e-fixtures.json` (never hardcode); `pnpm seed:e2e` regenerates.

## 10. CI

`.github/workflows/ci.yml` — jobs: `lint` (eslint + prettier), `typecheck`, `test`
(vitest + coverage, postgres service), `e2e` (postgres service → `db:push` → `seed:e2e` →
playwright), `build`. Both DB-backed jobs point `DATABASE_URL` **and** `TEST_DATABASE_URL` at the
service's test database so drizzle-kit and the app agree. `db:push` alone provisions the fresh
database (auth tables included) since the `tablesFilter` removal.