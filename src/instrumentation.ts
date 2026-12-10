import * as Sentry from "@sentry/nextjs";

/**
 * Server-side Sentry initialization (SUGGESTIONS #13).
 *
 * Runs once per server instance in the Node.js and edge runtimes. No-op when
 * SENTRY_DSN is unset (local dev / CI), so nothing is sent unless a project
 * is configured. `onRequestError` reports unhandled errors from nested React
 * Server Components that the build-time instrumentation cannot wrap.
 */
export async function register() {
  if (
    !process.env.SENTRY_DSN ||
    (process.env.NEXT_RUNTIME !== "nodejs" &&
      process.env.NEXT_RUNTIME !== "edge")
  ) {
    return;
  }

  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV,
    // Sample a small fraction of transactions for performance tracing.
    tracesSampleRate: 0.1,
    // Don't auto-populate user fields from instrumentation — this LMS may
    // handle minors' data in real deployments. (Explicit, opaque user ids
    // set in the tRPC error helper are unaffected.)
    dataCollection: { userInfo: false },
  });
}

/** Next.js instrumentation hook: errors from nested RSCs and route handlers. */
export const onRequestError = Sentry.captureRequestError;
