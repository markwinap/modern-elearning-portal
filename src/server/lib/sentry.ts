import { TRPCError } from "@trpc/server";

/**
 * Sentry error capture helpers (SUGGESTIONS #13).
 *
 * The SDK is initialized in `src/instrumentation.ts` / `src/instrumentation-client.ts`
 * and is a no-op when `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` are unset, so the
 * lazy import below is cheap and safe in tests and local dev.
 */

/**
 * tRPC codes that represent expected client or flow outcomes (validation,
 * authz, rate limits, …). Only INTERNAL_SERVER_ERROR is reported from a
 * TRPCError; every non-TRPCError throw is unexpected by definition.
 */
const EXPECTED_ERROR_CODES: ReadonlySet<string> = new Set([
  "BAD_REQUEST",
  "CLIENT_CLOSED_REQUEST",
  "CONFLICT",
  "FORBIDDEN",
  "METHOD_NOT_SUPPORTED",
  "NOT_FOUND",
  "PARSE_ERROR",
  "PAYLOAD_TOO_LARGE",
  "PAYMENT_REQUIRED",
  "PRECONDITION_FAILED",
  "PRECONDITION_REQUIRED",
  "TIMEOUT",
  "TOO_MANY_REQUESTS",
  "UNAUTHORIZED",
  "UNPROCESSABLE_CONTENT",
  "UNSUPPORTED_MEDIA_TYPE",
]);

export interface SentryErrorContext {
  /** tRPC procedure path (e.g. `courseRouter.byId`). */
  procedure?: string;
  /** `query` | `mutation` | `subscription`. */
  type?: string;
  /** Signed-in user id, or `anonymous`. */
  userId?: string;
}

/**
 * Reports an error to Sentry unless it is an expected tRPC outcome.
 *
 * Fire-and-forget by design: capture never throws and never blocks the
 * caller (error reporting must not break the request it decorates).
 */
export function captureUnexpectedError(
  error: unknown,
  context: SentryErrorContext = {},
): void {
  // Expected client/flow outcomes are not reported; INTERNAL_SERVER_ERROR
  // and every non-TRPCError throw are unexpected by definition.
  if (error instanceof TRPCError && EXPECTED_ERROR_CODES.has(error.code)) {
    return;
  }
  // No DSN configured (local dev, tests) — the SDK would be a no-op anyway,
  // and skipping keeps @sentry/nextjs out of the module graph entirely.
  if (!process.env.SENTRY_DSN) return;

  void (async () => {
    try {
      const Sentry = await import("@sentry/nextjs");
      Sentry.captureException(error, (scope) => {
        if (context.procedure)
          scope.setTag("trpc.procedure", context.procedure);
        if (context.type) scope.setTag("trpc.type", context.type);
        scope.setUser(context.userId ? { id: context.userId } : null);
        return scope;
      });
    } catch {
      // Reporting must never break the request — swallow silently.
    }
  })();
}
