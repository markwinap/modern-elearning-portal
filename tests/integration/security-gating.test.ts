// @vitest-environment node

import { afterAll, describe, expect, it } from "vitest";

import { db } from "~/server/db";
import { workshopSubmissions } from "~/server/db/schema";
import {
  createTestActivity,
  createTestCourse,
  createTestEnrollment,
  createTestSection,
  createTestUser,
  deleteTestCourses,
  deleteTestUsers,
} from "../factories";
import { anonymousCaller, callerFor, expectTrpcError } from "./caller";

/**
 * Regression tests for the 2026-12-11 security gating fixes:
 * - accessKey must never be returned from public/signed-in course reads
 * - quiz + activity-content reads require enrollment (or ownership)
 * - workshop submission listing is owner/admin-scoped, not any-teacher
 */
describe("security gating", () => {
  const resourceIds = {
    users: [] as string[],
    courses: [] as number[],
  };

  afterAll(async () => {
    await deleteTestCourses(resourceIds.courses);
    await deleteTestUsers(resourceIds.users);
  });

  it("never exposes the enrollment access key on course reads", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id, {
      accessKey: "secret-gate-key",
    });
    resourceIds.courses.push(course.id);
    await createTestEnrollment(student.id, course.id);

    // Public read (unauthenticated) must not leak the key.
    const publicView = await anonymousCaller().course.getBySlug({
      slug: course.slug,
    });
    expect(publicView.accessKeyRequired).toBe(true);
    expect("accessKey" in publicView).toBe(false);

    // Signed-in non-owner must not get the key either.
    const studentView = await callerFor(student).course.getById({
      id: course.id,
    });
    expect(studentView.accessKeyRequired).toBe(true);
    expect(studentView.accessKey).toBeNull();

    // Owner still gets the actual key (the /teach edit form needs it).
    const ownerView = await callerFor(teacher).course.getById({
      id: course.id,
    });
    expect(ownerView.accessKey).toBe("secret-gate-key");
    expect(ownerView.accessKeyRequired).toBe(true);
  }, 30000);

  it("rejects unenrolled students reading quiz config and questions", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const enrolled = await createTestUser({ role: "student" });
    const outsider = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, enrolled.id, outsider.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "quiz");
    await createTestEnrollment(enrolled.id, course.id);

    const outsiderCaller = callerFor(outsider);
    await expectTrpcError(
      outsiderCaller.quiz.getQuiz({ activityId: activity.id }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      outsiderCaller.quiz.listQuestions({ activityId: activity.id }),
      "FORBIDDEN",
    );

    // Enrolled students can still read (answer key stripping is covered in
    // authz.test.ts).
    const questions = await callerFor(enrolled).quiz.listQuestions({
      activityId: activity.id,
    });
    expect(Array.isArray(questions)).toBe(true);
  }, 30000);

  it("rejects unenrolled students reading activity content", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const outsider = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, outsider.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);

    const pageActivity = await createTestActivity(section.id, "page");
    const urlActivity = await createTestActivity(section.id, "url");
    const fileActivity = await createTestActivity(section.id, "file");
    const assignmentActivity = await createTestActivity(
      section.id,
      "assignment",
    );

    const outsiderCaller = callerFor(outsider);
    await expectTrpcError(
      outsiderCaller.page.getByActivity({ activityId: pageActivity.id }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      outsiderCaller.url.getByActivity({ activityId: urlActivity.id }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      outsiderCaller.file.getByActivity({ activityId: fileActivity.id }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      outsiderCaller.assignment.getAssignment({
        activityId: assignmentActivity.id,
      }),
      "FORBIDDEN",
    );
  }, 30000);

  it("limits workshop submission listing to the course owner and the submitting student", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(owner.id, intruder.id, student.id);

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "quiz");
    await createTestEnrollment(student.id, course.id);

    await db
      .insert(workshopSubmissions)
      .values({
        workshopActivityId: activity.id,
        userId: student.id,
        content: "Student essay",
      })
      .returning();

    // A teacher who does not own the course is rejected.
    await expectTrpcError(
      callerFor(intruder).workshop.listSubmissions({
        workshopActivityId: activity.id,
      }),
      "FORBIDDEN",
    );

    // The owner sees all submissions.
    const ownerSubmissions = await callerFor(owner).workshop.listSubmissions({
      workshopActivityId: activity.id,
    });
    expect(ownerSubmissions.length).toBe(1);

    // Students only ever see their own.
    const studentSubmissions = await callerFor(
      student,
    ).workshop.listSubmissions({
      workshopActivityId: activity.id,
    });
    expect(studentSubmissions.length).toBe(1);
    expect(studentSubmissions[0]?.userId).toBe(student.id);
  }, 30000);
});
