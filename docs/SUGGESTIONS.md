# Suggestions & Recommended Roadmap

> Prioritized recommendations for the next work sessions. Cross-references:
> [TECH_DEBT.md](TECH_DEBT.md) (problem register), [MISSING_FEATURES.md](MISSING_FEATURES.md)
> (capability gaps), [PENDING_ITEMS.md](PENDING_ITEMS.md) (session state).

## Priority 0 — finish the current work stream

1. ✅ **Commit the 2026-12-09 changes** — **done**: committed and pushed (`main` through
   `7383865`); CI all-green. The 2026-12-10 tech-debt work is committed too (see `git log`).
2. ✅ **Push and watch CI** — **done**: the e2e job passed on GitHub Actions (first run),
   validating the fresh-DB provisioning path (`db:push` → `seed:e2e` → playwright) end to end.

## Priority 1 — correctness & safety nets

3. ✅ **Baseline Drizzle migrations** (TECH_DEBT §2) — **done 2026-12-10**: migration `0018`
   (`session.impersonated_by`) generated and committed; chain validated on a fresh DB; prod path is
   `db:migrate`; CI **migrations** job applies the chain to a fresh Postgres and fails on drift.
4. ✅ **Stop the FK-name churn** (TECH_DEBT §1) — **decided 2026-12-10: accept-and-document**
   (dev-only churn, no impact on migrations/prod). Explicit short FK names deferred until it causes
   real pain. Do NOT re-add `tablesFilter`.
5. ✅ **Add `pnpm audit` + Dependabot to CI** (TECH_DEBT §15) — **done 2026-12-10**: audit job
   (`pnpm audit --audit-level=moderate`) + `.github/dependabot.yml` (npm ecosystem — auto-detects
   `pnpm-lock.yaml` — plus github-actions, weekly, minor/patch grouped).
6. ✅ **Delete the legacy `scripts/apply-a*.mjs` files** (TECH_DEBT §3) — **done 2026-12-10**
   (all five, including the one with `DROP TABLE … CASCADE`).

## Priority 2 — test coverage depth

7. ✅ **Integration-test the security-fixed routers** (TECH_DEBT §5) — **done 2026-12-10**:
   announcement, message, file, wiki, certificate, workshop, gradebook test files (54 tests) plus a
   search scope-isolation test; every case asserts the happy path **and** the `FORBIDDEN`/
   `NOT_FOUND` path. The remaining uncovered routers are listed in TECH_DEBT §5.
8. ✅ **Raise coverage thresholds** from 1% to a real gate — **done 2026-12-10**: 55% statements /
   40% branches / 50% functions / 55% lines (measured 61.2 / 46.2 / 56.0 / 62.5); ratchet up as
   coverage grows.
9. ✅ **E2E for the security-critical flows that lack it** — **done 2026-12-10**:
   `e2e/security-flows.spec.ts` (7 tests) covers enrollment access control (wrong/correct access
   key, capacity limit, waitlisting revokes course access), announcement ownership, discussion
   author-only deletion, and certificate revocation (teacher-only + public verification).
   `scripts/seed-e2e.ts` now seeds an access-key course (`maxEnrollments: 1`) and writes
   `accessCourseId`/`accessKey`/`studentId` into `e2e/e2e-fixtures.json`. Note: tRPC v11 serializes
   error codes as JSON-RPC numbers over HTTP (FORBIDDEN is -32003), so the spec maps string codes
   to the wire codes.

## Priority 3 — platform maturity

10. ✅ **Migrate lint off `next lint`** (TECH_DEBT §4) — **done 2026-12-10**: `lint`/`lint:fix`
   now run the ESLint CLI (`eslint .` / `eslint . --fix`) against the flat config.
