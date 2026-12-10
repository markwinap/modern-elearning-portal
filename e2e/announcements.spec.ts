import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test, type Browser, type Page } from "@playwright/test";

interface Fixtures {
  courseId: number;
  courseSlug: string;
}

const fixturePath = fileURLToPath(
  new URL("./e2e-fixtures.json", import.meta.url),
);
const fixtures: Fixtures | null = existsSync(fixturePath)
  ? (JSON.parse(readFileSync(fixturePath, "utf-8")) as Fixtures)
  : null;

// Runs authenticated as the E2E teacher via the "chromium" project's
// storageState; the student side gets its own context from the saved auth
// state (see e2e/auth.setup.ts and playwright.config.ts).
const studentAuthFile = "e2e/.auth/student.json";

interface TrpcResponse<T> {
  result?: { data?: { json?: T } };
  error?: { json?: { message?: string; code?: number } };
}

interface AnnouncementRow {
  id: number;
  title: string;
  scheduledAt: string | null;
  expiresAt: string | null;
}

/** Calls a tRPC query from the browser with the page's session cookie. */
async function trpcQuery<T>(
  page: Page,
  procedure: string,
  input: unknown,
): Promise<TrpcResponse<T>> {
  const serialized = encodeURIComponent(JSON.stringify({ json: input }));
  return page.evaluate(async (url: string) => {
    const response = await fetch(url);
    return (await response.json()) as TrpcResponse<T>;
  }, `/api/trpc/${procedure}?input=${serialized}`);
}

/** Calls a tRPC mutation from the browser with the page's session cookie. */
async function trpcMutation<T>(
  page: Page,
  procedure: string,
  input: unknown,
): Promise<TrpcResponse<T>> {
  return page.evaluate(
    async ({ procedure: proc, input: inp }) => {
      const response = await fetch(`/api/trpc/${proc}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: inp }),
      });
      return (await response.json()) as TrpcResponse<T>;
    },
    { procedure, input },
  );
}

/** A page signed in as the E2E student, parked on an origin-bound page. */
async function newStudentPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ storageState: studentAuthFile });
  const page = await context.newPage();
  await page.goto("/dashboard");
  return page;
}

test.describe("announcement scheduling", () => {
  test("scheduled announcements stay hidden from students until published", async ({
    page,
    browser,
  }) => {
    if (!fixtures) {
      test.skip();
      return;
    }

    // Park the teacher page on the app origin so relative fetches resolve.
    await page.goto("/dashboard");

    const stamp = Date.now();
    const immediateTitle = `E2E immediate ${stamp}`;
    const scheduledTitle = `E2E scheduled ${stamp}`;
    const createdIds: number[] = [];

    try {
      const immediate = await trpcMutation<AnnouncementRow>(
        page,
        "announcement.create",
        {
          courseId: fixtures.courseId,
          title: immediateTitle,
          content: "Visible right away.",
        },
      );
      expect(immediate.error).toBeUndefined();
      const immediateId = immediate.result?.data?.json?.id;
      expect(immediateId).toBeDefined();
      createdIds.push(immediateId!);

      const scheduled = await trpcMutation<AnnouncementRow>(
        page,
        "announcement.create",
        {
          courseId: fixtures.courseId,
          title: scheduledTitle,
          content: "Publishes in 24 hours.",
          scheduledAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        },
      );
      expect(scheduled.error).toBeUndefined();
      const scheduledId = scheduled.result?.data?.json?.id;
      expect(scheduledId).toBeDefined();
      createdIds.push(scheduledId!);

      // The teacher sees both rows (management view).
      const teacherRows = await trpcQuery<AnnouncementRow[]>(
        page,
        "announcement.listByCourse",
        { courseId: fixtures.courseId },
      );
      const teacherTitles = (teacherRows.result?.data?.json ?? []).map(
        (row) => row.title,
      );
      expect(teacherTitles).toContain(immediateTitle);
      expect(teacherTitles).toContain(scheduledTitle);

      // The enrolled student sees only the immediate one.
      const studentPage = await newStudentPage(browser);
      const studentRows = await trpcQuery<AnnouncementRow[]>(
        studentPage,
        "announcement.listByCourse",
        { courseId: fixtures.courseId },
      );
      const studentTitles = (studentRows.result?.data?.json ?? []).map(
        (row) => row.title,
      );
      expect(studentTitles).toContain(immediateTitle);
      expect(studentTitles).not.toContain(scheduledTitle);
      await studentPage.context().close();

      // The teacher UI marks the scheduled announcement.
      await page.goto(`/teach/courses/${fixtures.courseId}/announcements`);
      await expect(
        page.getByText(scheduledTitle, { exact: true }),
      ).toBeVisible();
      await expect(page.getByText("Scheduled", { exact: true })).toBeVisible();
      await expect(
        page.getByText(immediateTitle, { exact: true }),
      ).toBeVisible();
    } finally {
      // Best-effort cleanup so seeded-course announcements don't accumulate.
      for (const id of createdIds) {
        await trpcMutation(page, "announcement.delete", { id });
      }
    }
  });
});
