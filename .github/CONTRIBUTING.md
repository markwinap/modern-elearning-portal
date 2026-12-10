# Contributing

Thanks for your interest in improving the Modern E-Learning Portal!

## Ground rules

- **pnpm only** — never `npm`/`npx` for installs or script runs.
- Read [`AGENTS.md`](../AGENTS.md) (conventions) and [`docs/PENDING_ITEMS.md`](../docs/PENDING_ITEMS.md)
  (current state and open items) before starting work.
- TypeScript is strict: no `any`, no escape hatches. Propagate types end-to-end.
- Server Components by default; `"use client"` only when you need browser APIs, state, or
  handlers. antd components must live inside Client Components.
- All data access goes through tRPC procedures (Zod-validated inputs), never raw SQL or REST
  routes (except better-auth and file uploads).

## Before you open a PR

```bash
pnpm typecheck        # tsc --noEmit
pnpm lint             # ESLint
pnpm format:write     # Prettier (CI checks formatting)
pnpm test             # unit + integration (needs the local Postgres; see AGENTS.md)
pnpm test:e2e         # if you touched auth, quiz, or learning flows
pnpm audit            # must stay at 0 known vulnerabilities
```

## Testing expectations

- New user-facing pages get axe-core coverage in `e2e/accessibility/`.
- New routers with security-relevant mutations get an authorization test
  (`tests/integration/authz.test.ts` patterns + `tests/factories.ts`).
- E2E specs follow `e2e/` conventions: no hardcoded IDs (read `e2e/e2e-fixtures.json`),
  no `waitForTimeout`, web-first assertions, correct Playwright project for the role.

## Dependency changes

- Upgrades must keep `pnpm audit` at 0. If a transitive is stuck, pin it via `pnpm.overrides`
  (see `package.json` and `docs/ARCHITECTURE.md` §7).
- After better-auth upgrades, diff its expected schema against the better-auth tables in
  `src/server/db/schema/auth.ts` (`docs/TECH_DEBT.md` §12).
- Never re-add `tablesFilter` to `drizzle.config.ts` (`docs/TECH_DEBT.md` §1).

## Commit style

Use conventional prefixes (`feat:`, `fix:`, `security:`, `deps:`, `ci:`, `docs:`, `style:`) and
keep one logical change per commit.