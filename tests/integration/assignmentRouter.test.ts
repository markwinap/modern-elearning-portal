// @vitest-environment node

import { afterAll, describe, expect, it } from "vitest";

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

/** A date N days from now at local noon — unambiguous for comparisons. */
function daysFromNow(days: number): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12);
}

describe("assignmentRouter integration", () => {
  const resourceIds = {
    users: [] as string[],
    courses: [] as number[],
  };

  afterAll(async () => {
    await deleteTestCourses(resourceIds.courses);
    await deleteTestUsers(resourceIds.users);
  });

  it("configures an assignment, collects a submission, and grades it", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    await createTestEnrollment(student.id, course.id);

    const activity = await createTestActivity(section.id, "assignment", {
      title: "Essay One",
    });

    const teacherCaller = callerFor(teacher);
    const saved = await teacherCaller.assignment.upsertAssignment({
      activityId: activity.id,
      instructions: "Write 500 words.",
      dueDate: daysFromNow(7),
      latePolicy: "accept_late",
    });
    if (!saved) throw new Error("Failed to save assignment");
    expect(saved.activityId).toBe(activity.id);
    expect(saved.instructions).toBe("Write 500 words.");

    const fetched = await teacherCaller.assignment.getAssignment({
      activityId: activity.id,
    });
    expect(fetched?.dueDate).toBeInstanceOf(Date);

    const studentCaller = callerFor(student);
    const submission = await studentCaller.assignment.submit({
      activityId: activity.id,
      content: "Here is my essay.",
    });
    if (!submission) throw new Error("Failed to submit");
    expect(submission.isLate).toBe(false);

    // Teacher sees the submission with student identity and no grade yet.
    const teacherView = await teacherCaller.assignment.listSubmissions({
      activityId: activity.id,
    });
    expect(teacherView).toHaveLength(1);
    expect(teacherView[0]?.userId).toBe(student.id);
    expect(teacherView[0]?.studentName).toBeTruthy();
    expect(teacherView[0]?.gradedAt).toBeNull();

    // Grade via the gradebook (also notifies the student).
    await teacherCaller.gradebook.submitGrade({
      activityId: activity.id,
      userId: student.id,
      rawScore: 85,
      maxScore: 100,
      feedback: "Well argued.",
    });

    const afterGrade = await teacherCaller.assignment.listSubmissions({
      activityId: activity.id,
    });
    expect(afterGrade[0]?.rawScore).toBe(85);
    expect(afterGrade[0]?.percentage).toBe(85);
    expect(afterGrade[0]?.letterGrade).toBeTruthy();

    // The student sees their own grade and feedback.
    const studentView = await studentCaller.assignment.listSubmissions({
      activityId: activity.id,
    });
    expect(studentView).toHaveLength(1);
    expect(studentView[0]?.rawScore).toBe(85);
    expect(studentView[0]?.feedback).toBe("Well argued.");
  }, 30000);

  it("marks late submissions and rejects them when the policy says so", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    await createTestEnrollment(student.id, course.id);

    // Policy that accepts late work, with a due date already in the past.
    const acceptActivity = await createTestActivity(section.id, "assignment", {
      title: "Late OK",
    });
    await callerFor(teacher).assignment.upsertAssignment({
      activityId: acceptActivity.id,
      dueDate: daysFromNow(-1),
      latePolicy: "accept_late",
    });
    const lateSubmission = await callerFor(student).assignment.submit({
      activityId: acceptActivity.id,
      content: "Late but accepted.",
    });
    if (!lateSubmission) throw new Error("Failed to submit");
    expect(lateSubmission.isLate).toBe(true);

    // Policy that rejects late work.
    const rejectActivity = await createTestActivity(section.id, "assignment", {
      title: "No Late",
    });
    await callerFor(teacher).assignment.upsertAssignment({
      activityId: rejectActivity.id,
      dueDate: daysFromNow(-1),
      latePolicy: "reject_late",
    });
    await expectTrpcError(
      callerFor(student).assignment.submit({
        activityId: rejectActivity.id,
        content: "Too late.",
      }),
      "FORBIDDEN",
    );
  }, 30000);

  it("enforces the submission cap", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    await createTestEnrollment(student.id, course.id);

    const activity = await createTestActivity(section.id, "assignment");
    await callerFor(teacher).assignment.upsertAssignment({
      activityId: activity.id,
      maxSubmissions: 1,
    });

    const studentCaller = callerFor(student);
    await studentCaller.assignment.submit({
      activityId: activity.id,
      content: "First try.",
    });
    await expectTrpcError(
      studentCaller.assignment.submit({
        activityId: activity.id,
        content: "Second try.",
      }),
      "FORBIDDEN",
    );
  }, 30000);

  it("requires configuration, enrollment, and ownership", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    const outsider = await createTestUser({ role: "student" });
    const enrolled = await createTestUser({ role: "student" });
    resourceIds.users.push(owner.id, intruder.id, outsider.id, enrolled.id);

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    await createTestEnrollment(enrolled.id, course.id);

    const activity = await createTestActivity(section.id, "assignment");

    // Not yet configured → NOT_FOUND on submit.
    await expectTrpcError(
      callerFor(enrolled).assignment.submit({
        activityId: activity.id,
        content: "x",
      }),
      "NOT_FOUND",
    );

    // Non-owner teacher cannot configure.
    await expectTrpcError(
      callerFor(intruder).assignment.upsertAssignment({
        activityId: activity.id,
        instructions: "Hijacked.",
      }),
      "FORBIDDEN",
    );

    // Non-owner teacher cannot list submissions.
    await expectTrpcError(
      callerFor(intruder).assignment.listSubmissions({
        activityId: activity.id,
      }),
      "FORBIDDEN",
    );

    // Unenrolled student cannot submit even after configuration.
    await callerFor(owner).assignment.upsertAssignment({
      activityId: activity.id,
      instructions: "Real instructions.",
    });
    await expectTrpcError(
      callerFor(outsider).assignment.submit({
        activityId: activity.id,
        content: "I am not enrolled.",
      }),
      "FORBIDDEN",
    );

    // An unenrolled student cannot even list (their own) submissions.
    await expectTrpcError(
      callerFor(outsider).assignment.listSubmissions({
        activityId: activity.id,
      }),
      "FORBIDDEN",
    );

    // A student only ever sees their own submissions.
    await callerFor(enrolled).assignment.submit({
      activityId: activity.id,
      content: "Enrolled work.",
    });
    const enrolledView = await callerFor(enrolled).assignment.listSubmissions({
      activityId: activity.id,
    });
    expect(enrolledView).toHaveLength(1);
    expect(enrolledView[0]?.content).toBe("Enrolled work.");
  }, 30000);
});
