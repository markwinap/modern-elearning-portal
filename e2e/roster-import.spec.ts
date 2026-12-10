import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

/**
 * Roster CSV import + gradebook export (SUGGESTIONS #17).
 *
 * Runs authenticated as the E2E teacher via the "chromium" project's
 * storageState. The import test uses the already-enrolled E2E student
 * (skipped) plus an unknown email (error) so no rows are created — the
 * enroll happy path is covered by tests/integration/rosterImport.test.ts.
 */

interface Fixtures {
  courseId: number;
}

const fixturePath = fileURLToPath(
  new URL("./e2e-fixtures.json", import.meta.url),
);
const fixtures: Fixtures | null = existsSync(fixturePath)
  ? (JSON.parse(readFileSync(fixturePath, "utf-8")) as Fixtures)
  : null;

test.describe("roster import & gradebook export", () => {
  test.skip(!fixtures, "e2e-fixtures.json missing — run pnpm seed:e2e");

  test("imports a roster CSV and reports skipped/unknown rows", async ({
    page,
  }) => {
    const studentEmail = process.env.E2E_STUDENT_EMAIL;
    test.skip(!studentEmail, "E2E_STUDENT_EMAIL not set");

    // Wait for hydration before clicking — the SSR markup renders the button
    // before the client handler is attached. The header's post-hydration
    // unread-count query is the deterministic signal (see
    // e2e/admin/learning-paths.spec.ts for the pattern).
    const unreadCount = page.waitForResponse((r) =>
      r.url().includes("notification.getUnreadCount"),
    );
    await page.goto(`/teach/courses/${fixtures?.courseId}/students`);
    await unreadCount;
    await page.getByRole("button", { name: "Import Roster" }).click();

    const modal = page.getByRole("dialog");
    await expect(modal).toBeVisible();

    const csv = [
      `${studentEmail},E2E Student`,
      `ghost-${Date.now()}@example.com,Nobody`,
    ].join("\n");
    await modal.locator('input[type="file"]').setInputFiles({
      name: "roster.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });

    await modal.getByRole("button", { name: "Import", exact: true }).click();

    await expect(
      modal.getByText("Enrolled 0, skipped 1, 1 error"),
    ).toBeVisible();
    await expect(modal.getByText("No account with this email")).toBeVisible();
  });

  test("exports the gradebook as CSV", async ({ page }) => {
    // Wait for hydration before clicking the export button (the SSR markup
    // renders it before the client handler is attached).
    const unreadCount = page.waitForResponse((r) =>
      r.url().includes("notification.getUnreadCount"),
    );
    await page.goto(`/teach/courses/${fixtures?.courseId}/gradebook`);
    await unreadCount;

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export CSV" }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toBe(
      `gradebook-course-${fixtures?.courseId}.csv`,
    );
  });
});
