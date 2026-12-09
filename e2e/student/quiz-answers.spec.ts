import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

interface Fixture {
  courseId: number;
  courseSlug: string;
  activityId: number;
}

const fixturePath = fileURLToPath(
  new URL("../e2e-fixtures.json", import.meta.url),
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

// Runs authenticated as the enrolled student via the "chromium-student"
// project's storageState (see e2e/auth.setup.ts and playwright.config.ts).
test.describe("student quiz answer protection", () => {
  test("quiz question API responses omit correctAnswer for students", async ({
    page,
  }) => {
    if (!fixtures) {
      test.skip();
      return;
    }

    // Establishes the page origin so the fetch below carries the session cookie.
    await page.goto("/dashboard");

    const response = await page.evaluate(async (id: number) => {
      const input = encodeURIComponent(
        JSON.stringify({ json: { activityId: id } }),
      );
      const r = await fetch(`/api/trpc/quiz.listQuestions?input=${input}`);
      return (await r.json()) as TrpcListQuestionsResponse;
    }, fixtures.activityId);

    expect(response.error).toBeUndefined();
    const questions = response.result?.data?.json ?? [];
    expect(questions.length).toBeGreaterThan(0);
    // Students must never receive the answer key — the server strips it.
    for (const question of questions) {
      expect(question.correctAnswer).toBeNull();
    }
  });

  test("learn page HTML does not embed the quiz answer key", async ({
    page,
  }) => {
    if (!fixtures) {
      test.skip();
      return;
    }

    await page.goto(
      `/courses/${fixtures.courseSlug}/learn/${fixtures.activityId}`,
    );
    await expect(
      page
        .locator("text=Quiz Overview")
        .or(page.locator("text=No attempts remaining"))
        .or(page.locator("text=Resume Quiz"))
        .first(),
    ).toBeVisible();

    // The "capital of France" question's answer ("Paris") is also a visible
    // option, so instead assert the true/false answer key never appears as a
    // standalone data value in the server-rendered payload. The RSC flight
    // data must not carry correctAnswer fields at all.
    const html = await page.content();
    expect(html).not.toContain('"correctAnswer"');
  });
});
