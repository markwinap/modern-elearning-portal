# User Flows

> Maps the primary journeys through the app, with the routes, tRPC routers, and authorization
> rules each step touches. Verified 2026-12-11. Permission details:
> [ROLE_PERMISSION_MATRIX.md](../ROLE_PERMISSION_MATRIX.md); internals: [ARCHITECTURE.md](ARCHITECTURE.md).

## 1. Onboarding & authentication

```
Register (/(auth)/register)
  → better-auth email/password sign-up (role defaults to "student")
  → optional email verification (/(auth)/verify-email, Resend)
  → sign in (/(auth)/login)  — or GitHub OAuth if BETTER_AUTH_GITHUB_* configured
  → session cookie → role-based redirect:
      student → /dashboard        teacher → /teach        admin → /admin
```

- Guards: `(dashboard)/layout.tsx` requires a session; `(admin)/layout.tsx` requires `admin`.
- Banned users are rejected at the tRPC middleware layer (not just the page guard).
- Forgot/reset password: `/(auth)/forgot-password` → `/(auth)/reset-password`.
- Account self-service (profile page): enable/disable two-factor auth (better-auth `twoFactor`
  plugin; backup codes in `two_factor`), export personal data, or delete the account
  (`userRouter.exportData`/`deleteAccount`); admins cannot delete their own account.

## 2. Student: discover → enroll → learn → complete

1. **Discover**: `/courses` catalog (public) — category filters, search, pagination; or global
   search `/search` / `Ctrl+K` palette (`searchRouter`, scoped: discussion/wiki hits limited to
   the user's own content unless admin).
2. **Enroll** (`enrollmentRouter`): depends on the course's enrollment mode —
   - `open`: instant self-enrollment.
   - `access-key`: student enters the course's key.
   - `manual`: instructor enrolls or approves pending requests.
   - capacity reached → waitlist.
3. **Learn** (`/courses/[slug]/learn`): redirects to the first *available* activity.
   Availability = section/activity visibility + **release rules** (`activity_release_rules` /
   `section_release_rules`): date, days-since-enrollment, prerequisite activity completion/score,
   or manual instructor release. Enforced server-side via `assertActivityAccess()`.
4. **Activity types**: file download, lesson (branching node graph), page (rich text), text &
   media, URL embed, wiki (read + propose revisions), quiz, workshop, assignment (submit with a
   late policy).
5. **Progress**: `progressRouter` records completion by view/submit/grade/time-spent; course
   progress rolls up on the dashboard ("continue learning", deadlines, announcements,
   recommendations).

## 3. Student: quiz attempt

```
quizRouter.listQuestions   → correctAnswer masked (null) unless owner/admin
quizRouter.startAttempt    → checks: enrollment (assertEnrolled), attempt limit,
                            time limit, availableUntil deadline (enforced HERE only)
   student answers → auto-saved/graded per question config (shuffle, feedback mode)
quizRouter.submitAttempt   → re-checks enrollment, scores server-side,
                            writes grade to gradebook, updates progress, awards points
retry                     → within configured attempt limit; insights for instructor only
```

E2E coverage: `e2e/student/quiz-taking.spec.ts`, `e2e/student/quiz-answers.spec.ts`,
`e2e/security.spec.ts` (masking + unauthorized access).

## 4. Student: workshop (peer assessment)

1. Instructor defines rubric criteria (weight, min/max) — `workshopRouter`.
2. Student submits work (text/file) before the deadline → `workshop_submissions`.
3. Peer assessment phase: assigned peers score against the rubric —
   `submitAssessment` scores are **keyed by rubric id**, validated/clamped server-side;
   `totalScore` is computed server-side (client never sends it). **No self-assessment.**
4. Teacher grading weighs teacher + peer scores per course config → `grades`.

## 5. Student: completion → certificate → badge → portfolio

1. Course completion criterion met (config: progress threshold) → **certificate auto-issued**
   (`certificateRouter`): SVG rendered from `certificate_templates`, serial number, optional
   expiry/validity window.
2. Public verification: `/certificate/[id]` (serial lookup, revocation state).
3. **Open Badges 2.0** assertion issued alongside; public page `/badge/[id]`; learner portfolio
   at `/learn/certificates`.
4. Instructor can revoke; student can **renew** an eligible expired certificate (ownership checked).
5. Gamification: points ledger, levels, streaks, leaderboards (`gamificationRouter`); skills
   profile + gap analysis (`skillRouter`, `/learn/skills`); multi-course learning paths
   (`learningPathRouter`, `/learn/learning-paths` — admin-created, student-enrollable).

## 6. Teacher: author a course

```
/teach → "New Course" (courseRouter.create → draft, creator = teacher)
  → /teach/courses/[id]/edit          (metadata, schedule, enrollment mode, cover image upload)
  → /teach/courses/[id]/sections      (sectionRouter: ordered, visible/hidden)
  → /teach/courses/[id]/activities/[activityId]
        per-type editors: file | lesson | page | quiz | text-media | url | wiki | workshop | assignment
        quiz editor: question types, config, draws from question bank (questionBankRouter)
        release rules per activity/section
  → publish (courseRouter: draft → published)
  → /teach/courses/[id]/enrollments   (approve/reject/waitlist, status changes, CSV roster import)
  → /teach/courses/[id]/announcements (pin, manage)
  → /teach/courses/[id]/gradebook     (categoryManager: weighted categories; grade submission)
  → /teach/courses/[id]/insights      (enrollment counts, activity insights, quiz item analysis)
  → /teach/question-bank              (tags, difficulty, CSV/GIFT import, reuse into quizzes)
```

All write paths go through `getOwnedCourse()` / `getActivityCourse()` — teachers may only touch
their own courses; admins bypass.

## 7. Admin: platform management

`/admin` (adminProcedure + route guard):

- **Users** (`userRouter`): list, change role (student/teacher/admin), ban/unban (reason,
  expiry), impersonate (better-auth `admin` plugin, audit-logged) — banned users are blocked at
  tRPC middleware.
- **Courses** (`courseRouter` admin procs): platform-wide list, reassign teacher, archive.
- **Categories**: tree CRUD (reads public, writes admin).
- **Skills**: skill/category CRUD + map skills to courses/activities.
- **Gamification**: config (points, levels, streaks, badges), leaderboard refresh.
- **Learning paths**: create/edit paths + course ordering + prerequisites (admin-only mutations).
- **Security**: audit log viewer (`auditRouter`) — filters by action/resource type.
- **Settings**: platform settings (`settingsRouter`).

## 8. Communication flows

- **Announcements**: teacher/admin posts → pinned order → students see on dashboard + course page.
- **Discussions**: course-scoped threads; participation gated by enrollment (teachers/admins mod).
- **Messages** (`messageRouter`): direct threads between users; access limited to thread members.
- **Notifications** (`notificationRouter`): inbox with read/unread; generated by system events
  (enrollment, grades, announcements, digest cron).

## 9. Digest cron (operational)

Vercel Cron (`vercel.json`, daily 13:00 UTC) → `GET /api/cron/digest` with
`Authorization: Bearer $CRON_SECRET` (Vercel injects it when the project env has `CRON_SECRET`;
the route fails closed without it) → emails digest via Resend, logs to `email_log`. Off-Vercel
deployments need an equivalent external scheduler.

## 10. Offline / mobile

- PWA: service worker precaches shell + offline fallback (`/offline`); IndexedDB store caches
  visited course metadata (read-only — no write-back).
- `mobile-student` Playwright project runs the student journey at 375×667 with bottom nav + drawer.