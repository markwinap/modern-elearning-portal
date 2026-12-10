import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test, type Page } from "@playwright/test";

interface Fixtures {
  studentId: string;
}

const fixturePath = fileURLToPath(
  new URL("../e2e-fixtures.json", import.meta.url),
);
const fixtures: Fixtures | null = existsSync(fixturePath)
  ? (JSON.parse(readFileSync(fixturePath, "utf-8")) as Fixtures)
  : null;

// Runs authenticated as an admin via the "chromium-admin" project's
// storageState (see e2e/auth.setup.ts and playwright.config.ts). The
// non-admin FORBIDDEN case gets its own context loaded with the teacher's
// saved auth state.
const teacherAuthFile = "e2e/.auth/teacher.json";

/** Shape of the better-auth `/api/auth/get-session` response (subset). */
interface SessionResponse {
  user?: { id: string; email?: string; role?: string };
  session?: { id?: string; impersonatedBy?: string | null } | null;
}

/** Response of POST /api/auth/admin/impersonate-user (subset). */
interface ImpersonateResponse {
  session?: { id?: string; impersonatedBy?: string | null };
  user?: { id: string; email?: string };
}

interface AuthErrorBody {
  code?: string;
  message?: string;
}

interface AuthFetchResult<T> {
  status: number;
  body: T;
}

interface AuditLogRow {
  id: number;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  actorId: string | null;
}

interface AuditListResponse {
  logs: AuditLogRow[];
  total: number;
}

interface TrpcResponse<T> {
  result?: { data?: { json?: T } };
  error?: { json?: { message?: string; code?: number } };
}

/**
 * Calls a same-origin better-auth endpoint from the browser with the page's
 * session cookie. Errors serialize as `{ code, message }` JSON with the
 * endpoint's HTTP status (better-call's toResponse).
 */
async function authFetch<T>(
  page: Page,
  path: string,
  init?: { method: "POST"; headers?: Record<string, string>; body?: unknown },
): Promise<AuthFetchResult<T>> {
  const result = await page.evaluate(
    async ({ path: p, init: i }: { path: string; init?: unknown }) => {
      const response = await fetch(p, i as RequestInit | undefined);
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        // Empty or non-JSON body — leave it null.
      }
      return { status: response.status, body };
    },
    { path, init },
  );
  // The browser boundary erases the response shape; callers supply it.
  return { status: result.status, body: result.body as T };
}

/** Calls a tRPC query from the browser (superjson-wrapped input). */
async function trpcQuery<T>(
  page: Page,
  procedure: string,
  input: unknown,
): Promise<TrpcResponse<T>> {
  const serialized = encodeURIComponent(JSON.stringify({ json: input }));
  return page.evaluate(async (url: string) => {
    const response = await fetch(url);
    return (await response.json()) as TrpcResponse<T>;
  }, `/api/trpc/${procedure}?input=${serialized}`);
}

