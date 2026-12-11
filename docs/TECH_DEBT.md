# Tech Debt Register

> Items discovered/verified 2026-12-09. Ordered roughly by impact. Each item states the problem,
> why it matters, and the suggested remedy. Cross-references: [ARCHITECTURE.md](ARCHITECTURE.md),
> [PENDING_ITEMS.md](PENDING_ITEMS.md).
>
> **2026-12-10 progress:** §2 (migration re-baseline), §3 (legacy scripts), §4 (`next lint`),
> §5 (test coverage), §7 (digest cron schedule), §8 (antd `Space`), and §15 (CI security gate) are
> **resolved**. §1 is decided (accept-and-document for dev). Remaining open: §6, §9–§14.

## 1. `db:push` churns truncated FK names on every run ⚠️ (dev-only — decided 2026-12-10)

> **Decision (2026-12-10): accept-and-document.** The churn affects only the dev `db:push`
> workflow — it does **not** affect migrations or production (the re-baselined chain in §2 applies
> once and never re-compares). Re-creating ~26 FK constraints per push is harmless on dev/CI
> fresh-DBs. The proper fix (explicit short FK names via `foreignKey({ …, name })` table callbacks)
> is invasive (~26 FKs across `schema.ts`) and is deferred until the churn causes real pain.
> Re-measured 2026-12-10: 26 truncated names, all `>63` chars due to the `pg-drizzle_` prefix.

**Problem.** Auto-generated FK constraint names use the pattern
`<table>_<column>_<reftable>_<refcolumn>_fk`. With the `pg-drizzle_` table prefix many of these
exceed Postgres's 63-char identifier limit, so Postgres truncates them at creation. On the next
`db:push`, drizzle-kit compares the *generated* name against the *truncated* name in the DB, sees
a mismatch, and emits `DROP CONSTRAINT` + re-`ADD CONSTRAINT` for ~30 FKs **every single run**
(also emits harmless `ALTER COLUMN id SET CACHE 1`). It never converges to "No changes detected".

**Why it matters.** Every dev push drops and recreates FK constraints (brief loss of enforcement,
noise in output, slower pushes). The historic `tablesFilter: ["pg-drizzle_*"]` *masked* this by
aborting push earlier — and in doing so broke provisioning of fresh databases entirely (see §2).

**Remedy options** (pick one):
- Give FKs explicit short names via `foreignKey({ columns, foreignColumns, name })` in the table
  callbacks (invasive: ~30 FKs across `schema.ts`).
- Shorten the table prefix (breaking for existing DBs — would require a rename migration).
- Accept the churn for dev and rely on CI's fresh-DB pushes (current de-facto state); at minimum
  document it so nobody "fixes" it by hand.

**Do not** re-add `tablesFilter` — it makes push fail on any database where the auth tables exist
(drizzle-kit catches the error and exits 0, so it fails *silently*).

**Related quirk (2026-12-10):** on a **non-empty** database, `db:push` may also try to re-add
unique constraints that already exist (`badge_assertion_course_user`, `certificate_course_user` —
identical definitions in dev and test) and prompt *"Do you want to truncate … table?"*, which
**fails in non-TTY shells** (`Interactive prompts require a TTY`). Use `--force` (auto-approves
the truncation — acceptable on the test DB, `seed:e2e` recreates the fixtures) or apply the new
migration's SQL by hand via `docker exec … psql` (done for `0019`).

## 2. Migration history exists but lags the schema — ✅ RESOLVED (2026-12-10)

