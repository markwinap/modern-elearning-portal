// @vitest-environment node

import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "~/server/db";
import { auditLogs, grades, notifications } from "~/server/db/schema";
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

describe("gradebookRouter integration", () => {
  const resourceIds = {
    users: [] as string[],
    courses: [] as number[],
  };

  afterAll(async () => {
    await deleteTestCourses(resourceIds.courses);
    await deleteTestUsers(resourceIds.users);
  });

  /** Course with a gradable section + gradable quiz activity (factory defaults). */
  async function seedGradableCourse(teacherId: string) {
    const course = await createTestCourse(teacherId);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "quiz");
    return { course, section, activity };
  }

  it("submits a grade, notifies the student, and writes an audit log", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const { course, activity } = await seedGradableCourse(teacher.id);
    await createTestEnrollment(student.id, course.id);

    const grade = await callerFor(teacher).gradebook.submitGrade({
      activityId: activity.id,
      userId: student.id,
      rawScore: 8,
      maxScore: 10,
      feedback: "Solid work.",
    });
    expect(grade.percentage).toBe(80);
    expect(grade.letterGrade).toBe("B-");
    expect(grade.gradedById).toBe(teacher.id);
    expect(grade.isAutoGraded).toBe(false);

    // The graded student receives a grade_posted notification.
    const studentNotifications = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, student.id));
    const gradeNotification = studentNotifications.find(
      (n) => n.type === "grade_posted",
    );
    expect(gradeNotification).toBeDefined();
    expect(gradeNotification?.payload).toMatchObject({
      gradeId: grade.id,
      courseId: course.id,
      percentage: 80,
    });

    // The teacher does not notify themselves.
    const teacherNotifications = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, teacher.id));
    expect(teacherNotifications.some((n) => n.type === "grade_posted")).toBe(
      false,
    );

    // grade.save is recorded in the audit log.
    const auditRows = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, "grade.save"),
          eq(auditLogs.actorId, teacher.id),
        ),
      );
    expect(auditRows.some((row) => row.resourceId === String(grade.id))).toBe(
      true,
    );
  }, 30000);

  it("updates the existing grade row when the same student is graded twice", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const { course, activity } = await seedGradableCourse(teacher.id);
    await createTestEnrollment(student.id, course.id);

    const first = await callerFor(teacher).gradebook.submitGrade({
      activityId: activity.id,
      userId: student.id,
      rawScore: 8,
      maxScore: 10,
    });
    const second = await callerFor(teacher).gradebook.submitGrade({
      activityId: activity.id,
      userId: student.id,
      rawScore: 9,
      maxScore: 10,
      feedback: "Resubmitted.",
    });

    // Same row updated (unique activityId+userId), not duplicated.
    expect(second.id).toBe(first.id);
    expect(second.percentage).toBe(90);
    expect(second.letterGrade).toBe("A-");

    const rows = await db
      .select()
      .from(grades)
      .where(
        and(eq(grades.activityId, activity.id), eq(grades.userId, student.id)),
      );
    expect(rows).toHaveLength(1);
  }, 30000);

  it("rejects grading by a teacher who does not own the course", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(owner.id, intruder.id, student.id);

    const { course, activity } = await seedGradableCourse(owner.id);
    await createTestEnrollment(student.id, course.id);

    await expectTrpcError(
      callerFor(intruder).gradebook.submitGrade({
        activityId: activity.id,
        userId: student.id,
        rawScore: 5,
        maxScore: 10,
      }),
      "FORBIDDEN",
    );
  }, 30000);

  it("rejects grades for non-gradable activities", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const pageActivity = await createTestActivity(section.id, "page", {
      gradable: false,
    });
    await createTestEnrollment(student.id, course.id);

    await expectTrpcError(
      callerFor(teacher).gradebook.submitGrade({
        activityId: pageActivity.id,
        userId: student.id,
        rawScore: 5,
        maxScore: 10,
      }),
      "FORBIDDEN",
    );
  }, 30000);

  it("rejects a grade category that belongs to a different course", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const { course: otherCourse } = await seedGradableCourse(teacher.id);
    const { course, activity } = await seedGradableCourse(teacher.id);
    await createTestEnrollment(student.id, course.id);

    const teacherCaller = callerFor(teacher);
    const foreignCategory = await teacherCaller.gradebook.createCategory({
      courseId: otherCourse.id,
      name: "Foreign category",
      weight: 100,
    });

    await expectTrpcError(
      teacherCaller.gradebook.submitGrade({
        activityId: activity.id,
        userId: student.id,
        rawScore: 5,
        maxScore: 10,
        gradeCategoryId: foreignCategory.id,
      }),
      "BAD_REQUEST",
    );
  }, 30000);

  it("scopes grade visibility: students see their own, teachers see the class", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const studentA = await createTestUser({ role: "student" });
    const studentB = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, studentA.id, studentB.id);

    const { course, activity } = await seedGradableCourse(teacher.id);
    await createTestEnrollment(studentA.id, course.id);
    await createTestEnrollment(studentB.id, course.id);

    const teacherCaller = callerFor(teacher);
    await teacherCaller.gradebook.submitGrade({
      activityId: activity.id,
      userId: studentA.id,
      rawScore: 10,
      maxScore: 10,
    });
    await teacherCaller.gradebook.submitGrade({
      activityId: activity.id,
      userId: studentB.id,
      rawScore: 6,
      maxScore: 10,
    });

    // Student A sees only their own grade.
    const myGrades = await callerFor(studentA).gradebook.getMyGrades({
      courseId: course.id,
    });
    expect(myGrades).toHaveLength(1);
    expect(myGrades[0]?.userId).toBe(studentA.id);
    expect(myGrades[0]?.activityTitle).toBe(activity.title);

    // The teacher sees both students.
    const courseGrades = await teacherCaller.gradebook.getCourseGrades({
      courseId: course.id,
    });
    expect(courseGrades).toHaveLength(2);
    expect(courseGrades.map((g) => g.userId).sort()).toEqual(
      [studentA.id, studentB.id].sort(),
    );
    expect(courseGrades.every((g) => g.userEmail)).toBe(true);
  }, 30000);

  it("rejects class grade listing by a teacher who does not own the course", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    resourceIds.users.push(owner.id, intruder.id);

    const { course } = await seedGradableCourse(owner.id);

    await expectTrpcError(
      callerFor(intruder).gradebook.getCourseGrades({ courseId: course.id }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      callerFor(intruder).gradebook.getCourseGradeSummary({
        courseId: course.id,
      }),
      "FORBIDDEN",
    );
  }, 30000);

  it("enforces category weight caps and ownership on update/delete", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    resourceIds.users.push(owner.id, intruder.id);

    const { course } = await seedGradableCourse(owner.id);

    const ownerCaller = callerFor(owner);
    const category = await ownerCaller.gradebook.createCategory({
      courseId: course.id,
      name: "Exams",
      weight: 60,
      order: 0,
    });
    expect(category.weight).toBe(60);

    // 60 + 50 exceeds the 100% cap.
    await expectTrpcError(
      ownerCaller.gradebook.createCategory({
        courseId: course.id,
        name: "Projects",
        weight: 50,
      }),
      "BAD_REQUEST",
    );

    const categories = await ownerCaller.gradebook.listCategories({
      courseId: course.id,
    });
    expect(categories.some((c) => c.id === category.id)).toBe(true);

    // A non-owner teacher cannot update or delete the category.
    await expectTrpcError(
      callerFor(intruder).gradebook.updateCategory({
        id: category.id,
        name: "Hacked",
      }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      callerFor(intruder).gradebook.deleteCategory({ id: category.id }),
      "FORBIDDEN",
    );

    // The owner can update and delete it.
    const updated = await ownerCaller.gradebook.updateCategory({
      id: category.id,
      name: "Midterms",
      weight: 40,
    });
    expect(updated.name).toBe("Midterms");
    expect(updated.weight).toBe(40);

    // Missing category is NOT_FOUND for both operations.
    await expectTrpcError(
      ownerCaller.gradebook.updateCategory({ id: 999_999, name: "x" }),
      "NOT_FOUND",
    );
    await expectTrpcError(
      ownerCaller.gradebook.deleteCategory({ id: 999_999 }),
      "NOT_FOUND",
    );

    await ownerCaller.gradebook.deleteCategory({ id: category.id });
    const remaining = await ownerCaller.gradebook.listCategories({
      courseId: course.id,
    });
    expect(remaining.some((c) => c.id === category.id)).toBe(false);
  }, 30000);

  it("returns grade summaries for the learner and the course teacher", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const { course, activity } = await seedGradableCourse(teacher.id);
    await createTestEnrollment(student.id, course.id);

    const teacherCaller = callerFor(teacher);
    await teacherCaller.gradebook.submitGrade({
      activityId: activity.id,
      userId: student.id,
      rawScore: 8,
      maxScore: 10,
    });

    // Learner summary: the enrolled course appears with the grade.
    const mySummary = await callerFor(student).gradebook.getMyGradeSummary();
    const courseReport = mySummary.courses.find(
      (c) => c.courseId === course.id,
    );
    expect(courseReport).toBeDefined();
    expect(courseReport?.courseTitle).toBe(course.title);
    expect(courseReport?.grades).toHaveLength(1);
    expect(courseReport?.finalPercentage).toBe(80);
    expect(courseReport?.letterGrade).toBe("B-");

    // Teacher summary: the student appears with the grade.
    const courseSummary = await teacherCaller.gradebook.getCourseGradeSummary({
      courseId: course.id,
    });
    const studentReport = courseSummary.students.find(
      (s) => s.userId === student.id,
    );
    expect(studentReport).toBeDefined();
    expect(studentReport?.grades).toHaveLength(1);
    expect(courseSummary.activities.some((a) => a.id === activity.id)).toBe(
      true,
    );
  }, 30000);
});
