import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test, type Browser, type Page } from "@playwright/test";

interface Fixtures {
  courseId: number;
  courseSlug: string;
  activityId: number;
  accessCourseId: number;
  accessKey: string;
  studentId: string;
}

const fixturePath = fileURLToPath(
  new URL("./e2e-fixtures.json", import.meta.url),
);
const fixtures: Fixtures | null = existsSync(fixturePath)
  ? (JSON.parse(readFileSync(fixturePath, "utf-8")) as Fixtures)
  : null;

// Tests in this file run under the chromium (teacher) project. Student-side
// actions get their own browser context loaded with the student's saved auth
// state (written by e2e/auth.setup.ts, gitignored).
const studentAuthFile = "e2e/.auth/student.json";

interface TrpcResponse<T> {
  result?: { data?: { json?: T } };
  error?: { json?: { message?: string; code?: number } };
}

interface ExpectedFailure {
  code?: string;
  message?: string;
}

// tRPC v11 serializes error codes as JSON-RPC numbers over HTTP — the string
// TRPCError.code exists server-side only. See TRPC_ERROR_CODES_BY_NUMBER in
// @trpc/server; only the codes this spec asserts are listed here.
const TRPC_ERROR_CODES: Record<string, number> = {
  BAD_REQUEST: -32600,
  UNAUTHORIZED: -32001,
  FORBIDDEN: -32003,
  NOT_FOUND: -32004,
};

/**
 * Calls a tRPC query from the browser with the page's session cookie
 * (superjson-wrapped input, same pattern as security.spec.ts). The page must
 * already be on the app's origin so the relative fetch resolves.
 */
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

function expectTrpcFailure(
  response: TrpcResponse<unknown>,
  expected: ExpectedFailure,
) {
  expect(response.result).toBeUndefined();
  expect(response.error).toBeDefined();
  const errorJson = response.error?.json ?? {};
  if (expected.code) {
    expect(errorJson.code).toBe(TRPC_ERROR_CODES[expected.code]);
  }
  if (expected.message)
    expect(errorJson.message ?? "").toContain(expected.message);
}

/** A page signed in as the E2E student, parked on an origin-bound page. */
async function newStudentPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ storageState: studentAuthFile });
  const page = await context.newPage();
  await page.goto("/dashboard");
  return page;
}

test.describe("enrollment access control", () => {
  // These tests share the seeded student's enrollment in the access-key
  // course, so each one resets that enrollment first; keep workers: 1
  // (playwright.config.ts) so they never interleave.

  test("a wrong access key is rejected", async ({ browser }) => {
    if (!fixtures) {
      test.skip();
      return;
    }
    const studentPage = await newStudentPage(browser);

    const response = await trpcMutation(studentPage, "enrollment.enroll", {
      courseId: fixtures.accessCourseId,
      accessKey: "definitely-not-the-key",
    });
    expectTrpcFailure(response, {
      code: "FORBIDDEN",
      message: "Invalid access key",
    });

    await studentPage.context().close();
  });

  test("the correct access key enrolls the student", async ({ browser }) => {
    if (!fixtures) {
      test.skip();
      return;
    }
    const studentPage = await newStudentPage(browser);

    // Idempotent reset: drop any leftover enrollment from a previous run.
    await trpcMutation(studentPage, "enrollment.unenroll", {
      courseId: fixtures.accessCourseId,
    });
    const enrolled = await trpcMutation<{ id: number; status: string }>(
      studentPage,
      "enrollment.enroll",
      {
        courseId: fixtures.accessCourseId,
        accessKey: fixtures.accessKey,
      },
    );
    expect(enrolled.error).toBeUndefined();
    expect(enrolled.result?.data?.json?.status).toBe("active");

    await studentPage.context().close();
  });

  test("a full course rejects further enrollments", async ({
    page,
    browser,
  }) => {
    if (!fixtures) {
      test.skip();
      return;
    }
    const studentPage = await newStudentPage(browser);

    // Occupy the single seat (the seed sets maxEnrollments: 1).
    await trpcMutation(studentPage, "enrollment.unenroll", {
      courseId: fixtures.accessCourseId,
    });
    const fill = await trpcMutation(studentPage, "enrollment.enroll", {
      courseId: fixtures.accessCourseId,
      accessKey: fixtures.accessKey,
    });
    expect(fill.error).toBeUndefined();

    // The course owner is subject to the capacity limit too. Clear any
    // leftover owner enrollment first so the attempt starts clean.
    await page.goto("/dashboard");
    await trpcMutation(page, "enrollment.unenroll", {
      courseId: fixtures.accessCourseId,
    });
    const blocked = await trpcMutation(page, "enrollment.enroll", {
      courseId: fixtures.accessCourseId,
      accessKey: fixtures.accessKey,
    });
    expectTrpcFailure(blocked, {
      code: "FORBIDDEN",
      message: "Course is full",
    });

    await studentPage.context().close();
  });

  test("waitlisting a student revokes their course access", async ({
    page,
    browser,
  }) => {
    if (!fixtures) {
      test.skip();
      return;
    }
    const studentPage = await newStudentPage(browser);

    await trpcMutation(studentPage, "enrollment.unenroll", {
      courseId: fixtures.accessCourseId,
    });
    const enrolled = await trpcMutation<{ id: number }>(
      studentPage,
      "enrollment.enroll",
      {
        courseId: fixtures.accessCourseId,
        accessKey: fixtures.accessKey,
      },
    );
    const enrollmentId = enrolled.result?.data?.json?.id;
    expect(enrollmentId).toBeDefined();

    // The teacher waitlists the student.
    await page.goto("/dashboard");
    const updated = await trpcMutation(page, "enrollment.updateStatus", {
      enrollmentId,
      status: "waitlisted",
    });
    expect(updated.error).toBeUndefined();

    // The student's enrollment now shows waitlisted...
    const status = await trpcQuery<{ status: string }>(
      studentPage,
      "enrollment.isEnrolled",
      { courseId: fixtures.accessCourseId },
    );
    expect(status.result?.data?.json?.status).toBe("waitlisted");

    // ...and they can no longer start a discussion in the course
    // (assertEnrolled only accepts active/completed enrollments).
    const thread = await trpcMutation(studentPage, "message.createThread", {
      courseId: fixtures.accessCourseId,
      subject: "Should be blocked",
    });
    expectTrpcFailure(thread, { code: "FORBIDDEN" });

    // Leave the course clean for the next run.
    await trpcMutation(studentPage, "enrollment.unenroll", {
      courseId: fixtures.accessCourseId,
    });
    await studentPage.context().close();
  });
});

