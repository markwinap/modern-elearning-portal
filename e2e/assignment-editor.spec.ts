import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

interface Fixture {
  courseId: number;
  assignmentActivityId: number;
}

const fixturePath = fileURLToPath(
  new URL("./e2e-fixtures.json", import.meta.url),
);
const fixtures: Fixture | null = existsSync(fixturePath)
  ? (JSON.parse(readFileSync(fixturePath, "utf-8")) as Fixture)
  : null;

/**
 * Teacher-side assignment editor (SUGGESTIONS #16).
 *
 * The seeded "E2E Assignment" activity is pre-configured, so these tests
 * cover rendering of the settings form (with the seeded instructions and
 * late policy) and an idempotent settings save. Re-saving the seeded
 * values keeps the fixture valid for the student submission spec.
 */
test.describe("assignment editor", () => {
  test.beforeEach(async ({ page }) => {
    if (!fixtures) {
      test.skip();
      return;
    }
    // Wait for hydration before interacting — the header's post-hydration
    // unread-count query is the deterministic signal (see
    // e2e/roster-import.spec.ts for the pattern).
    const unreadCount = page.waitForResponse((r) =>
      r.url().includes("notification.getUnreadCount"),
    );
    await page.goto(
      `/teach/courses/${fixtures.courseId}/activities/${fixtures.assignmentActivityId}`,
    );
    await unreadCount;
    // The settings card only renders once the client query resolves, so
    // waiting for it also guarantees the app is hydrated.
    await page
      .getByText("Assignment Settings", { exact: true })
      .first()
      .waitFor();
  });

  test("renders seeded settings and the submissions table", async ({
    page,
  }) => {
    // Seeded instructions render inside the markdown editor.
    await expect(
      page
        .getByText("Write a short reflection on the course material.")
        .first(),
    ).toBeVisible();
    // Seeded late policy label is selected.
    await expect(page.getByText("Accept late submissions")).toBeVisible();
    // Submissions card is present (count depends on prior runs). Anchor the
    // regex so it doesn't also match "Max submissions (blank = unlimited)".
    await expect(page.getByText(/^Submissions \(\d+\)$/)).toBeVisible();
  });

  test("saving settings succeeds", async ({ page }) => {
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Assignment settings saved!")).toBeVisible();
    // Settings remain visible after the save.
    await expect(
      page.getByText("Assignment Settings", { exact: true }),
    ).toBeVisible();
  });
});
