import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

interface Fixture {
  courseId: number;
  courseSlug: string;
  activityId: number;
}

const fixturePath = fileURLToPath(
  new URL("./e2e-fixtures.json", import.meta.url),
);
const fixtures: Fixture | null = existsSync(fixturePath)
  ? (JSON.parse(readFileSync(fixturePath, "utf-8")) as Fixture)
  : null;

interface TrpcListQuestionsResponse {
  result?: {
    // superjson wraps the array payload as { json: [...] }
    data?: { json?: Array<{ id: number; correctAnswer: unknown }> };
  };
  error?: { json?: { message?: string } };
}

/** Calls the quiz.listQuestions tRPC query from the browser with the session cookie. */
async function fetchQuestions(
  page: import("@playwright/test").Page,
  activityId: number,
): Promise<TrpcListQuestionsResponse> {
  return page.evaluate(async (id: number) => {
    const input = encodeURIComponent(
      JSON.stringify({ json: { activityId: id } }),
    );
    const response = await fetch(`/api/trpc/quiz.listQuestions?input=${input}`);
    return (await response.json()) as TrpcListQuestionsResponse;
  }, activityId);
}

// Runs authenticated as the course teacher via the "chromium" project's
// storageState (see e2e/auth.setup.ts and playwright.config.ts).
test.describe("security", () => {
  test("teachers are redirected away from admin pages", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("unauthenticated users are redirected to login", async ({ browser }) => {
    // Note: browser.newContext() inherits the project's storageState, so
    // pass an explicitly empty one to get a truly anonymous context.
    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const page = await context.newPage();
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
    await context.close();
  });

  test("the course owner receives full question rows including correctAnswer", async ({
    page,
  }) => {
    if (!fixtures) {
      test.skip();
      return;
    }

    await page.goto("/dashboard");
    const response = await fetchQuestions(page, fixtures.activityId);

    expect(response.error).toBeUndefined();
    const questions = response.result?.data?.json ?? [];
    expect(questions.length).toBeGreaterThan(0);
    // The seeded quiz has three questions, all with an answer key — the
    // owner must see them.
    expect(questions.every((q) => q.correctAnswer != null)).toBe(true);
  });
});
