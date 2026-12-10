import { expect, test, type Page } from "@playwright/test";

/**
 * Account deletion + personal-data export (SUGGESTIONS #19,
 * MISSING_FEATURES §3).
 *
 * Uses a dedicated disposable account created per run (unique email) so the
 * shared E2E users signed in by auth.setup.ts are never touched. The account
 * is anonymized by the procedure under test; both the anonymized row and the
 * re-registered replacement are removed in afterAll on a best-effort basis
 * via the admin plugin. Leftovers are harmless because emails are unique
 * per run.
 */

const PASSWORD = "E2E-account-delete-Password!123";

/** Shared state for cleanup (workers: 1 keeps file order). */
const createdUserIds: string[] = [];

interface TrpcResponse<T> {
  result?: { data?: { json?: T } };
  error?: { json?: { message?: string; code?: number } };
}

// tRPC v11 serializes error codes as JSON-RPC numbers over HTTP — the string
// TRPCError.code exists server-side only. See TRPC_ERROR_CODES_BY_NUMBER in
// @trpc/server; only the codes this spec asserts are listed here.
const TRPC_ERROR_CODES: Record<string, number> = {
  BAD_REQUEST: -32600,
  UNAUTHORIZED: -32001,
};

interface ExportPayload {
  profile?: { email?: string; name?: string };
  enrollments?: unknown[];
  learning?: unknown;
  assessments?: unknown;
  achievements?: unknown;
  communication?: unknown;
}

/**
 * Calls a better-auth endpoint from the browser with the page's session
 * cookie (same pattern as two-factor.spec.ts). The page must already be on
 * the app's origin so the relative fetch resolves.
 */
async function authFetch<T>(
  page: Page,
  path: string,
  options?: { method?: "GET" | "POST"; body?: unknown },
): Promise<{ status: number; body: T }> {
  const method = options?.method ?? "POST";
  const result = await page.evaluate(
    async ({ p, m, b }: { p: string; m: string; b?: unknown }) => {
      const init: RequestInit =
        m === "POST"
          ? {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(b ?? {}),
            }
          : { method: "GET" };
      const response = await fetch(p, init);
      let parsed: unknown = null;
      try {
        parsed = await response.json();
      } catch {
        // Non-JSON body — leave it null.
      }
      return { status: response.status, body: parsed };
    },
    { p: path, m: method, b: options?.body },
  );
  // The browser boundary erases the response shape; callers supply it.
  return { status: result.status, body: result.body as T };
}

/** Calls a tRPC query from the browser with the page's session cookie. */
async function trpcQuery<T>(
  page: Page,
  procedure: string,
  input?: unknown,
): Promise<TrpcResponse<T>> {
  const query =
    input === undefined
      ? ""
      : `?input=${encodeURIComponent(JSON.stringify({ json: input }))}`;
  return page.evaluate(async (url: string) => {
    const response = await fetch(url);
    return (await response.json()) as TrpcResponse<T>;
  }, `/api/trpc/${procedure}${query}`);
}

