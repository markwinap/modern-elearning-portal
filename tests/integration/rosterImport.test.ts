// @vitest-environment node

import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "~/server/db";
import {
  auditLogs,
  courses,
  enrollments,
  notifications,
} from "~/server/db/schema";
import {
  createTestCourse,
  createTestEnrollment,
  createTestUser,
  deleteTestCourses,
  deleteTestUsers,
} from "../factories";
import { callerFor, expectTrpcError } from "./caller";

describe("enrollmentRouter.importRoster integration", () => {
  const resourceIds = {
    users: [] as string[],
    courses: [] as number[],
  };

  afterAll(async () => {
    await deleteTestCourses(resourceIds.courses);
    await deleteTestUsers(resourceIds.users);
  });

  it("enrolls new students, re-admits rejected ones, skips existing, reports unknown/invalid rows", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const newcomer = await createTestUser({ role: "student" });
    const existing = await createTestUser({ role: "student" });
    const rejected = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, newcomer.id, existing.id, rejected.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    await createTestEnrollment(existing.id, course.id, "active");
    await createTestEnrollment(rejected.id, course.id, "rejected");

    const ghostEmail = `ghost-${crypto.randomUUID()}@modern-elearning-portal.local`;
    const csv = [
      "email,name",
      `${newcomer.email},New Person`,
      `${newcomer.email},Duplicate Person`,
      `${existing.email},Already Enrolled`,
      `${rejected.email},Was Rejected`,
      `${ghostEmail},Nobody`,
      "not-an-email,Typo Person",
    ].join("\n");

    const result = await callerFor(teacher).enrollment.importRoster({
      courseId: course.id,
      csv,
    });

    expect(result.enrolled).toBe(2); // newcomer + re-admitted rejected
    expect(result.skipped).toBe(2); // existing active + duplicate newcomer row
    expect(result.errors).toHaveLength(2);
    expect(result.errors).toContainEqual(
      expect.objectContaining({ reason: "No account with this email" }),
    );
    expect(result.errors).toContainEqual(
      expect.objectContaining({ reason: "Not a valid email address" }),
    );

    // Newcomer is now actively enrolled, attributed to the importing teacher.
    const [newcomerEnrollment] = await db
      .select()
      .from(enrollments)
      .where(
        and(
          eq(enrollments.courseId, course.id),
          eq(enrollments.userId, newcomer.id),
        ),
      );
    expect(newcomerEnrollment?.status).toBe("active");
    expect(newcomerEnrollment?.reviewedBy).toBe(teacher.id);
    expect(newcomerEnrollment?.reviewedAt).toBeInstanceOf(Date);

    // The rejected student was re-admitted with the rejection cleared.
    const [rejectedEnrollment] = await db
      .select()
      .from(enrollments)
      .where(
        and(
          eq(enrollments.courseId, course.id),
          eq(enrollments.userId, rejected.id),
        ),
      );
    expect(rejectedEnrollment?.status).toBe("active");
    expect(rejectedEnrollment?.rejectionReason).toBeNull();

    // Enrolled students are notified; the already-enrolled student is not.
    for (const userId of [newcomer.id, rejected.id]) {
      const userNotifications = await db
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.userId, userId),
            eq(notifications.type, "roster_enrolled"),
          ),
        );
      expect(userNotifications).toHaveLength(1);
    }
    const existingNotifications = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, existing.id),
          eq(notifications.type, "roster_enrolled"),
        ),
      );
    expect(existingNotifications).toHaveLength(0);

    // The import is audited.
    const [audit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, "enrollment.importRoster"),
          eq(auditLogs.actorId, teacher.id),
        ),
      );
    expect(audit).toBeDefined();
    expect(audit?.metadata).toMatchObject({
      enrolled: 2,
      skipped: 2,
      errorCount: 2,
    });
  });

  it("stops enrolling once the course capacity is reached", async () => {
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

    const result = await callerFor(teacher).enrollment.importRoster({
      courseId: course.id,
      csv: `${first.email}\n${second.email}`,
    });

    expect(result.enrolled).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({
      reason: "Course is full",
      line: 2,
    });

    const rows = await db
      .select({ userId: enrollments.userId })
      .from(enrollments)
      .where(eq(enrollments.courseId, course.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.userId).toBe(first.id);
  });

  it("rejects non-owners with FORBIDDEN and unknown courses with NOT_FOUND", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const otherTeacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, otherTeacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);

    await expectTrpcError(
      callerFor(otherTeacher).enrollment.importRoster({
        courseId: course.id,
        csv: "someone@example.com",
      }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      callerFor(student).enrollment.importRoster({
        courseId: course.id,
        csv: "someone@example.com",
      }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      callerFor(teacher).enrollment.importRoster({
        courseId: 999_999,
        csv: "someone@example.com",
      }),
      "NOT_FOUND",
    );
  });

  it("rejects empty rosters and rosters over the row limit", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);

    // Header-only CSV has no student rows.
    await expectTrpcError(
      callerFor(teacher).enrollment.importRoster({
        courseId: course.id,
        csv: "email,name\n",
      }),
      "BAD_REQUEST",
    );

    // Over the 500-row limit.
    const oversized = Array.from(
      { length: 501 },
      (_, i) =>
        `student-${i}-${crypto.randomUUID()}@modern-elearning-portal.local`,
    ).join("\n");
    await expectTrpcError(
      callerFor(teacher).enrollment.importRoster({
        courseId: course.id,
        csv: oversized,
      }),
      "BAD_REQUEST",
    );
  });
});
