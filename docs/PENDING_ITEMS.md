# Pending Items & Session State

> **Read this first.** Tracks what was done in the 2026-12-09 work session, what is verified,
> and what remains open. Other docs: [ARCHITECTURE.md](ARCHITECTURE.md),
> [TECH_DEBT.md](TECH_DEBT.md), [MISSING_FEATURES.md](MISSING_FEATURES.md),
> [SUGGESTIONS.md](SUGGESTIONS.md), [USER_FLOWS.md](USER_FLOWS.md).

## 1. Working-tree state

The **2026-12-09** security/deps/CI/docs work is **committed and pushed** (`main`, through
`7383865`; CI all-green). The **2026-12-10** tech-debt work is **committed on `main`** in
logical commits (see `git log`), grouped as:

| Group | Files |
| --- | --- |
| Migration re-baseline | `drizzle/0018_groovy_screwball.sql`, `drizzle/meta/0018_snapshot.json`, `drizzle/meta/_journal.json` |
| CI security gate + drift-check | `.github/workflows/ci.yml` (audit + migrations jobs), `.github/dependabot.yml` (new) |
| Legacy scripts removed | deleted `scripts/apply-a{9,10,11,14,15}*.mjs` |
| antd deprecation | 12 files: `<Space direction="vertical">` → `orientation="vertical"` |
| Lint off `next lint` | `package.json` (`eslint .`), `eslint.config.js` (ignore `next-env.d.ts`, drizzle rules off for `tests/**`), `prettier.config.js`, `e2e/security.spec.ts`, 3 test files (unused `beforeAll`) |
| Docs | `docs/TECH_DEBT.md`, `docs/SUGGESTIONS.md`, `docs/PENDING_ITEMS.md`, `README.md`, `AGENTS.md` |