> **Resolved:** re-baselined. `pnpm db:generate` produced a single missing change — migration
> `0018` (`ALTER TABLE "session" ADD COLUMN "impersonated_by" text`), the only column-level drift.
> (The `pg-drizzle_post` table feared here was in fact already dropped inside the chain by `0008`,
> so no drop was needed.) The full chain `0000`–`0018` was validated against a **fresh** database:
> 61 tables, `impersonated_by` present, columns byte-identical to the dev DB. The 0018 journal row
> was inserted into the dev + test DBs (the column already exists there via push), so `db:migrate`
> is now a safe no-op on them and provisions fresh DBs (CI/prod) correctly. A CI **migrations** job
> now applies the chain to a fresh Postgres *and* fails on any `schema.ts` drift. `db:migrate` is
> safe for fresh/production databases; `db:push` remains the dev-iteration tool.
>
> **Follow-up (2026-12-11):** migrations `0019`–`0021` (2FA, announcement scheduling, assignments)
> were committed but applied to the dev/test DBs out-of-band (`db:push` / manual SQL), so their
> journal rows are absent — `drizzle.__drizzle_migrations` stops at `0018` (19 rows) in both.
> `db:migrate` on an existing dev/test DB would therefore re-apply `0019`–`0021` and fail on the
> already-present columns/tables. Fresh DBs (CI/prod) apply the full `0000`–`0021` chain cleanly;
> keep using `db:push` for dev/test iteration.

**Problem (historical).** `drizzle/` contained 18 committed migrations (`0000`–`0017`, latest
2026-09-29) and the dev database had applied all of them, but the project's actual workflow was
`pnpm db:push`, and the two had diverged:

- `schema.ts` is **ahead**: `session.impersonated_by` (added manually 2026-12-09 for
  better-auth 1.7) is in no migration. Provisioning a fresh DB with `db:migrate` alone reproduces
  the `SCHEMA_MISMATCH` crash.
- The migrations are **stale in the other direction too**: `0000` created the legacy scaffold
  table `pg-drizzle_post`, which no longer exists in `schema.ts` (it was dropped outside the
  migration flow — dev DB confirmed without it).
- Table counts happen to match (61 in the `0017` snapshot = 61 declarations in `schema.ts`), so
  the drift is column/table-level, not structural.

**Why it matters.** Production deploys have no trustworthy schema history; `db:migrate` on a
fresh database produces a broken schema, and `db:push` (no history) can't express ordered,
reviewable changes.

**Remedy.** Re-baseline: run `pnpm db:generate` against the current `schema.ts`, **review the
generated SQL carefully** (expect: add `session.impersonated_by`, drop `pg-drizzle_post`, and
possibly FK-name churn — verify nothing destructive beyond those), commit it, then use
`db:migrate` for production and add a CI drift-check job (`db:generate` → fail if it produces a
diff). Until then, treat `db:push` as the source of truth and `db:migrate` as unsafe.

## 3. Legacy one-off scripts with destructive SQL — ✅ RESOLVED (2026-12-10)

> **Resolved:** all five `apply-a*.mjs` scripts deleted (they were dead weight — their schema
> changes live in `schema.ts`/migrations now). `seed-e2e.ts`, `generate-pwa-icons.mjs`, and
> `upload-knowledge.sh` were kept.

**Problem (historical).** `scripts/apply-a9-search-indexes.mjs`, `apply-a10-gamification.mjs`,
`apply-a11-certificates.mjs`, `apply-a14-drip-question-bank.mjs`, `apply-a15-skills-paths.mjs`
are one-time schema patches from the project's early phases. `apply-a10` starts with
`DROP TABLE IF EXISTS … CASCADE` for seven gamification tables. Their schema changes are now part
of `schema.ts`/`db:push`.

**Why it matters.** Running one by accident destroys data; they duplicate schema knowledge that
now lives in `schema.ts`.

**Remedy.** Delete all five `apply-a*.mjs` scripts (they are dead weight). Keep
`seed-e2e.ts`, `generate-pwa-icons.mjs`, `upload-knowledge.sh`.

## 4. `next lint` is deprecated — ✅ RESOLVED (2026-12-10)

> **Resolved:** `lint`/`lint:fix` now run the ESLint CLI (`eslint .` / `eslint . --fix`) against the
> existing flat `eslint.config.js`. The deprecation warning is gone. `eslint .` lints a wider scope
> than `next lint` did (e2e/tests/config files), so the few pre-existing issues it surfaced were
> fixed: `next-env.d.ts` ignored (generated), production-safety drizzle rules disabled for
> `tests/**` (intentional full-table cleanup), unused `beforeAll` imports removed, an `import()`
> type annotation converted to a type import, and `prettier.config.js` given a named export.

