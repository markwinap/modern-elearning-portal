# Suggestions & Recommended Roadmap

> Prioritized recommendations for the next work sessions. Cross-references:
> [TECH_DEBT.md](TECH_DEBT.md) (problem register), [MISSING_FEATURES.md](MISSING_FEATURES.md)
> (capability gaps), [PENDING_ITEMS.md](PENDING_ITEMS.md) (session state).

## Priority 0 — finish the current work stream

1. **Commit the 2026-12-09 changes** (all currently uncommitted on `main`). Suggested split:
   - `security: ownership checks, answer masking, rate-limit hardening, banned-user enforcement`
     (routers, `ownership.ts`, `trpc.ts`, `rate-limit.ts`, `db/index.ts`, cron/upload routes,
     `.env.example`, new e2e/integration specs)
   - `deps: upgrade stack to clear all audit vulnerabilities` (`package.json`, lockfile,
     zod-v4 code fixes, `vite` devDependency, overrides, removed `@auth/drizzle-adapter`,
     deleted `package-lock.json`)
   - `ci: fix e2e job, DB URLs, seeding; remove broken tablesFilter` (`.github/workflows/ci.yml`,
     `drizzle.config.ts`, `schema.ts` impersonatedBy + comment)
   - `style: prettier across repo` (the 32-file format pass)
   - `docs: architecture, tech debt, flows, pending items` (`docs/`)
2. **Push and watch CI** — the e2e job has never run on GitHub Actions; first run will validate
   the fresh-DB provisioning path (`db:push` → `seed:e2e` → playwright) end to end.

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

7. **Integration-test the remaining 23 routers** (TECH_DEBT §5), starting with the routers that
   received security fixes this session: workshop, wiki, message, file, announcement, gradebook,
   certificate, search. Use `tests/factories.ts` + `createCallerFactory`; assert both the happy
   path and the `FORBIDDEN` path.
8. **Raise coverage thresholds** from 1% to a real gate (suggest 20% statements initially, ratchet
   up quarterly).
9. **E2E for the security-critical flows that lack it**: enrollment-mode enforcement
   (access-key wrong/right, waitlist), announcement/discussion ownership, certificate revocation.
   Follow `e2e/security.spec.ts` patterns (fixture IDs, no hardcoded IDs, web-first assertions).

## Priority 3 — platform maturity

10. ✅ **Migrate lint off `next lint`** (TECH_DEBT §4) — **done 2026-12-10**: `lint`/`lint:fix`
   now run the ESLint CLI (`eslint .` / `eslint . --fix`) against the flat config.
11. **Wire admin impersonation or remove the column expectation**: better-auth 1.7's admin plugin
    now writes `session.impersonatedBy`; either build the admin "impersonate user" flow
    (MISSING_FEATURES §3) or document that the field is unused. If impersonation is built, log it
    to `audit_log`.
12. **Enable better-auth 2FA plugin** (M effort, high trust payoff for an LMS handling minors'
    data in real deployments).
13. **Observability**: Sentry (or OpenTelemetry) + structured server logging; keep the tRPC
    timing middleware but emit metrics.
14. **Schedule the digest cron** via `vercel.json` (or document the external scheduler) —
    TECH_DEBT §7.
15. **Redis-backed rate limiter** when moving beyond a single instance — TECH_DEBT §6.

## Priority 4 — product features (pick per roadmap)

16. General assignments activity (deadline/late policy) — MISSING_FEATURES §1.
17. Bulk roster CSV import + gradebook export — §1 (quick wins for real courses).
18. Student calendar/deadline view — §2.
19. Account deletion + data export (compliance) — §3.
20. Announcement scheduling — §1 (small).

## Housekeeping rules for future agents

- Run `pnpm typecheck && pnpm lint && pnpm test && pnpm format:check` before every commit;
  `pnpm test:e2e` before touching auth/quiz/learning flows.
- Never `npm`/`npx` for installs; never re-add `tablesFilter`; never `pkill -f "next dev"`.
- Keep `pnpm.overrides` in sync when upgrading (vite must stay an explicit devDependency).
- After better-auth upgrades, diff its schema against `src/server/db/schema.ts` (TECH_DEBT §12).
- Read [PENDING_ITEMS.md](PENDING_ITEMS.md) first — it tracks what is done vs. outstanding.