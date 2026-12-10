import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

interface Fixture {
  courseSlug: string;
  assignmentActivityId: number;
}

const fixturePath = fileURLToPath(
  new URL("../e2e-fixtures.json", import.meta.url),
);
const fixtures: Fixture | null = existsSync(fixturePath)
  ? (JSON.parse(readFileSync(fixturePath, "utf-8")) as Fixture)
  : null;

const SUBMISSION_TEXT = "My E2E reflection submission.";

/**
 * Learner assignment submission flow (SUGGESTIONS #16).
 *
 * Runs authenticated as the seeded student via the "chromium-student"
 * project's storageState. The seeded assignment accepts late submissions
 * and has no submission cap, so repeated runs keep working; the reset
 * script clears prior submissions between full suites.
 */
test.describe("assignment submission", () => {
  test("submit text work and see it back", async ({ page }) => {
    if (!fixtures) {
      test.skip();
      return;
    }

    await page.goto(
      `/courses/${fixtures.courseSlug}/learn/${fixtures.assignmentActivityId}`,
    );

    // Instructions card renders the seeded instructions.
    await expect(page.locator("text=Instructions").first()).toBeVisible();
    await expect(
      page
        .getByText("Write a short reflection on the course material.")
        .first(),
    ).toBeVisible();

    // Submission form is present; Submit stays disabled until there is work.
    await expect(page.locator("text=Submit your work")).toBeVisible();
    const submitButton = page.getByRole("button", {
      name: "Submit",
      exact: true,
    });
    await expect(submitButton).toBeDisabled();

    // Type into the markdown editor (contenteditable region).
    const editor = page.locator('[contenteditable="true"]').first();
    await editor.click();
    await page.keyboard.type(SUBMISSION_TEXT);
    await expect(submitButton).toBeEnabled();

    await submitButton.click();
    await expect(page.getByText("Submission saved!")).toBeVisible();

    // The latest submission card shows the submitted work.
    await expect(page.locator("text=Your latest submission")).toBeVisible();
    await expect(page.getByText(SUBMISSION_TEXT).first()).toBeVisible();
  });
});
