"use client";

/**
 * Global error boundary for errors thrown in the root layout or providers.
 *
 * Next.js requires this file to render its own <html>/<body> because it
 * replaces the root layout when that fails — so it must not depend on the
 * app's providers (antd registry, theme, tRPC). Keep it dependency-free.
 * Rendering errors are reported to Sentry automatically once the browser
 * SDK is initialized (see src/instrumentation-client.ts).
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily:
            "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
          background: "#f5f5f5",
        }}
      >
        <main
          style={{
            maxWidth: 480,
            padding: 32,
            textAlign: "center",
            background: "#fff",
            borderRadius: 8,
            boxShadow: "0 2px 8px rgba(0, 0, 0, 0.06)",
          }}
        >
          <h1 style={{ fontSize: 24, margin: "0 0 8px" }}>
            Something went wrong
          </h1>
          <p style={{ color: "#666", margin: "0 0 24px" }}>
            An unexpected error occurred. You can try again, or come back later.
          </p>
          {process.env.NODE_ENV === "development" && (
            <pre
              style={{
                textAlign: "left",
                fontSize: 12,
                color: "#a8071a",
                background: "#fff1f0",
                padding: 12,
                borderRadius: 4,
                overflow: "auto",
                whiteSpace: "pre-wrap",
              }}
            >
              {error.message}
            </pre>
          )}
          <button
            type="button"
            onClick={reset}
            style={{
              padding: "8px 24px",
              fontSize: 14,
              color: "#fff",
              background: "#1677ff",
              border: "none",
              borderRadius: 6,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