/** Calls a tRPC mutation from the browser with the page's session cookie. */
async function trpcMutation<T>(
  page: Page,
  procedure: string,
  input: unknown,
): Promise<TrpcResponse<T>> {
  return page.evaluate(
    async ({ procedure: proc, input: inp }) => {
      const response = await fetch(`/api/trpc/${proc}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: inp }),
      });
      return (await response.json()) as TrpcResponse<T>;
    },
    { procedure, input },
  );
}

test.describe.serial("account deletion and data export", () => {
  test("exports data, rejects a wrong password, then deletes the account", async ({
    page,
  }) => {
    const email = `e2e-delete-${Date.now()}@example.com`;

    // Land on the app first so the relative-URL fetches below are same-origin.
    await page.goto("/");

    const signUp = await authFetch<unknown>(page, "/api/auth/sign-up/email", {
      body: { name: "E2E Delete", email, password: PASSWORD },
    });
    expect(signUp.status).toBeLessThan(300);

    const signIn = await authFetch<unknown>(page, "/api/auth/sign-in/email", {
      body: { email, password: PASSWORD },
    });
    expect(signIn.status).toBe(200);

    const sessionRes = await authFetch<{ user?: { id?: string } }>(
      page,
      "/api/auth/get-session",
      { method: "GET" },
    );
    expect(sessionRes.status).toBe(200);
    const userId = sessionRes.body.user?.id;
    expect(userId).toBeTruthy();
    createdUserIds.push(userId!);

    // The profile UI offers the export and (for non-admins) the danger zone.
    await page.goto("/profile");
    await expect(
      page.getByRole("button", { name: "Export my data" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Delete my account" }),
    ).toBeVisible();

    // The export contains this account's own data.
    const exported = await trpcQuery<ExportPayload>(page, "user.exportData");
    expect(exported.error).toBeUndefined();
    expect(exported.result?.data?.json?.profile?.email).toBe(email);
    expect(exported.result?.data?.json?.learning).toBeDefined();
    expect(exported.result?.data?.json?.achievements).toBeDefined();

    // A wrong password is rejected and the account survives.
    const wrong = await trpcMutation<{ deleted: boolean }>(
      page,
      "user.deleteAccount",
      { password: "Not-The-Password!1" },
    );
    expect(wrong.result).toBeUndefined();
    expect(wrong.error?.json?.code).toBe(TRPC_ERROR_CODES.BAD_REQUEST);

    // The correct password deletes (anonymizes) the account.
    const deleted = await trpcMutation<{ deleted: boolean }>(
      page,
      "user.deleteAccount",
      { password: PASSWORD },
    );
    expect(deleted.error).toBeUndefined();
    expect(deleted.result?.data?.json?.deleted).toBe(true);

    // The session is dead: the account can never sign in again.
    const afterDelete = await authFetch<{ user?: { id?: string } }>(
      page,
      "/api/auth/get-session",
      { method: "GET" },
    );
    expect(afterDelete.body?.user).toBeUndefined();

    // The email is freed for re-registration.
    const reSignUp = await authFetch<unknown>(page, "/api/auth/sign-up/email", {
      body: { name: "E2E Delete Reborn", email, password: PASSWORD },
    });
    expect(reSignUp.status).toBeLessThan(300);
    const reSignIn = await authFetch<unknown>(page, "/api/auth/sign-in/email", {
      body: { email, password: PASSWORD },
    });
    expect(reSignIn.status).toBe(200);
    const rebornSession = await authFetch<{ user?: { id?: string } }>(
      page,
      "/api/auth/get-session",
      { method: "GET" },
    );
    const rebornId = rebornSession.body.user?.id;
    expect(rebornId).toBeTruthy();
    createdUserIds.push(rebornId!);
  });
});

test.afterAll(async ({ browser }) => {
  if (createdUserIds.length === 0) return;
  const adminEmail = process.env.E2E_ADMIN_EMAIL;
  const adminPassword = process.env.E2E_ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword) {
    console.warn(
      "account-deletion e2e cleanup skipped: E2E_ADMIN_EMAIL/E2E_ADMIN_PASSWORD not set",
    );
    return;
  }
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto("/");
    const signIn = await authFetch<unknown>(page, "/api/auth/sign-in/email", {
      body: { email: adminEmail, password: adminPassword },
    });
    expect(signIn.status).toBe(200);
    for (const userId of createdUserIds) {
      const removed = await authFetch<{ success?: boolean }>(
        page,
        "/api/auth/admin/remove-user",
        { body: { userId } },
      );
      expect(removed.status).toBe(200);
    }
  } catch (error) {
    // Best-effort cleanup: a leftover account is harmless (unique email).
    console.warn(`account-deletion e2e cleanup failed: ${String(error)}`);
  } finally {
    await context.close();
  }
});
