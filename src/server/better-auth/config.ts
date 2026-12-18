import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin, twoFactor } from "better-auth/plugins";

import { env } from "~/env";
import { db } from "~/server/db";
import {
  account,
  session,
  twoFactor as twoFactorTable,
  user,
  verification,
} from "~/server/db/schema";
import { logAuditEvent } from "~/server/lib/audit";
import { sendEmail } from "~/server/lib/email";
import {
  renderPasswordResetEmail,
  renderVerificationEmail,
} from "~/server/lib/email/templates";

interface EmailCallbackPayload {
  user: {
    id: string;
    name: string;
    email: string;
  };
  url: string;
  token?: string;
}

interface SessionRowForAudit {
  id: string;
  userId: string;
  impersonatedBy?: unknown;
}

/**
 * Audit trail for admin impersonation (SUGGESTIONS #11). The better-auth admin
 * plugin creates sessions with `impersonatedBy` set while an admin impersonates
 * a user, and deletes them when the impersonation ends; these database hooks
 * turn both into `audit_log` entries. Audit failures are logged but never block
 * the auth flow — a missing audit row must not lock an admin out of session
 * management (or a user out of logging out).
 */
async function auditImpersonationSession(
  action: string,
  sessionRow: SessionRowForAudit,
  headers?: Headers,
): Promise<void> {
  const { impersonatedBy } = sessionRow;
  if (typeof impersonatedBy !== "string") return;
  try {
    await logAuditEvent(
      { session: null, headers: headers ?? new Headers() },
      {
        action,
        actorId: impersonatedBy,
        resourceType: "user",
        resourceId: sessionRow.userId,
        metadata: { sessionId: sessionRow.id },
      },
    );
  } catch (error) {
    console.error(`Failed to write audit event "${action}"`, error);
  }
}

export const auth = betterAuth({
  // Resolve the base URL from the incoming request instead of hardcoding it, so
  // auth works on the Vercel production domain, every preview deployment, and
  // localhost in dev. `allowedHosts` is an allowlist of host patterns (wildcards
  // supported); requests from any other host fall back to NEXT_PUBLIC_APP_URL.
  // See better-auth's DynamicBaseURLConfig.
  baseURL: {
    allowedHosts: ["*.vercel.app"],
    protocol: "https",
    fallback: env.NEXT_PUBLIC_APP_URL,
  },
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user, session, account, verification, twoFactor: twoFactorTable },
  }),
  plugins: [
    admin({ defaultRole: "student" }),
    // Opt-in TOTP 2FA (SUGGESTIONS #12): users enable it from their profile;
    // email OTP is not configured, so only the TOTP method is offered.
    twoFactor({ issuer: "Modern E-Learning Portal" }),
  ],
  databaseHooks: {
    session: {
      create: {
        // Fires on every session creation; only impersonation sessions carry
        // `impersonatedBy`, so ordinary sign-ins are a cheap no-op.
        after: async (sessionRow, context) => {
          await auditImpersonationSession(
            "admin.impersonate",
            sessionRow,
            context?.headers,
          );
        },
      },
      delete: {
        // Fires on every session deletion (logout, stop-impersonating, ban,
        // password change); only impersonation sessions are audit-logged.
        after: async (sessionRow) => {
          await auditImpersonationSession("admin.stop_impersonate", sessionRow);
        },
      },
    },
  },
  emailAndPassword: {
    enabled: true,
    sendVerificationEmail: async ({ user, url }: EmailCallbackPayload) => {
      const { html, subject, text } = renderVerificationEmail({
        name: user.name,
        url,
      });
      await sendEmail({
        emailType: "verification",
        to: user.email,
        subject,
        html,
        text,
        userId: user.id,
      });
    },
    sendResetPasswordEmail: async ({ user, url }: EmailCallbackPayload) => {
      const { html, subject, text } = renderPasswordResetEmail({
        name: user.name,
        url,
      });
      await sendEmail({
        emailType: "password_reset",
        to: user.email,
        subject,
        html,
        text,
        userId: user.id,
      });
    },
  },
  socialProviders: {
    github: {
      clientId: env.BETTER_AUTH_GITHUB_CLIENT_ID,
      clientSecret: env.BETTER_AUTH_GITHUB_CLIENT_SECRET,
      // No explicit redirectURI: better-auth derives it from the resolved
      // (dynamic) baseURL, so the OAuth callback matches the request's domain.
    },
  },
  // trustedOrigins is derived from baseURL.allowedHosts plus the fallback
  // origin, so it is intentionally not hardcoded here.
  rateLimit: {
    enabled: env.NODE_ENV === "production",
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/*": { window: 60, max: 10 },
      "/sign-up/*": { window: 60, max: 10 },
      "/forget-password": { window: 60, max: 5 },
      "/api/auth/callback/*": { window: 60, max: 20 },
    },
  },
  advanced: {
    useSecureCookies: env.NODE_ENV === "production",
    disableCSRFCheck: false,
    disableOriginCheck: false,
  },
});

export type Session = typeof auth.$Infer.Session;
