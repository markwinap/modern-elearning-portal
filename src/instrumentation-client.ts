import * as Sentry from "@sentry/nextjs";

/**
 * Client-side Sentry initialization (SUGGESTIONS #13).
 *
 * Injected into the client bundle at build time by the Sentry webpack plugin
 * (see `withSentryConfig` in next.config.js). No-op when
 * NEXT_PUBLIC_SENTRY_DSN is unset. The DSN is public by design — it only
 * permits sending events, not reading them.
 */
if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    environment: process.env.NODE_ENV,
    tracesSampleRate: 0.1,
    // Don't auto-populate user fields — see src/instrumentation.ts.
    dataCollection: { userInfo: false },
  });
}

/** Reports App Router navigations for performance tracing. */
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
