# Pending Items & Session State

> **Read this first.** Tracks what was done in the 2026-12-09 work session, what is verified,
> and what remains open. Other docs: [ARCHITECTURE.md](ARCHITECTURE.md),
> [TECH_DEBT.md](TECH_DEBT.md), [MISSING_FEATURES.md](MISSING_FEATURES.md),
> [SUGGESTIONS.md](SUGGESTIONS.md), [USER_FLOWS.md](USER_FLOWS.md).

## 1. Working-tree state

Everything from the 2026-12-09 session is **uncommitted on `main`** (single git repo, no branch
protection observed). Change groups:

| Group | Files (representative) |
| --- | --- |
| Security fixes | `src/server/api/ownership.ts` (new), all touched routers (`quizRouter`, `workshopRouter`, `wikiRouter`, `messageRouter`, `fileRouter`, `announcementRouter`, `gradebookRouter`, `courseRouter`, `certificateRouter`, `searchRouter`), `src/server/api/trpc.ts`, `src/server/lib/rate-limit.ts`, `src/server/lib/search.ts`, `src/server/db/index.ts`, `src/app/api/cron/digest/route.ts`, `src/app/api/upload/cover-image/route.ts`, `.env.example` |
| New tests | `tests/integration/authz.test.ts`, `tests/security.test.ts`, `tests/trpc-ownership.test.ts`, `tests/factories.ts`, `e2e/security.spec.ts`, `e2e/student/quiz-answers.spec.ts` |
| Dependency upgrades | `package.json`, `pnpm-lock.yaml`, zod-v4 fixes (`src/lib/quiz.ts`, `src/lib/activity-content.ts`, `learningPathRouter.ts`, `workshopRouter.ts`, `trpc.ts`), deleted `package-lock.json`, removed `@auth/drizzle-adapter` |
| better-auth 1.7 schema sync | `src/server/db/schema.ts` (`session.impersonatedBy`), dev+test DBs patched manually |
| db:push fix | `drizzle.config.ts` (removed `tablesFilter`), `.github/workflows/ci.yml` (DB URLs, `E2E_ADMIN_*`, seed step) |
| a11y + e2e fixes | `src/components/theme/theme-provider.tsx` (colorError), `e2e/admin/learning-paths.spec.ts` (hydration race), `playwright.config.ts` (testIgnore) |
| Formatting | repo-wide prettier pass (~32 files) |
| Docs | `docs/` (this set) |

Untracked noise to ignore or clean: `.opencode/index/` (agent index), `.opencode/config.json`
(modified — check before committing; it may contain local settings).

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
- [x] **Commit + push** (done 2026-12-09, 6 commits `38c2049..0208f40`).
- [x] **First GitHub Actions run** — e2e job **passed** (fresh-DB provisioning → seed →
      Playwright works end to end); lint/typecheck/build passed; the unit/integration job
      **failed** because CI ran Node 20 while jsdom 31 → undici 8 requires Node ≥22.19.0
      (forks workers crashed with `TypeError: ... reading 'bind'`). Fixed by bumping CI to
      Node 24 + `engines` field in `package.json`; **re-run passed — all 5 jobs green**.
- [ ] **Rotate the GitHub PAT** used for the push (it was shared in chat history).
- [ ] **Decide the FK-name churn policy** (TECH_DEBT §1) — explicit short names vs accept-and-
      document. Do NOT re-add `tablesFilter`.
- [ ] **Baseline Drizzle migrations** (TECH_DEBT §2) before any prod deploy.
- [ ] Delete legacy `scripts/apply-a*.mjs` (TECH_DEBT §3).
- [ ] Review `.opencode/config.json` diff before committing (may be local-only settings).
- [ ] Rotate the Open WebUI token noted in `.env.example` (historical leak, flagged there).
- [ ] Optional: CI `pnpm audit` job + Dependabot (TECH_DEBT §15).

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
  `DATABASE_URL=<test-url> pnpm db:push --force`.
- **E2E fixtures**: `e2e/e2e-fixtures.json` (courseId 1, activityId 1, slug `e2e-quiz-course`) —
  regenerated by `pnpm seed:e2e`; never hardcode IDs in specs. `pnpm seed:e2e` is idempotent.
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
- **Coverage** thresholds are 1% (decorative); `tests/integration/` needs a real DB.

## 6. Quick commands

```bash
pnpm typecheck            # tsc --noEmit
pnpm lint                 # next lint (deprecated; migrate per TECH_DEBT §4)
pnpm format:check         # prettier --check (fails if any file unformatted)
pnpm format:write         # prettier --write
pnpm test                 # vitest run (120 tests)
pnpm test:coverage        # + coverage report
pnpm test:e2e             # playwright (auto-starts dev server)
pnpm seed:e2e             # re-seed e2e users + fixtures
pnpm db:push              # dev DB only (DATABASE_URL)
pnpm audit                # must stay at 0
```