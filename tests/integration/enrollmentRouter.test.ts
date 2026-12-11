// @vitest-environment node

import { desc, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "~/server/db";
import {
  courses,
  enrollments,
  notifications,
  platformSettings,
} from "~/server/db/schema";
import {
  createTestCourse,
  createTestEnrollment,
  createTestUser,
  deleteTestCourses,
  deleteTestUsers,
} from "../factories";
import { callerFor, expectTrpcError } from "./caller";

/**
 * Mirror the router's own derivation of the default enrollment status so the
 * expectations stay deterministic on a shared test database that may hold
 * platformSettings rows (open vs approval mode).
 */
async function expectedEnrollmentStatus(): Promise<"active" | "pending"> {
  const [settings] = await db
    .select({ defaultEnrollmentMode: platformSettings.defaultEnrollmentMode })
    .from(platformSettings)
    .orderBy(desc(platformSettings.id))
    .limit(1);
  return settings?.defaultEnrollmentMode === "approval" ? "pending" : "active";
}

describe("enrollmentRouter integration", () => {
  const resourceIds = {
    users: [] as string[],
    courses: [] as number[],
  };

  afterAll(async () => {
    await deleteTestCourses(resourceIds.courses);
    await deleteTestUsers(resourceIds.users);
  });

  it("enrolls into published courses and enforces access keys", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const openCourse = await createTestCourse(teacher.id);
    const lockedCourse = await createTestCourse(teacher.id, {
      accessKey: "secret-gate-key",
    });
    const draftCourse = await createTestCourse(teacher.id, {
      status: "draft",
    });
    resourceIds.courses.push(openCourse.id, lockedCourse.id, draftCourse.id);

    const expectedStatus = await expectedEnrollmentStatus();
    const studentCaller = callerFor(student);

    // Draft courses cannot be joined.
    await expectTrpcError(
      studentCaller.enrollment.enroll({ courseId: draftCourse.id }),
      "FORBIDDEN",
    );

    // Wrong (or missing) access key is rejected.
    await expectTrpcError(
      studentCaller.enrollment.enroll({
        courseId: lockedCourse.id,
        accessKey: "wrong-key",
      }),
      "FORBIDDEN",
    );

    // Open course: enrollment lands in the platform's default status.
    const enrollment = await studentCaller.enrollment.enroll({
      courseId: openCourse.id,
    });
    expect(enrollment.status).toBe(expectedStatus);

    // Enrolling again is idempotent and returns the same row.
    const again = await studentCaller.enrollment.enroll({
      courseId: openCourse.id,
    });
    expect(again.id).toBe(enrollment.id);

    // Locked course works with the right key.
    const locked = await studentCaller.enrollment.enroll({
      courseId: lockedCourse.id,
      accessKey: "secret-gate-key",
    });
    expect(locked.status).toBe(expectedStatus);
  }, 30000);

  it("re-admits a previously rejected student", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const rejected = await createTestEnrollment(
      student.id,
      course.id,
      "rejected",
    );

    const expectedStatus = await expectedEnrollmentStatus();
    const reApplied = await callerFor(student).enrollment.enroll({
      courseId: course.id,
    });

    expect(reApplied.id).toBe(rejected.id);
    expect(reApplied.status).toBe(expectedStatus);
  }, 30000);

  it("rejects enrollment when the course is full", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const first = await createTestUser({ role: "student" });
    const second = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, first.id, second.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    await db
      .update(courses)
      .set({ maxEnrollments: 1 })
      .where(eq(courses.id, course.id));
    await createTestEnrollment(first.id, course.id);

    await expectTrpcError(
      callerFor(second).enrollment.enroll({ courseId: course.id }),
      "FORBIDDEN",
    );
  }, 30000);

  it("lists, inspects, and removes a student's own enrollments", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    await createTestEnrollment(student.id, course.id);

    const studentCaller = callerFor(student);

    const mine = await studentCaller.enrollment.getMyEnrollments();
    expect(mine.some((e) => e.courseId === course.id)).toBe(true);

    const status = await studentCaller.enrollment.isEnrolled({
      courseId: course.id,
    });
    expect(status?.status).toBe("active");

    await studentCaller.enrollment.unenroll({ courseId: course.id });

    const afterUnenroll = await studentCaller.enrollment.isEnrolled({
      courseId: course.id,
    });
    expect(afterUnenroll).toBeNull();
  }, 30000);

  it("scopes the student roster to the course owner", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(owner.id, intruder.id, student.id);

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);
    await createTestEnrollment(student.id, course.id);

    const roster = await callerFor(owner).enrollment.getStudents({
      courseId: course.id,
    });
    expect(roster).toHaveLength(1);
    expect(roster[0]?.userEmail).toBe(student.email);

    await expectTrpcError(
      callerFor(intruder).enrollment.getStudents({ courseId: course.id }),
      "FORBIDDEN",
    );
  }, 30000);

  it("updates enrollment status with owner checks and notifies the student", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(owner.id, intruder.id, student.id);

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);
    const enrollment = await createTestEnrollment(student.id, course.id);

    await expectTrpcError(
      callerFor(intruder).enrollment.updateStatus({
        enrollmentId: enrollment.id,
        status: "suspended",
      }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      callerFor(owner).enrollment.updateStatus({
        enrollmentId: 999_999_999,
        status: "suspended",
      }),
      "NOT_FOUND",
    );

    await callerFor(owner).enrollment.updateStatus({
      enrollmentId: enrollment.id,
      status: "suspended",
    });

    const [updated] = await db
      .select()
      .from(enrollments)
      .where(eq(enrollments.id, enrollment.id))
      .limit(1);
    expect(updated?.status).toBe("suspended");

    const [notice] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, student.id))
      .limit(1);
    expect(notice?.type).toBe("enrollment_status_changed");
  }, 30000);

  it("approves and rejects pending requests with owner checks", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    const approvedStudent = await createTestUser({ role: "student" });
    const rejectedStudent = await createTestUser({ role: "student" });
    resourceIds.users.push(
      owner.id,
      intruder.id,
      approvedStudent.id,
      rejectedStudent.id,
    );

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);
    const pendingA = await createTestEnrollment(
      approvedStudent.id,
      course.id,
      "pending",
    );
    const pendingB = await createTestEnrollment(
      rejectedStudent.id,
      course.id,
      "pending",
    );

    const ownerCaller = callerFor(owner);

    const pending = await ownerCaller.enrollment.listPending({
      courseId: course.id,
    });
    expect(pending.map((p) => p.enrollmentId).sort()).toEqual(
      [pendingA.id, pendingB.id].sort(),
    );

    // Non-owners cannot review requests.
    await expectTrpcError(
      callerFor(intruder).enrollment.approve({ enrollmentId: pendingA.id }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      callerFor(intruder).enrollment.reject({ enrollmentId: pendingB.id }),
      "FORBIDDEN",
    );

    const approved = await ownerCaller.enrollment.approve({
      enrollmentId: pendingA.id,
    });
    expect(approved?.status).toBe("active");
    expect(approved?.reviewedBy).toBe(owner.id);

    const rejected = await ownerCaller.enrollment.reject({
      enrollmentId: pendingB.id,
      reason: "Prerequisites not met",
    });
    expect(rejected?.status).toBe("rejected");
    expect(rejected?.rejectionReason).toBe("Prerequisites not met");

    // Already-reviewed requests cannot be reviewed again.
    await expectTrpcError(
      ownerCaller.enrollment.approve({ enrollmentId: pendingA.id }),
      "BAD_REQUEST",
    );

    const studentNotices = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, approvedStudent.id));
    expect(studentNotices.some((n) => n.type === "enrollment_approved")).toBe(
      true,
    );
  }, 30000);
});