**Problem (historical).** The `lint` script ran `next lint`, which prints a deprecation warning in
Next 15.5.x and will be removed in Next 16.

**Remedy.** Migrate to the ESLint CLI per Next's codemod
(`npx @next/codemod@canary next-lint-to-eslint-cli .`), or hand-write an `eslint.config.js`/
flat-config invocation. Update CI and `lint:fix` accordingly.

## 5. Coverage thresholds are decorative; integration coverage is thin — ✅ RESOLVED (2026-12-10)

> **Resolved:** every router that received the 2026-12-09 security fixes now has dedicated
> DB-backed integration tests — this batch added announcement, message, file, wiki, certificate,
> workshop, and gradebook (7 files, 54 tests), plus a search scope-isolation test and the shared
> `tests/integration/caller.ts` helper (55 new tests total; suite now 175). Coverage thresholds
> raised from the decorative 1% to a real gate: **55% statements / 40% branches / 50% functions /
> 55% lines** (measured baseline 61.2 / 46.2 / 56.0 / 62.5 — ~6 points of headroom on each).
> Routers still uncovered (Batch C, 2026-12-11, added enrollment, user-admin, questionBank, and
> notification): audit, category, skill, learningPath, dashboard, section, settings, activity,
> lesson, page, progress (only `markActivity` is exercised, via `gamification.test.ts`), textMedia,
> url — add them router-by-router the same way.

**Problem (historical).** `vitest.config.ts` set all coverage thresholds to **1%** — CI could never fail on
coverage. Only 6 of 29 tRPC routers have integration tests (`authz`, `courseRouter`,
`dashboardSearch`, `gamification`, `quizRouter`, `skills` — plus cross-cutting security/ownership
suites). 23 routers (announcement, certificate, file, gradebook, lesson, message,
notification, page, progress, questionBank, section, settings, textMedia, url, user, wiki,
workshop, activity, audit, category, enrollment, courseSession…) have no DB-backed tests.

**Remedy.** Add integration tests router-by-router using `tests/factories.ts` +
`createCallerFactory`; raise thresholds incrementally (e.g. 1% → 10% → …) so CI starts gating.
Prioritize routers touched by the 2026-12-09 security work (quiz, workshop, wiki, message,
file, gradebook, certificate) beyond the existing `authz.test.ts` coverage.

## 6. In-memory rate limiter — deferred by design (2026-12-10)

> **Decision:** stays in-memory until a multi-instance deployment exists (Redis/Upstash
> swap is a one-interface change when that happens). Single-instance Vercel/serverless
> deployments are the current target; per-instance limits are acceptable there.

**Problem.** `SlidingWindowRateLimiter` stores windows in a process-local `Map`. Multi-instance
deployments (or serverless cold starts) get per-instance limits, and the store resets on restart.

**Remedy.** Back it with Redis/Upstash when deploying multi-instance; the interface
(`check(key, max, window)`) is already isolated for that swap.

## 7. Cron has no internal scheduler — ✅ RESOLVED (2026-12-10)

> **Resolved:** `vercel.json` now declares a Vercel Cron entry (`/api/cron/digest`, daily at
> 13:00 UTC). Vercel injects `Authorization: Bearer $CRON_SECRET` automatically when the project
> has `CRON_SECRET` set — matching the route's check exactly. Daily cadence is sufficient: the
> route's due-user query pre-filters on `lastDigestSentAt <= now() - 1 day`, and weekly-frequency
> users are throttled by the 7-day threshold in `getUsersDueForDigest`. Outside Vercel, an
> external scheduler with the same header is required (documented in README).

## 8. antd deprecation warnings — ✅ RESOLVED (2026-12-10)

