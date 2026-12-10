# Missing Features / Capability Gaps

> Verified against the codebase 2026-12-09. These are features a production LMS would typically
> need that this portal does **not** have. Grouped by theme; effort estimates are rough
> (S/M/L/XL). See [SUGGESTIONS.md](SUGGESTIONS.md) for the recommended order of attack.

## 1. Teaching & assessment

| Gap | Notes | Effort |
| --- | --- | --- |
| ~~**General assignments**~~ (submit files/text with deadline, late policy, resubmission) | ✅ Added 2026-12-10: `"assignment"` activity type — instructions, due date, late policy (accept / penalty / reject), optional resubmission cap, text + file attachments; grading via the gradebook (notifies), due dates on the learner calendar/dashboard. Peer assessment still requires workshops. | M |
| ~~**Bulk student import**~~ (CSV roster, cohort enrollment) | ✅ Added 2026-12-10: `enrollment.importRoster` (teacher) — CSV of `email[,name]` rows enrolls existing accounts by email (max 500/import, capacity-aware, re-admits rejected students, per-row errors, notifications + audit log); "Import Roster" modal on the course students page. Account creation from rosters still open. | M |
| ~~**Gradebook export**~~ (CSV/Excel of grades, insights) | ✅ Added 2026-12-10: "Export CSV" on the gradebook — student × activity grid with final percentage/letter, RFC 4180 quoting. Excel export still open. | S |
| **Assignment/quiz plagiarism checks & proctoring** | Workshops accept free text; no similarity tooling, no browser lockdown for quizzes. | L |
| **Course duplication / templates** | No "copy course" or template library — authors rebuild structure manually. | M |
| ~~**Announcement scheduling & expiry**~~ | ✅ Added 2026-12-10: `scheduledAt`/`expiresAt` on announcements (migration `0020`). Learners only see announcements inside the window; teachers/admins see and manage all. Notifications fire immediately only for announcements visible at creation. | S |
| **Question versioning** | Quiz questions are edited in place; no revision history (wikis have it, questions don't). | M |
| **Rubric export / printing** | Workshop rubrics exist only in-app. | S |

## 2. Learning experience

| Gap | Notes | Effort |
| --- | --- | --- |
| ~~**Calendar / deadline view**~~ | ✅ Added 2026-12-10: `/calendar` page — month grid with quiz-closes, workshop submission/assessment deadlines, and weekly course-session occurrences (restricted to active enrollments in published courses), agenda panel for the selected day. ICS export still open. | M |
| **Offline write-back** | PWA offline mode is read-only (IndexedDB caches visited content); progress made offline is not synced. | L |
| **Course reviews / ratings / Q&A per course** | Discussions are enrollment-gated; no public Q&A or ratings on the catalog page. | M |
| **Live sessions / webinars** | `course_sessions` model recurring times but there is no video/room integration. | XL |
| **Content versioning for pages & lessons** | Only wikis keep revisions; page/lesson edits are destructive. | M |
| **Accessibility statement & manual WCAG audit** | axe-core e2e + eslint-plugin-jsx-a11y exist; no published statement, no screen-reader pass. | S |
| **i18n / multi-language** | All strings are English-hardcoded; no locale framework. | XL |

## 3. Account & compliance

| Gap | Notes | Effort |
| --- | --- | --- |
| ~~**2FA / MFA**~~ | ✅ Added 2026-12-10: opt-in TOTP 2FA (better-auth two-factor plugin) — enable/disable/regenerate from the profile, inline login challenge with backup codes. Email OTP not configured (no sendOTP), TOTP only. | M |
| **Session management UI** | No device list / session revocation for users. | M |
| ~~**Account deletion & data export (GDPR/CCPA)**~~ | ✅ Added 2026-12-10: self-service `user.exportData` (full JSON export of profile, enrollments, progress, assessments, achievements, communication) + `user.deleteAccount` (password-confirmed anonymization: credentials/sessions/2FA destroyed, identity scrubbed, email freed; authored content stays detached). Admins excluded to prevent lockout. Profile UI: "Data & Privacy" section. | M |
| ~~**Admin impersonation UI**~~ | ✅ Added 2026-12-10: impersonate/stop from the admin users table + dashboard banner; audit-logged via better-auth database hooks (`admin.impersonate` / `admin.stop_impersonate`). | S–M |
| **Email preferences center** | Notifications exist; per-channel/per-topic preferences do not. | M |

## 4. Platform & operations

| Gap | Notes | Effort |
| --- | --- | --- |
| ~~**Committed migrations / prod deploy path**~~ | ✅ Added 2026-12-10: migration chain `0000`–`0019` committed and re-baselined; CI drift-check validates it against a fresh DB (`pnpm db:migrate` is the deploy path). See [TECH_DEBT.md](TECH_DEBT.md) §2. | M |
| ~~**Observability**~~ | ✅ Added 2026-12-10: Sentry (`@sentry/nextjs`) — server/client instrumentation, tRPC unexpected-error reporting, global error boundary. Env-driven, no-op when `SENTRY_DSN` unset. | M |
| **Scheduled jobs** | Digest cron route exists but no scheduler calls it (see TECH_DEBT §7). | S |
| **Backups / restore tooling** | No dump/restore scripts, no PITR guidance. | S |
| **CI security gate** | No `pnpm audit` job, no Dependabot (see TECH_DEBT §15). | S |
| **API docs** | tRPC gives types, but there is no generated reference for the 29 routers. | M |
| **Feature flags / A-B testing** | None. | M |
| **Multi-instance rate limiting** | In-memory limiter (see TECH_DEBT §6). | M |

## 5. Content standards

| Gap | Notes | Effort |
| --- | --- | --- |
| **SCORM / xAPI / LTI import-export** | Content is proprietary JSON; no interchange with other LMSs. | XL |
| **Video hosting / transcoding** | "File" and "Text & Media" activities accept uploads (5 MB cap on cover images; Vercel Blob elsewhere) but there is no video pipeline. The aspirational DRM plan (`DRM_PLAN.md`) assumes one. | XL |
| **Embedded media allow-listing** | URL activities embed arbitrary URLs; no domain allow-list or link-unfurling sandbox. | S |

## 6. Business

| Gap | Notes | Effort |
| --- | --- | --- |
| **Payments / paid courses** | No billing, invoices, or entitlements. | XL |
| **Institution accounts / tenants** | Single-tenant only; no orgs, SSO (SAML/OIDC beyond GitHub), or domain policies. | XL |
| **Instructor marketplace / public profiles** | Teacher profiles are minimal. | M |