test.describe("announcement ownership", () => {
  test("only the course teacher can post and remove announcements", async ({
    page,
    browser,
  }) => {
    if (!fixtures) {
      test.skip();
      return;
    }
    const studentPage = await newStudentPage(browser);

    // Students cannot post announcements, even in courses they are enrolled in.
    const studentCreate = await trpcMutation(
      studentPage,
      "announcement.create",
      {
        courseId: fixtures.courseId,
        title: "Student announcement",
        content: "Should be rejected.",
      },
    );
    expectTrpcFailure(studentCreate, { code: "FORBIDDEN" });

    // The teacher posts one.
    await page.goto("/dashboard");
    const created = await trpcMutation<{ id: number }>(
      page,
      "announcement.create",
      {
        courseId: fixtures.courseId,
        title: "Teacher announcement",
        content: "Owners only.",
      },
    );
    expect(created.error).toBeUndefined();
    const announcementId = created.result?.data?.json?.id;
    expect(announcementId).toBeDefined();

    // Students cannot delete it (teacher-only procedure).
    const studentDelete = await trpcMutation(
      studentPage,
      "announcement.delete",
      { id: announcementId },
    );
    expectTrpcFailure(studentDelete, { code: "FORBIDDEN" });

    // The author teacher can.
    const deleted = await trpcMutation(page, "announcement.delete", {
      id: announcementId,
    });
    expect(deleted.error).toBeUndefined();

    await studentPage.context().close();
  });
});

test.describe("discussion ownership", () => {
  test("only the message author can delete a message", async ({
    page,
    browser,
  }) => {
    if (!fixtures) {
      test.skip();
      return;
    }
    const studentPage = await newStudentPage(browser);

    // The enrolled student opens a thread and posts a message.
    const thread = await trpcMutation<{ id: number }>(
      studentPage,
      "message.createThread",
      {
        courseId: fixtures.courseId,
        subject: `E2E security thread ${Date.now()}`,
      },
    );
    const threadId = thread.result?.data?.json?.id;
    expect(threadId).toBeDefined();

    const sent = await trpcMutation<{ id: number }>(
      studentPage,
      "message.sendMessage",
      { threadId, content: "Student message." },
    );
    const messageId = sent.result?.data?.json?.id;
    expect(messageId).toBeDefined();

    // The course teacher cannot delete the student's message.
    await page.goto("/dashboard");
    const teacherDelete = await trpcMutation(page, "message.deleteMessage", {
      messageId,
    });
    expectTrpcFailure(teacherDelete, { code: "FORBIDDEN" });

    // The author can.
    const studentDelete = await trpcMutation(
      studentPage,
      "message.deleteMessage",
      { messageId },
    );
    expect(studentDelete.error).toBeUndefined();

    // The message is gone.
    const remaining = await trpcQuery<unknown[]>(
      studentPage,
      "message.getMessages",
      { threadId },
    );
    expect(remaining.result?.data?.json ?? []).toHaveLength(0);

    await studentPage.context().close();
  });
});

test.describe("certificate revocation", () => {
  test("only the course teacher can revoke, and revocation is public", async ({
    page,
    browser,
  }) => {
    if (!fixtures) {
      test.skip();
      return;
    }
    const studentPage = await newStudentPage(browser);

    // The teacher issues a certificate for the enrolled student.
    await page.goto("/dashboard");
    const issued = await trpcMutation<{
      // issueCertificateForCourse returns { certificate, badgeAssertion } on a
      // fresh issue and the bare certificate row when one already exists.
      certificate?: { serial: string };
      serial?: string;
    } | null>(page, "certificate.issueManual", {
      courseId: fixtures.courseId,
      userId: fixtures.studentId,
    });
    expect(issued.error).toBeUndefined();
    const serial =
      issued.result?.data?.json?.certificate?.serial ??
      issued.result?.data?.json?.serial;
    expect(serial).toBeTruthy();

    // Students cannot revoke.
    const studentRevoke = await trpcMutation(
      studentPage,
      "certificate.revoke",
      { serial },
    );
    expectTrpcFailure(studentRevoke, { code: "FORBIDDEN" });

    // The course teacher can.
    const revoked = await trpcMutation(page, "certificate.revoke", { serial });
    expect(revoked.error).toBeUndefined();

    // Public verification reports the revocation — no session required.
    const anonContext = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const anonPage = await anonContext.newPage();
    await anonPage.goto("/");
    const verify = await trpcQuery<{ valid: boolean; reason: string | null }>(
      anonPage,
      "certificate.verify",
      { serial },
    );
    expect(verify.result?.data?.json?.valid).toBe(false);
    expect(verify.result?.data?.json?.reason).toBe("revoked");

    await anonContext.close();
    await studentPage.context().close();
  });
});
