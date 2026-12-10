import { withSentryConfig } from "@sentry/nextjs/config";

/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds. Skip validation while linting so ESLint can run without a populated `.env`.
 */
const isLintCommand = process.argv.includes("lint");

if (!isLintCommand) {
  await import("./src/env.js");
}

/**
 * Sentry event-ingest origins (browser SDK POSTs events to the DSN host).
 * Empty when no DSN is configured, so the CSP stays unchanged by default.
 */
const sentryOrigins = [
  ...new Set(
    [process.env.SENTRY_DSN, process.env.NEXT_PUBLIC_SENTRY_DSN]
      .map((dsn) => {
        try {
          return dsn ? new URL(dsn).origin : null;
        } catch {
          return null;
        }
      })
      .filter((origin) => origin !== null),
  ),
];

/** @type {import("next").NextConfig} */
const config = {
  outputFileTracingRoot: import.meta.dirname,
  poweredByHeader: false,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "*.public.blob.vercel-storage.com" },
      { protocol: "https", hostname: "avatars.githubusercontent.com" },
    ],
  },
  async headers() {
    const isDev = process.env.NODE_ENV === "development";
    const headers = [
      {
        key: "X-Content-Type-Options",
        value: "nosniff",
      },
      {
        key: "X-Frame-Options",
        value: "DENY",
      },
      {
        key: "Referrer-Policy",
        value: "strict-origin-when-cross-origin",
      },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=()",
      },
      {
        key: "Content-Security-Policy",
        value: [
          "default-src 'self'",
          "script-src 'self' 'unsafe-eval' 'unsafe-inline'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob: https://avatars.githubusercontent.com https://*.public.blob.vercel-storage.com",
          "font-src 'self'",
          sentryOrigins.length > 0
            ? `connect-src 'self' ${sentryOrigins.join(" ")}`
            : "connect-src 'self'",
          "frame-ancestors 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          isDev ? "" : "upgrade-insecure-requests",
        ]
          .filter(Boolean)
          .join("; "),
      },
    ];

    if (!isDev) {
      headers.push({
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains; preload",
      });
    }

    return [{ source: "/:path*", headers }];
  },
};

/**
 * Sentry build-time integration (SUGGESTIONS #13): automatic instrumentation
 * of server routes and client bundles + source-map upload.
 *
 * Without SENTRY_AUTH_TOKEN the plugin warns and skips the upload, so local
 * builds and CI stay green until a Sentry project is configured. Org/project
 * only matter for the source-map upload step.
 */
export default withSentryConfig(config, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  telemetry: false,
});
