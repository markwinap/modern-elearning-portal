import react from "@vitejs/plugin-react";
import path from "path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "~": path.join(import.meta.dirname, "src"),
    },
  },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "json-summary", "json"],
      reportsDirectory: "./coverage",
      // Real gate (was decorative 1% until 2026-12-10). Measured baseline:
      // statements 61.2, branches 46.2, functions 56.0, lines 62.5 — keep ~6
      // points of headroom and ratchet up as coverage grows.
      thresholds: {
        statements: 55,
        branches: 40,
        functions: 50,
        lines: 55,
      },
      exclude: [
        "node_modules/",
        "tests/",
        "**/*.config.*",
        "**/*.d.ts",
        "src/server/db/migrations/",
      ],
    },
  },
});