/** POSTs to an admin endpoint as JSON with the page's session cookie. */
function postAdminEndpoint<T>(
  page: Page,
  path: string,
  body?: unknown,
): Promise<AuthFetchResult<T>> {
  return authFetch<T>(page, path, {
    method: "POST",
    // better-auth's router rejects non-JSON media types with 415 and parses
    // JSON bodies eagerly, so the header is required and the body must be at
    // least `{}` even for endpoints that take no input.
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
}

test.describe("admin impersonation", () => {
  test("impersonating a student swaps the session and the banner stops it", async ({
    page,
  }) => {
    if (!fixtures) {
      test.skip();
      return;
    }
    await page.goto("/admin/users");

    // Remember who the admin is before the cookie swap.
    const before = await authFetch<SessionResponse>(
      page,
      "/api/auth/get-session",
    );
    expect(before.status).toBe(200);
    const adminId = before.body.user?.id;
    expect(adminId).toBeTruthy();

    // Impersonate via the API — the same call the users-table button makes.
    const impersonated = await postAdminEndpoint<ImpersonateResponse>(
      page,
      "/api/auth/admin/impersonate-user",
      { userId: fixtures.studentId },
    );
    expect(impersonated.status).toBe(200);
    expect(impersonated.body.session?.impersonatedBy).toBe(adminId);
    expect(impersonated.body.user?.id).toBe(fixtures.studentId);

    // The session cookie now belongs to the student: the dashboard shows the
    // impersonation banner with the impersonated user's name. The banner text
    // is server-rendered, so wait for the header's post-hydration unread-count
    // query to fire before clicking — a pre-hydration click would be silently
    // dropped (see e2e/admin/learning-paths.spec.ts for the pattern).
    const unreadCount = page.waitForResponse((r) =>
      r.url().includes("notification.getUnreadCount"),
    );
    await page.goto("/dashboard");
    await unreadCount;
    await expect(page.getByText("You are viewing the portal as")).toBeVisible();

    // Stopping through the banner button restores the admin session and
    // navigates back to the admin area (full page navigation).
    await page.getByRole("button", { name: "Stop impersonation" }).click();
    await expect(page).toHaveURL(/\/admin\/users$/);

    const after = await authFetch<SessionResponse>(
      page,
      "/api/auth/get-session",
    );
    expect(after.status).toBe(200);
    expect(after.body.user?.id).toBe(adminId);
    expect(after.body.session?.impersonatedBy).toBeFalsy();
  });

  test("impersonation and stopping are audit-logged", async ({ page }) => {
    if (!fixtures) {
      test.skip();
      return;
    }
    await page.goto("/admin/users");

    const before = await authFetch<SessionResponse>(
      page,
      "/api/auth/get-session",
    );
    const adminId = before.body.user?.id;
    expect(adminId).toBeTruthy();

    // Impersonate, then stop — both via the API so the flow is deterministic.
    const impersonated = await postAdminEndpoint<ImpersonateResponse>(
      page,
      "/api/auth/admin/impersonate-user",
      { userId: fixtures.studentId },
    );
    expect(impersonated.status).toBe(200);

    const stopped = await postAdminEndpoint<unknown>(
      page,
      "/api/auth/admin/stop-impersonating",
    );
    expect(stopped.status).toBe(200);

    // audit.list is admin-only; the page cookie is the admin's own again.
    // The newest matching rows must be from this run.
    const started = await trpcQuery<AuditListResponse>(page, "audit.list", {
      action: "admin.impersonate",
      limit: 5,
    });
    const startedLogs = started.result?.data?.json?.logs ?? [];
    expect(startedLogs.length).toBeGreaterThan(0);
    const [startedRow] = startedLogs;
    expect(startedRow?.action).toBe("admin.impersonate");
    expect(startedRow?.actorId).toBe(adminId);
    expect(startedRow?.resourceId).toBe(fixtures.studentId);

    const stoppedLogs = await trpcQuery<AuditListResponse>(page, "audit.list", {
      action: "stop_impersonate",
      limit: 5,
    });
    const stoppedRows = stoppedLogs.result?.data?.json?.logs ?? [];
    expect(stoppedRows.length).toBeGreaterThan(0);
    const [stoppedRow] = stoppedRows;
    expect(stoppedRow?.action).toBe("admin.stop_impersonate");
    expect(stoppedRow?.actorId).toBe(adminId);
    expect(stoppedRow?.resourceId).toBe(fixtures.studentId);
  });

  test("a non-admin cannot impersonate users", async ({ browser }) => {
    if (!fixtures) {
      test.skip();
      return;
    }
    const context = await browser.newContext({ storageState: teacherAuthFile });
    const teacherPage = await context.newPage();
    await teacherPage.goto("/dashboard");

    const response = await postAdminEndpoint<AuthErrorBody>(
      teacherPage,
      "/api/auth/admin/impersonate-user",
      { userId: fixtures.studentId },
    );
    expect(response.status).toBe(403);
    expect(response.body.code).toBe("YOU_ARE_NOT_ALLOWED_TO_IMPERSONATE_USERS");

    await context.close();
  });

  test("admins cannot impersonate other admins", async ({ page }) => {
    await page.goto("/admin/users");

    const before = await authFetch<SessionResponse>(
      page,
      "/api/auth/get-session",
    );
    const adminId = before.body.user?.id;
    expect(adminId).toBeTruthy();

    // Targeting any admin (here: the caller themself) is rejected by the
    // plugin's adminRoles guard.
    const response = await postAdminEndpoint<AuthErrorBody>(
      page,
      "/api/auth/admin/impersonate-user",
      { userId: adminId },
    );
    expect(response.status).toBe(403);
    expect(response.body.code).toBe("YOU_CANNOT_IMPERSONATE_ADMINS");
  });

  test("impersonating a missing user returns 404", async ({ page }) => {
    await page.goto("/admin/users");

    const response = await postAdminEndpoint<AuthErrorBody>(
      page,
      "/api/auth/admin/impersonate-user",
      { userId: "no-such-user-id" },
    );
    expect(response.status).toBe(404);
    expect(response.body.code).toBe("USER_NOT_FOUND");
  });
});
