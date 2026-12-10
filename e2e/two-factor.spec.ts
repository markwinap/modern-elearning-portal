import { createHmac } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";

/**
 * Two-factor authentication (SUGGESTIONS #12).
 *
 * Uses a dedicated disposable account created per run (unique email) so the
 * shared E2E users signed in by auth.setup.ts are never touched — even if
 * this spec crashes midway, teacher/student/admin storage states keep working.
 * The account is deleted in afterAll on a best-effort basis; leftovers are
 * harmless because the email is unique per run.
 */

const PASSWORD = "E2E-2fa-Password!123";

/** Shared state for the serial describe below (workers: 1 keeps file order). */
interface TwoFactorState {
  email: string;
  userId: string;
  /** Base32 TOTP secret parsed from the otpauth URI returned by /enable. */
  secret: string;
  /** One unused backup code (codes are single-use). */
  backupCode: string;
}
const state: { current: TwoFactorState | null } = { current: null };

// --- TOTP helpers (RFC 6238, mirrors better-auth's verifier) --------------

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Decode(input: string): Buffer {
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of input.replace(/=+$/u, "").toUpperCase()) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >>> bits) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

/**
 * Computes the current 6-digit TOTP for a base32 secret (SHA-1, 30s period —
 * the same parameters better-auth verifies with, including its ±1 step
 * window, so boundary crossings are tolerated).
 */
function computeTotp(secretBase32: string): string {
  const counter = Math.floor(Date.now() / 30_000);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", base32Decode(secretBase32))
    .update(buffer)
    .digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const code =
    ((digest[offset]! & 0x7f) << 24) |
    (digest[offset + 1]! << 16) |
    (digest[offset + 2]! << 8) |
    digest[offset + 3]!;
  return String(code % 1_000_000).padStart(6, "0");
}

// --- API helpers -----------------------------------------------------------

interface AuthFetchResult<T> {
  status: number;
  body: T;
}

/**
 * Same-origin request from the browser so session cookies and CSRF pass.
 * Errors serialize as `{ code, message }` JSON with the endpoint's status.
 */
async function authFetch<T>(
  page: Page,
  path: string,
  options?: { method?: "POST" | "GET"; body?: unknown },
): Promise<AuthFetchResult<T>> {
  const method = options?.method ?? "POST";
  const result = await page.evaluate(
    async ({
      path: p,
      method: m,
      body: b,
    }: {
      path: string;
      method: "POST" | "GET";
      body?: unknown;
    }) => {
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
    { path, method, body: options?.body },
  );
  // The browser boundary erases the response shape; callers supply it.
  return { status: result.status, body: result.body as T };
}

/** Signs in through the login form and returns to the 2FA challenge stage. */
async function signInToChallenge(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(
    page.getByRole("heading", { name: "Two-Factor Verification" }),
  ).toBeVisible();
}

test.describe.serial("two-factor authentication", () => {
  test("enables 2FA and signs in with a TOTP code", async ({ page }) => {
    const email = `e2e-2fa-${Date.now()}@example.com`;

    // Land on the app first so the relative-URL fetches below are same-origin.
    await page.goto("/");

    // Provision and enable via the API — the same calls the profile UI makes.
    const signUp = await authFetch<{ user?: { id?: string } }>(
      page,
      "/api/auth/sign-up/email",
      { body: { name: "E2E 2FA", email, password: PASSWORD } },
    );
    expect(signUp.status).toBeLessThan(300);

    const signIn = await authFetch<unknown>(page, "/api/auth/sign-in/email", {
      body: { email, password: PASSWORD },
    });
    expect(signIn.status).toBe(200);

    // Capture the disposable user's id for the admin cleanup in afterAll.
    const sessionRes = await authFetch<{ user?: { id?: string } }>(
      page,
      "/api/auth/get-session",
      { method: "GET" },
    );
    expect(sessionRes.status).toBe(200);
    const userId = sessionRes.body.user?.id;
    expect(userId).toBeTruthy();

    const enable = await authFetch<{
      method?: string;
      totpURI?: string;
      backupCodes?: string[];
    }>(page, "/api/auth/two-factor/enable", {
      body: { password: PASSWORD, method: "totp" },
    });
    expect(enable.status).toBe(200);
    const totpURI = enable.body.totpURI;
    expect(totpURI).toBeTruthy();
    const secret = new URL(String(totpURI)).searchParams.get("secret");
    expect(secret).toBeTruthy();
    const backupCodes = enable.body.backupCodes ?? [];
    expect(backupCodes.length).toBeGreaterThan(0);
    state.current = {
      email,
      userId: String(userId),
      secret: String(secret),
      backupCode: backupCodes[0]!,
    };

    // /enable stores an unverified secret; verifying a code is what flips
    // user.twoFactorEnabled (the same step the profile UI's modal performs).
    const verify = await authFetch<unknown>(
      page,
      "/api/auth/two-factor/verify-totp",
      { body: { code: computeTotp(state.current.secret) } },
    );
    expect(verify.status).toBe(200);

    // The UI challenge: drop the API session, sign in through the form.
    await page.context().clearCookies();
    await signInToChallenge(page, email);
    await page
      .getByLabel("Verification code")
      .fill(computeTotp(state.current.secret));
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("signs in with a backup code", async ({ page }) => {
    test.skip(
      state.current === null,
      "2FA was not enabled by the previous test",
    );
    const { email, backupCode } = state.current!;

    await page.context().clearCookies();
    await signInToChallenge(page, email);
    await page
      .getByRole("button", { name: "Use a backup code instead" })
      .click();
    await page.getByLabel("Backup code").fill(backupCode);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});

test.afterAll(async ({ browser }) => {
  if (!state.current) return;
  const { userId } = state.current;
  const adminEmail = process.env.E2E_ADMIN_EMAIL;
  const adminPassword = process.env.E2E_ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword) {
    console.warn(
      "2FA e2e cleanup skipped: E2E_ADMIN_EMAIL/E2E_ADMIN_PASSWORD not set",
    );
    return;
  }
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto("/");
    // Self-service /delete-user is disabled by default; the admin plugin's
    // remove-user deletes the disposable account (and its sessions) instead.
    const signIn = await authFetch<unknown>(page, "/api/auth/sign-in/email", {
      body: { email: adminEmail, password: adminPassword },
    });
    expect(signIn.status).toBe(200);
    const removed = await authFetch<{ success?: boolean }>(
      page,
      "/api/auth/admin/remove-user",
      { body: { userId } },
    );
    expect(removed.status).toBe(200);
  } catch (error) {
    // Best-effort cleanup: a leftover account is harmless (unique email).
    console.warn(`2FA e2e cleanup failed: ${String(error)}`);
  } finally {
    await context.close();
  }
});