> **Resolved:** all 19 `<Space direction="vertical">` occurrences replaced with
> `orientation="vertical"` (antd 6 deprecated `direction`). Verified via typecheck + lint.
> The related `<Alert message>` deprecation (antd 6 → `title`) was fixed 2026-12-10 across the
> 8 remaining occurrences (offline indicator, search/gamification error alerts, auth pages,
> admin gamification panel).

**Problem (historical).** Dev-server logs showed `[antd: Space] direction is deprecated. Please use
orientation instead` (seen on `/search`). Cosmetic now; will break on a future antd major.

**Remedy.** Grep for `<Space direction=` and replace with `orientation=`; re-run the a11y e2e
specs after.

## 9. pnpm 10 ignores build scripts by default

**Problem.** `pnpm install` warns "Ignored build scripts: esbuild". Vitest/Vite currently work
(esbuild's postinstall only fetches platform binaries via optional deps here), but a future
dependency may genuinely need its postinstall.

**Remedy.** If a build breaks, add the package to `pnpm.onlyBuiltDependencies` in `package.json`
(or run `pnpm approve-builds`). Track it rather than pre-emptively approving everything.

## 10. Schema file size — ✅ RESOLVED (2026-12-10)

> **Resolved:** `schema.ts` (~1,900 lines) split into domain files under
> `src/server/db/schema/`: `primitives.ts` (table factory + tsvector), `auth.ts`
> (better-auth tables), `catalog.ts`, `content.ts`, `learning.ts`, `grades.ts`,
> `communication.ts`, `gamification.ts`, and `relations.ts` (all `relations()`
> config, so domain files stay free of cross-imports except lazy FK callbacks).
> `schema.ts` remains as a re-export barrel, so every consumer import and
> `drizzle.config.ts` are unchanged. `pnpm db:generate` reports no drift;
> typecheck/lint/175 tests green.

**Problem (historical).** `src/server/db/schema.ts` is ~1,900 lines / 64 declarations. It works, but it is the
single most-edited file and a merge-conflict magnet.

**Remedy (historical, optional).** Split into `schema/auth.ts`, `schema/catalog.ts`, `schema/content.ts`, …
re-exported from `schema.ts`. Only do this with a green test suite; Drizzle relations span files
and imports must be careful.

## 11. Dev-server fragility during installs

**Problem.** `pnpm install` replacing `node_modules` under a running Turbopack dev server causes
`TurbopackInternalError: Next.js package not found` (observed 2026-12-09 during the upgrade).
Also, `pkill -f "next dev"` matches the invoking shell and kills the session (exit 143).

**Remedy.** Stop the dev server before installs; let Playwright's `webServer` auto-start it
(`reuseExistingServer: !CI`). Never `pkill -f "next dev"` — kill by PID from `lsof -i :3000`.

## 12. better-auth upgrades can add schema fields

**Problem.** better-auth 1.7 added `session.impersonatedBy`; the Drizzle adapter validates the
schema at runtime and the app crashed with `SCHEMA_MISMATCH` until the column was added to both
`schema.ts` and the DB (done 2026-12-09).

**Remedy.** After any better-auth upgrade: check its changelog/schema, update `schema.ts`, run
`pnpm db:push`, and re-run e2e (auth setup exercises the adapter). The same applies to any
dependency that ships Drizzle schemas.

## 13. DRM_PLAN.md is aspirational — ✅ RESOLVED (2026-12-10)

> **Resolved:** `DRM_PLAN.md` now opens with a status banner: aspirational proposal, not
> implemented, current behavior documented (JSON-served quizzes, server-side answer masking).

**Problem (historical).** `DRM_PLAN.md` describes server-side video rendering + DRM
(Remotion/HLS/Widevine). Nothing is implemented; quiz content is served as JSON to the client
(answers are masked server-side, but the questions themselves are visible in DevTools).

**Remedy (historical).** Treat as a future feature proposal, not current architecture. See
[MISSING_FEATURES.md](MISSING_FEATURES.md).

## 14. Shared dev DB accumulates e2e artifacts — ✅ RESOLVED (2026-12-10)

> **Resolved:** `pnpm db:reset:e2e` (`scripts/reset-e2e-db.ts`) deletes
> marker-matched rows only: courses created by `teacher-course-nav.spec.ts`
> (slug prefix `e2e-created-course-`, children cascade), learning paths from
> `admin/learning-paths.spec.ts`, and disposable `e2e-2fa-…@example.com`
> accounts from `two-factor.spec.ts`. Seeded fixtures (the two E2E courses,
> category, shared users, `e2e/e2e-fixtures.json`) are never touched, so no
> re-seed is needed after a reset.

**Problem (historical).** E2E runs against the shared dev database; the
course-create spec creates a course per run (id 76 observed), and learning-path
specs can leave orphan rows. The DB is never reset between runs. Crashed runs
also leave orphaned 2FA accounts (3 observed on 2026-12-10).

**Remedy (historical).** Acceptable for a test repo, but be aware fixture IDs
(`e2e/e2e-fixtures.json`) always point at the *seeded* course (id 1). If you
reset the dev DB, re-run `pnpm seed:e2e`.

## 15. No CI security gate — ✅ RESOLVED (2026-12-10)

> **Resolved:** CI now has an **audit** job (`pnpm audit --audit-level=moderate`) and
> `.github/dependabot.yml` (npm ecosystem — Dependabot auto-detects `pnpm-lock.yaml` — plus
> github-actions, weekly, with minor/patch grouped). The 105→0 audit result can no longer regress
> silently.

**Problem (historical).** CI did not run `pnpm audit` or Dependabot; the vulnerability debt that
was cleared on 2026-12-09 (105 → 0) could silently regress with any dependency addition.

**Remedy.** Add an `audit` CI job (`pnpm audit --audit-level=moderate`) and/or
`.github/dependabot.yml` for the pnpm ecosystem.

## 16. antd Calendar header controls are unlabeled — ✅ RESOLVED (2026-12-11)

The built-in year/month `<Select>`s in antd Calendar's header render no
`<label>`, `aria-label`, or placeholder — axe flagged both as `label`
(critical) on `/calendar`. antd exposes no prop to label them (the inputs
are internal to `CalendarHeader`). **Fix applied:** the calendar page now
passes a custom `headerRender` (`src/app/(dashboard)/calendar/
_components/calendar-view.tsx`) rendering its own labeled controls —
previous/next month buttons (`aria-label`), a Today button, and month/year
`Select`s with `aria-label`s. The default header's date/month/year mode
radios are dropped (the calendar is date-only). The a11y spec's exclusions
for the built-in selects are removed, so the whole `/calendar` page is
audited with no exclusions; `e2e/student/calendar.spec.ts` drives the new
Month combobox instead of the built-in select.

## 17. Question-bank numeric answers coerce through jsonb — ✅ RESOLVED (2026-12-11)

A purely numeric answer string (e.g. `"4"`) is stored as the JSON *number* `4`
by the jsonb column (drizzle/postgres.js parameter coercion), so reads still
return `4` (number) instead of `"4"` (string) — the storage layer is left
as-is on purpose (no data migration). Both observed consequences are handled
at the consumers instead:

- **Export:** `questionBank.export` stringifies JSON scalars
  (`answerToExportText` in `questionBankRouter.ts`), so numeric answers
  export as `"4"` / `{=4}` instead of `""`.
- **Grading:** `normalizeForGrading` in `src/lib/quiz.ts` coerces numeric
  scalars to strings (top-level, inside arrays, and inside matching records),
  so a student's `"4"` submission grades equal to a stored `4`.
- **UI:** consumers already tolerate numeric scalars (`quiz-taker` falls back
  to `JSON.stringify` for non-string/array answers).

Regression tests: `tests/integration/questionBankRouter.test.ts` (numeric
CSV/GIFT export) and `tests/integration/quizRouter.test.ts` (numeric short
answer grading). Remaining nuance: raw reads (e.g. `questionBank.list`) still
return JSON numbers for numeric answers — code comparing `correctAnswer`
against strings must coerce, which grading and export now do.