Later 2026-12-10 batches (also committed, unpushed): router integration tests (7 files, 55 tests,
`tests/integration/caller.ts`), coverage thresholds 55/40/50/55, `e2e/security-flows.spec.ts` +
`seed-e2e.ts` access-key/student fixtures, ESLint ignores for generated output, the `vercel.json`
digest cron, admin impersonation + audit logging (SUGGESTIONS #11), and opt-in TOTP 2FA
(SUGGESTIONS #12 — plugin wiring, migration `0019`, profile UI, login challenge,
`e2e/two-factor.spec.ts`, seed reset). Suite state: **175/175** unit+integration, **49/49** e2e.

The 2026-12-09 change groups (now committed) are summarized in git history; the representative
files were: `src/server/api/ownership.ts` (new), touched routers, `src/server/api/trpc.ts`,
rate-limit/search libs, `src/server/db/index.ts`, cron/upload routes, `.env.example`, the new
test/e2e specs, dependency upgrades, and the `docs/` set.

`.opencode/index/` (agent code-index cache) is now gitignored; `.opencode/config.json` is clean
(no pending changes). Nothing to clean here.

## 2. Verified state (baseline for "is it green?")

As of 2026-12-09 (post-upgrade, post-format):

| Check | Result |
| --- | --- |
| `pnpm audit` | **0 vulnerabilities** (was 105) |
| `pnpm typecheck` | pass |
| `pnpm lint` | pass (with `next lint` deprecation warning) |
| `pnpm format:check` | pass after repo-wide prettier |
| `pnpm test` | **120/120** (17 files) |
| `pnpm build` | pass (next 15.5.29) |
| `pnpm test:e2e` | **35/35** (~1.5 min) — re-verified post-prettier and post-FK-recreation; **also passed on GitHub Actions** (first CI e2e run) |
| CI (GitHub Actions) | **all 5 jobs green** on `daaddcd` (run 48342832587). History: first run failed unit/integration on Node 20 (jsdom 31 → undici 8 needs ≥22.19); fixed by bumping CI to Node 24 + `engines` field |

## 3. Done this session (do not redo)

1. **Authorization hardening** — shared ownership helpers; course/activity ownership on every
   mutation; enrollment re-check on quiz submit; quiz `correctAnswer` masked for non-owners;
   workshop scores server-computed from rubric-keyed input (no client `totalScore`, no
   self-assessment); search scoped by `{ userId, isAdmin }`.
2. **Infra hardening** — rate limiter IP/proxy logic + eviction; banned-user enforcement in all
   three role middlewares; `CRON_SECRET` fail-closed in every env; upload 5 MB cap + generic
   errors; `TEST_DATABASE_URL` honored outside production only.
3. **Dependency upgrades** — next 15.5.29, better-auth 1.7.30, zod 4.6.7, tRPC 11.36.8, vitest
   4.1.12, drizzle 0.45.4/0.31.11, eslint chain 8.75.0, plus overrides; `vite` pinned as explicit
   devDependency (peer-dep override trap); audit 105 → 0.
4. **better-auth 1.7 schema sync** — `session.impersonatedBy` added to `schema.ts` and to dev+test
   DBs (`ALTER TABLE session ADD COLUMN IF NOT EXISTS impersonated_by text`).
5. **db:push repair** — removed `tablesFilter` (it made push abort on any DB where auth tables
   exist, silently exiting 0, and prevented fresh-DB provisioning). Verified: dev push applies
   cleanly; fresh-DB sim (create → `db:push` → `seed:e2e`) produces 61 tables incl. auth + app.
6. **CI fixes** — both DB jobs point `DATABASE_URL`/`TEST_DATABASE_URL` at the service test DB;
   e2e job gained `E2E_ADMIN_*` + `pnpm seed:e2e` step; init-script detour removed.
7. **Test/e2e fixes** — learning-paths hydration race; a11y error-contrast override;
   `vitest.config.ts` `import.meta.dirname`; new security e2e specs.
8. **Docs** — this `docs/` set.

## 4. Open / pending (pick up here)

- [x] **Re-run full verification after the prettier pass** (done 2026-12-09): typecheck ✅, lint ✅,
      format:check ✅, 120/120 unit+integration ✅, 35/35 e2e ✅.
- [x] **Commit + push** (done 2026-12-09; `main` through `7383865`). CI **all 5 jobs green**.
- [x] **First GitHub Actions run** — e2e job **passed** (fresh-DB provisioning → seed →
      Playwright works end to end); lint/typecheck/build passed; the unit/integration job
      **failed** because CI ran Node 20 while jsdom 31 → undici 8 requires Node ≥22.19.0
      (forks workers crashed with `TypeError: ... reading 'bind'`). Fixed by bumping CI to
      Node 24 + `engines` field in `package.json`; **re-run passed — all 5 jobs green**.
- [x] **Decide the FK-name churn policy** (TECH_DEBT §1) — **decided 2026-12-10: accept-and-
      document** (dev-only churn; does not affect migrations/prod). Explicit short FK names
      deferred until it causes real pain. Do NOT re-add `tablesFilter`.
- [x] **Baseline Drizzle migrations** (TECH_DEBT §2) — **done 2026-12-10**: migration `0018`
      (`session.impersonated_by`) generated, chain validated on a fresh DB, dev/test journals
      marked applied, CI **migrations** job added (fresh-DB apply + drift check).
- [x] **Delete legacy `scripts/apply-a*.mjs`** (TECH_DEBT §3) — **done 2026-12-10** (all five).
- [x] **Migrate lint off `next lint`** (TECH_DEBT §4) — **done 2026-12-10**: `eslint .` /
      `eslint . --fix`; surfaced pre-existing issues fixed (see TECH_DEBT §4).
- [x] **CI `pnpm audit` job + Dependabot** (TECH_DEBT §15) — **done 2026-12-10**: audit job
      (`--audit-level=moderate`) + `.github/dependabot.yml` (npm + github-actions, weekly).
- [x] **antd `Space` deprecation** (TECH_DEBT §8) — **done 2026-12-10**: `direction` → `orientation`.
- [ ] **Rotate the GitHub PAT** used for the push (it was shared in chat history).
- [x] **Integration-test the remaining routers** (TECH_DEBT §5 / SUGGESTIONS #7) — **done
      2026-12-10**: announcement, message, file, wiki, certificate, workshop, gradebook test
      files (54 tests) + a search scope-isolation test; shared `tests/integration/caller.ts`
      helper. Still uncovered (TECH_DEBT §5): user, audit, category, skill, learningPath,
      dashboard, section, settings, activity, enrollment, notification, lesson, page, progress,
      questionBank, textMedia, url.
- [x] **Raise coverage thresholds** (TECH_DEBT §5 / SUGGESTIONS #8) — **done 2026-12-10**:
      55% statements / 40% branches / 50% functions / 55% lines (measured 61.2 / 46.2 / 56.0 /
      62.5); ratchet up as coverage grows.
- [x] **E2E for security-critical flows** (SUGGESTIONS #9) — **done 2026-12-10**:
      `e2e/security-flows.spec.ts` (enrollment gates, ownership, certificate revocation);
      `seed-e2e.ts` seeds an access-key course + `studentId`.
- [x] **Schedule the digest cron** (TECH_DEBT §7 / SUGGESTIONS #14) — **done 2026-12-10**:
      `vercel.json` Vercel Cron entry, daily 13:00 UTC.
- [x] **Wire admin impersonation + audit logging** (SUGGESTIONS #11 / MISSING_FEATURES §3) —
      **done 2026-12-10**: users-table impersonate button (non-admin targets), dashboard
      stop-impersonation banner, `databaseHooks` audit trail (`admin.impersonate` /
      `admin.stop_impersonate`), `adminClient()` plugin, `audit.list` now returns `actorId`,
      `e2e/admin/impersonation.spec.ts` (5 tests: happy path + banner UI, audit rows,
      non-admin FORBIDDEN, admin-target FORBIDDEN, NOT_FOUND). Also fixed the antd
      `Alert message` → `title` deprecation (8 occurrences).
- [x] **Enable better-auth 2FA plugin** (SUGGESTIONS #12 / MISSING_FEATURES §3) — **done
      2026-12-10**: opt-in TOTP 2FA. `twoFactor` plugin + `twoFactor` table +
      `user.twoFactorEnabled` (migration `0019`); profile enable/disable/regenerate section
      (password-confirmed modals, copyable `otpauth://` URI — no QR dep); inline login
      challenge (TOTP + backup codes); `e2e/two-factor.spec.ts` (2 tests, disposable account
      per run, admin `remove-user` cleanup); `seed:e2e` resets 2FA on shared E2E users.
- [x] **Observability: Sentry** (SUGGESTIONS #13 / MISSING_FEATURES §4) — **done
      2026-12-10**: `@sentry/nextjs` 11.25, env-driven no-op without `SENTRY_DSN`.
      `src/instrumentation.ts` (server + `onRequestError`), `src/instrumentation-client.ts`
      (browser + `onRouterTransitionStart`), `withSentryConfig` in `next.config.js` (source-map
      upload skipped until `SENTRY_AUTH_TOKEN`), tRPC `errorTrackingMiddleware` (unexpected
      errors only; `src/server/lib/sentry.ts`), `global-error.tsx`, CSP `connect-src` += DSN
      origins. Gates: typecheck/lint/format/test green, `pnpm build` green (webpack plugin
      verified).
- [x] **`db:reset:e2e` helper** (TECH_DEBT §14) — **done 2026-12-10**:
      `scripts/reset-e2e-db.ts` deletes marker-matched spec-created rows only (courses with
      slug `e2e-created-course-*`, `E2E Learning Path*` paths, `e2e-2fa-*@example.com`
      disposable accounts); seeded fixtures untouched, no re-seed needed. Cleaned the 11
      orphan courses + 3 orphan 2FA accounts found in the test DB.
- [x] **DRM_PLAN.md status banner** (TECH_DEBT §13) — **done 2026-12-10**: banner marks
      it as an aspirational proposal (not implemented); current behavior documented inline.
- [x] **Split schema.ts** (TECH_DEBT §10) — **done 2026-12-10**: domain files under
      `src/server/db/schema/` (primitives, auth, catalog, content, learning, grades,
      communication, gamification, relations); `schema.ts` kept as a re-export barrel so all
      consumer imports + drizzle.config.ts unchanged. `db:generate` no-drift, typecheck/lint/
      175 tests green. Docs (AGENTS.md, prompts, CONTRIBUTING, drizzle.config note) updated.
- [x] **Announcement scheduling & expiry** (SUGGESTIONS #20 / MISSING_FEATURES §1) —
      **done 2026-12-10**: `scheduledAt`/`expiresAt` columns (migration `0020`), learner
      visibility-window filtering in `announcement.listByCourse` + dashboard, scheduling
      DatePickers and Scheduled/Expired tags in the teacher UI. Notifications fire
      immediately only for announcements visible at creation. 178 unit/integration tests +
      50 e2e green.
- [x] **Account deletion + data export** (SUGGESTIONS #19 / MISSING_FEATURES §3) —
      **done 2026-12-10**: `user.exportData` JSON portability export + `user.deleteAccount`
      password-confirmed anonymization (credentials/sessions/2FA destroyed, email freed,
      authored content stays detached; admins excluded). "Data & Privacy" section on the
      profile. 182 unit/integration tests + 51 e2e green.
- [x] **Student calendar/deadline view** (SUGGESTIONS #18 / MISSING_FEATURES §2) —
      **done 2026-12-10**: `/calendar` month grid + agenda fed by
      `dashboard.getCalendarEvents` (quiz-closes, workshop deadlines, expanded weekly
      session occurrences, enrollment-scoped); student nav entry. 185 unit/integration
      tests + 54 e2e green. ICS export still open.
- [x] **Bulk roster CSV import + gradebook export** (SUGGESTIONS #17 / MISSING_FEATURES §1) —
      **done 2026-12-10**: `enrollment.importRoster` (CSV `email[,name]` rows enroll
      existing accounts by email — max 500/import, capacity-aware, re-admits rejected
      students, per-row errors, `roster_enrolled` notifications, audit log) + "Import
      Roster" modal on the students page; "Export CSV" on the gradebook builds the
      student × activity grid client-side (`src/lib/csv.ts`, RFC 4180). Also fixed a
      pre-hydration click flake in the impersonation e2e spec. 189 unit/integration
      tests + 56 e2e green.
- [x] **General assignments activity** (SUGGESTIONS #16 / MISSING_FEATURES §1) —
      **done 2026-12-10**: new `"assignment"` activity type (migration `0021`) with
      instructions, due date, late policy (`accept_late`/`late_penalty`/`reject_late`),
      optional submission cap, and text/file submissions (Vercel Blob upload via
      `/api/upload/assignment`, 10 MB docs/images); grading reuses `gradebook.submitGrade`
      (sends `grade_posted`); due dates appear on the learner calendar + dashboard
      deadlines; teacher settings card + submissions table with inline grading modal.
      `e2e/assignment-editor.spec.ts` + `e2e/student/assignment-submit.spec.ts`;
      `seed:e2e` seeds a configured "E2E Assignment" (`assignmentActivityId` fixture);
      `db:reset:e2e` clears seeded-activity submissions.
- [ ] **Push the 2026-12-10 commits** (35 local commits ahead of origin, `3f43e54`–HEAD —
      includes 2FA, Sentry, E2E reset, schema split, announcement scheduling, account
      deletion/export, learner calendar (+ agenda-legend header fix), roster
      import/gradebook export, general assignments — needs a GitHub PAT; no credential
      helper / `gh` / token available).
- [ ] Rotate the Open WebUI token noted in `.env.example` (historical leak, flagged there).

## 5. Environment & gotchas (read before debugging)

- **Dev server**: Playwright auto-starts `pnpm dev` when :3000 is free
  (`reuseExistingServer: !CI`). The 2026-12-09 crash (`TurbopackInternalError: Next.js package
  not found`) happened because `pnpm install` replaced node_modules under a running server —
  stop the server before installs. Never `pkill -f "next dev"` (kills the invoking shell).
- **Databases**: docker container `modern-elearning-portal-postgres` (postgres:16, :5432).
  Dev DB `modern-elearning-portal`, test DB `modern-elearning-portal-test`. No `psql` on host —
  use `docker exec … psql -U postgres` or a `node --env-file=.env` script with the `postgres`
  package. Drizzle client prefers `TEST_DATABASE_URL` outside production.
- **db:push only touches `DATABASE_URL`** (drizzle.config.ts). To push the test DB locally:
  `DATABASE_URL=<test-url> pnpm db:push --force`. Without `--force`, drizzle-kit may try to
  re-add unique constraints that already exist (`badge_assertion_course_user`,
  `certificate_course_user`) on **non-empty** tables and prompt to truncate them — which fails
  in non-TTY shells (`Interactive prompts require a TTY`). `--force` auto-approves the
  truncation (fine for the test DB — `pnpm seed:e2e` recreates the fixtures); alternatively
  apply the new migration's SQL by hand via `docker exec … psql` (what was done for `0019`).
- **E2E fixtures**: `e2e/e2e-fixtures.json` (courseId 1, activityId 1, slug `e2e-quiz-course`,
  `assignmentActivityId` for the seeded assignment) — regenerated by `pnpm seed:e2e`; never
  hardcode IDs in specs. `pnpm seed:e2e` is idempotent.
- **MDXEditor gotcha**: the `markdown` prop is only honored at mount — setting it after
  mount (e.g. from an async query) shows a blank editor. Render the editor once data has
  loaded and initialize its state from the loaded value (see `SettingsCard` in
  `assignment-editor.tsx`); `wiki-editor.tsx` still has the latent version of this bug.
- **Playwright**: anonymous contexts need explicit
  `storageState: { cookies: [], origins: [] }` (else they inherit project state). SSR headings are
  visible pre-hydration — wait for client tRPC data before clicking. `workers: 1`, shared DB.
- **Projects/roles**: `chromium` = teacher (ignores `student/`, `mobile/`, `admin/` dirs),
  `chromium-student`, `chromium-admin`, `mobile-student` (375×667). Auth setup signs in all three
  once per run.
- **Cron route** returns 500 without `CRON_SECRET` — expected fail-closed behavior in dev.
- **zod v4**: `z.record(key, value)` two-arg form; `z.flattenError(error.cause)`; no
  `error.issues`-style legacy APIs. tRPC 11.36.8 works with zod 4.6.7.
- **Overrides**: `pnpm.overrides` uses single-level `parent>child` selectors only (3-level chains
  error with `ERR_PNPM_INVALID_SELECTOR`). Overrides do NOT apply to auto-installed peer deps —
  that's why `vite` is a direct devDependency.
- **Coverage** thresholds are 55/40/50/55 (statements/branches/functions/lines; baseline measured
  61.2 / 46.2 / 56.0 / 62.5); `tests/integration/` needs a real DB.

## 6. Quick commands

```bash
pnpm typecheck            # tsc --noEmit
pnpm lint                 # eslint . (flat config; migrated off next lint 2026-12-10)
pnpm format:check         # prettier --check (fails if any file unformatted)
pnpm format:write         # prettier --write
pnpm test                 # vitest run (120 tests)
pnpm test:coverage        # + coverage report
pnpm test:e2e             # playwright (auto-starts dev server)
pnpm seed:e2e             # re-seed e2e users + fixtures
pnpm db:generate          # generate a migration after editing schema.ts
pnpm db:migrate           # apply migrations (fresh DB / production path)
pnpm db:push              # dev DB iteration (DATABASE_URL only)
pnpm audit                # must stay at 0 (CI gates on moderate+)
```