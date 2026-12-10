// @vitest-environment node

import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "~/server/db";
import { wikiPages, wikiRevisions } from "~/server/db/schema";
import {
  createTestActivity,
  createTestCourse,
  createTestEnrollment,
  createTestSection,
  createTestUser,
  deleteTestCourses,
  deleteTestUsers,
} from "../factories";
import { callerFor, expectTrpcError } from "./caller";

describe("wikiRouter integration", () => {
  const resourceIds = {
    users: [] as string[],
    courses: [] as number[],
  };

  afterAll(async () => {
    await deleteTestCourses(resourceIds.courses);
    await deleteTestUsers(resourceIds.users);
  });

  it("lets enrolled members read wiki pages", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "page");
    await createTestEnrollment(student.id, course.id);

    const page = await callerFor(teacher).wiki.upsertPage({
      activityId: activity.id,
      title: "Course Overview",
      content: "Welcome to the course.",
    });
    if (!page) throw new Error("Expected wiki page to be created");

    const pages = await callerFor(student).wiki.listPages({
      activityId: activity.id,
    });
    expect(pages.some((p) => p.id === page.id)).toBe(true);

    const fetched = await callerFor(student).wiki.getPage({ id: page.id });
    expect(fetched?.title).toBe("Course Overview");
  }, 30000);

  it("rejects wiki reads from unenrolled students", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const outsider = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, outsider.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "page");

    await expectTrpcError(
      callerFor(outsider).wiki.listPages({ activityId: activity.id }),
      "FORBIDDEN",
    );
  }, 30000);

  it("returns NOT_FOUND for a missing wiki page", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);

    await expectTrpcError(
      callerFor(teacher).wiki.getPage({ id: 999_999 }),
      "NOT_FOUND",
    );
  }, 30000);

  it("lets the course teacher update a page and record a revision", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "page");

    const teacherCaller = callerFor(teacher);
    const created = await teacherCaller.wiki.upsertPage({
      activityId: activity.id,
      title: "Original",
      content: "First draft",
    });
    if (!created) throw new Error("Expected wiki page to be created");
    expect(created.version).toBe(1);

    const updated = await teacherCaller.wiki.upsertPage({
      id: created.id,
      activityId: activity.id,
      title: "Revised",
      content: "Second draft",
    });
    if (!updated) throw new Error("Expected wiki page update to succeed");
    expect(updated.version).toBe(2);
    expect(updated.content).toBe("Second draft");

    // The original content is preserved as a revision.
    const revisions = await teacherCaller.wiki.getRevisions({
      wikiPageId: created.id,
    });
    expect(revisions).toHaveLength(1);
    expect(revisions[0]?.content).toBe("First draft");
    expect(revisions[0]?.version).toBe(1);
  }, 30000);

  it("rejects wiki edits by a teacher who does not own the course", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    resourceIds.users.push(owner.id, intruder.id);

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "page");

    await expectTrpcError(
      callerFor(intruder).wiki.upsertPage({
        activityId: activity.id,
        title: "Intruder page",
        content: "not allowed",
      }),
      "FORBIDDEN",
    );
  }, 30000);

  it("lets the owner lock and unlock a page but not a non-owner teacher", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    resourceIds.users.push(owner.id, intruder.id);

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "page");

    const page = await callerFor(owner).wiki.upsertPage({
      activityId: activity.id,
      title: "Lockable",
      content: "content",
    });
    if (!page) throw new Error("Expected wiki page to be created");

    await expectTrpcError(
      callerFor(intruder).wiki.lockPage({ id: page.id }),
      "FORBIDDEN",
    );

    await callerFor(owner).wiki.lockPage({ id: page.id });
    const [locked] = await db
      .select()
      .from(wikiPages)
      .where(eq(wikiPages.id, page.id));
    expect(locked?.lockedBy).toBe(owner.id);

    await callerFor(owner).wiki.unlockPage({ id: page.id });
    const [unlocked] = await db
      .select()
      .from(wikiPages)
      .where(eq(wikiPages.id, page.id));
    expect(unlocked?.lockedBy).toBeNull();
  }, 30000);

  it("records revisions tied to the page (cleanup relies on cascade)", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "page");

    const page = await callerFor(teacher).wiki.upsertPage({
      activityId: activity.id,
      title: "Revision target",
      content: "v1",
    });
    if (!page) throw new Error("Expected wiki page to be created");
    await callerFor(teacher).wiki.upsertPage({
      id: page.id,
      activityId: activity.id,
      title: "Revision target",
      content: "v2",
    });

    const revisions = await db
      .select()
      .from(wikiRevisions)
      .where(eq(wikiRevisions.wikiPageId, page.id));
    expect(revisions).toHaveLength(1);
    expect(revisions[0]?.wikiPageId).toBe(page.id);
  }, 30000);
});