11. ✅ **Wire admin impersonation** — **done 2026-12-10**: the admin plugin's
    `impersonate-user`/`stop-impersonating` endpoints are wired into the admin users table
    (non-admin targets only — the plugin's `adminRoles` guard rejects admins) and a dashboard
    banner offers "Stop impersonation". `databaseHooks` in `src/server/better-auth/config.ts`
    log `admin.impersonate` / `admin.stop_impersonate` to `audit_log` (audit failures never
    block auth). `e2e/admin/impersonation.spec.ts` covers the happy path (incl. banner UI),
    the audit rows, and the FORBIDDEN/NOT_FOUND cases.
12. ✅ **Enable better-auth 2FA plugin** — **done 2026-12-10**: opt-in TOTP 2FA for all
    users. `twoFactor` plugin in `src/server/better-auth/config.ts` (+ `twoFactor` table and
    `user.twoFactorEnabled` in `schema.ts`, migration `0019`); profile page has an
    Enable/Disable/Regenerate-backup-codes section (`two-factor-section.tsx`, password-confirmed
    modals, copyable `otpauth://` URI — no QR dependency added); the login form handles the
    `twoFactorRedirect` challenge inline (TOTP or backup code). `e2e/two-factor.spec.ts` uses a
    dedicated disposable account per run (computed TOTP via `node:crypto`, no new deps) and
    cleans up via the admin plugin's `remove-user`; `seed:e2e` defensively resets 2FA on the
    shared E2E users so `auth.setup.ts` can never break.
13. ✅ **Observability: Sentry** — **done 2026-12-10**: `@sentry/nextjs` wired end-to-end,
    env-driven and a no-op when unset. `src/instrumentation.ts` (server init +
    `onRequestError` for nested-RSC errors), `src/instrumentation-client.ts` (browser init +
    `onRouterTransitionStart`), `withSentryConfig` in `next.config.js` (build-time
    instrumentation; source-map upload skipped until `SENTRY_AUTH_TOKEN` is set), a tRPC
    `errorTrackingMiddleware` that reports unexpected errors only (validation/authz/rate-limit
    codes filtered — `src/server/lib/sentry.ts`), `global-error.tsx` for root-layout crashes,
    and CSP `connect-src` extended with the DSN origins. `SENTRY_DSN` /
    `NEXT_PUBLIC_SENTRY_DSN` in `src/env.js` + `.env.example`. The tRPC timing middleware is
    kept; metrics emission remains a follow-up if needed.
14. ✅ **Schedule the digest cron** — **done 2026-12-10**: `vercel.json` cron entry
    (`/api/cron/digest`, daily 13:00 UTC); Vercel injects the `Bearer $CRON_SECRET` header the
    route validates. TECH_DEBT §7 resolved.
15. **Redis-backed rate limiter** when moving beyond a single instance — TECH_DEBT §6.

## Priority 4 — product features (pick per roadmap)

16. ✅ **General assignments activity** — **done 2026-12-10**: new `"assignment"`
    activity type with instructions, due date, late policy (accept / accept-with-penalty /
    reject), optional submission cap, and file attachments (Vercel Blob, 10 MB docs/images);
    learners submit text and/or files and see grades + feedback (grading reuses the
    gradebook, which notifies); due dates feed the learner calendar + dashboard deadlines.
    Teacher settings + submissions table with inline grading. MISSING_FEATURES §1.
17. ✅ **Bulk roster CSV import + gradebook export** — **done 2026-12-10**:
    `enrollment.importRoster` (CSV `email[,name]` → existing accounts, capacity-aware,
    per-row errors, `roster_enrolled` notifications, audit log) + "Import Roster" modal
    on the students page; "Export CSV" on the gradebook (student × activity grid).
18. ✅ **Student calendar/deadline view** — **done 2026-12-10**: `/calendar` page with
    antd month grid, `dashboard.getCalendarEvents` feed (quiz availability, workshop
    submission/assessment deadlines, expanded weekly session occurrences, enrollment-scoped),
    agenda panel, and student nav entry.
19. ✅ **Account deletion + data export** — **done 2026-12-10**: `user.exportData`
    (JSON portability export) + `user.deleteAccount` (password-confirmed
    anonymization — credentials/sessions/2FA destroyed, email freed, authored
    content stays detached); "Data & Privacy" section on the profile.
20. ✅ **Announcement scheduling** — **done 2026-12-10**: `scheduledAt`/`expiresAt`
    columns (migration `0020`), visibility-window filtering for learners in
    `announcement.listByCourse` + the dashboard, scheduling/expiry DatePickers and
    Scheduled/Expired tags in the teacher UI. Notifications go out immediately only
    for announcements visible at creation (scheduled ones surface without a push).

## Housekeeping rules for future agents

- Run `pnpm typecheck && pnpm lint && pnpm test && pnpm format:check` before every commit;
  `pnpm test:e2e` before touching auth/quiz/learning flows.
- Never `npm`/`npx` for installs; never re-add `tablesFilter`; never `pkill -f "next dev"`.
- Keep `pnpm.overrides` in sync when upgrading (vite must stay an explicit devDependency).
- After better-auth upgrades, diff its schema against `src/server/db/schema.ts` (TECH_DEBT §12).
- Read [PENDING_ITEMS.md](PENDING_ITEMS.md) first — it tracks what is done vs. outstanding.