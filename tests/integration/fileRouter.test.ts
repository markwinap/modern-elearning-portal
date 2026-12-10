// @vitest-environment node

import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "~/server/db";
import { fileResources } from "~/server/db/schema";
import {
  createTestActivity,
  createTestCourse,
  createTestSection,
  createTestUser,
  deleteTestCourses,
  deleteTestUsers,
} from "../factories";
import { callerFor, expectTrpcError } from "./caller";

describe("fileRouter integration", () => {
  const resourceIds = {
    users: [] as string[],
    courses: [] as number[],
  };

  afterAll(async () => {
    await deleteTestCourses(resourceIds.courses);
    await deleteTestUsers(resourceIds.users);
  });

  it("returns null when an activity has no file resource", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "file");

    const file = await callerFor(teacher).file.getByActivity({
      activityId: activity.id,
    });
    expect(file).toBeNull();
  }, 30000);

  it("lets the course teacher upsert a file resource (create then update)", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "file");

    const teacherCaller = callerFor(teacher);
    const created = await teacherCaller.file.upsert({
      activityId: activity.id,
      storageKey: "uploads/v1.pdf",
      originalName: "syllabus.pdf",
      mimeType: "application/pdf",
      sizeBytes: 1024,
    });
    if (!created) throw new Error("Failed to upsert file resource");
    expect(created.originalName).toBe("syllabus.pdf");
    expect(created.storageKey).toBe("uploads/v1.pdf");

    // Upserting the same activity replaces the resource (onConflictDoUpdate).
    const updated = await teacherCaller.file.upsert({
      activityId: activity.id,
      storageKey: "uploads/v2.pdf",
      originalName: "syllabus-rev2.pdf",
      mimeType: "application/pdf",
      sizeBytes: 2048,
      forceDownload: true,
    });
    if (!updated) throw new Error("Failed to upsert file resource");
    expect(updated.originalName).toBe("syllabus-rev2.pdf");
    expect(updated.storageKey).toBe("uploads/v2.pdf");
    expect(updated.forceDownload).toBe(true);

    const [stored] = await db
      .select()
      .from(fileResources)
      .where(eq(fileResources.activityId, activity.id));
    expect(stored?.originalName).toBe("syllabus-rev2.pdf");
  }, 30000);

  it("rejects file upsert by a teacher who does not own the course", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    resourceIds.users.push(owner.id, intruder.id);

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "file");

    await expectTrpcError(
      callerFor(intruder).file.upsert({
        activityId: activity.id,
        storageKey: "uploads/intruder.pdf",
        originalName: "intruder.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1,
      }),
      "FORBIDDEN",
    );
  }, 30000);

  it("rejects file upsert and delete by students", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "file");

    const studentCaller = callerFor(student);
    await expectTrpcError(
      studentCaller.file.upsert({
        activityId: activity.id,
        storageKey: "uploads/student.pdf",
        originalName: "student.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1,
      }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      studentCaller.file.delete({ activityId: activity.id }),
      "FORBIDDEN",
    );
  }, 30000);

  it("lets the owner delete a file resource but not a non-owner teacher", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    resourceIds.users.push(owner.id, intruder.id);

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "file");

    await callerFor(owner).file.upsert({
      activityId: activity.id,
      storageKey: "uploads/owner.pdf",
      originalName: "owner.pdf",
      mimeType: "application/pdf",
      sizeBytes: 1,
    });

    await expectTrpcError(
      callerFor(intruder).file.delete({ activityId: activity.id }),
      "FORBIDDEN",
    );

    await callerFor(owner).file.delete({ activityId: activity.id });
    const [deleted] = await db
      .select()
      .from(fileResources)
      .where(eq(fileResources.activityId, activity.id));
    expect(deleted).toBeUndefined();
  }, 30000);
});
