// @vitest-environment node

import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "~/server/db";
import { announcements, notifications } from "~/server/db/schema";
import {
  createTestCourse,
  createTestEnrollment,
  createTestUser,
  deleteTestCourses,
  deleteTestUsers,
} from "../factories";
import { callerFor, expectTrpcError } from "./caller";

describe("announcementRouter integration", () => {
  const resourceIds = {
    users: [] as string[],
    courses: [] as number[],
  };

  afterAll(async () => {
    await deleteTestCourses(resourceIds.courses);
    await deleteTestUsers(resourceIds.users);
  });

  it("lists announcements for enrolled members and the course teacher", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    await createTestEnrollment(student.id, course.id);

    const teacherCaller = callerFor(teacher);
    await teacherCaller.announcement.create({
      courseId: course.id,
      title: "Welcome",
      content: "Glad you are here.",
    });

    const studentAnnouncements = await callerFor(
      student,
    ).announcement.listByCourse({
      courseId: course.id,
    });
    expect(studentAnnouncements.some((a) => a.title === "Welcome")).toBe(true);

    const teacherAnnouncements = await teacherCaller.announcement.listByCourse({
      courseId: course.id,
    });
    expect(teacherAnnouncements.some((a) => a.title === "Welcome")).toBe(true);
  }, 30000);

  it("rejects unenrolled students from listing announcements", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const outsider = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, outsider.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);

    await expectTrpcError(
      callerFor(outsider).announcement.listByCourse({ courseId: course.id }),
      "FORBIDDEN",
    );
  }, 30000);

  it("lets the course teacher create an announcement and notifies enrolled students", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    await createTestEnrollment(student.id, course.id);

    const created = await callerFor(teacher).announcement.create({
      courseId: course.id,
      title: "Deadline change",
      content: "The deadline moved to Friday.",
    });
    expect(created.title).toBe("Deadline change");
    expect(created.authorId).toBe(teacher.id);

    // The enrolled student (not the teacher) receives an announcement_posted notification.
    const studentNotifications = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, student.id));
    const announcementNotification = studentNotifications.find(
      (n) => n.type === "announcement_posted",
    );
    expect(announcementNotification).toBeDefined();
    expect(announcementNotification?.payload).toMatchObject({
      courseId: course.id,
      announcementId: created.id,
    });

    // The teacher does not notify themselves.
    const teacherNotifications = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, teacher.id));
    expect(
      teacherNotifications.some((n) => n.type === "announcement_posted"),
    ).toBe(false);
  }, 30000);

  it("rejects announcement creation by a teacher who does not own the course", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    resourceIds.users.push(owner.id, intruder.id);

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);

    await expectTrpcError(
      callerFor(intruder).announcement.create({
        courseId: course.id,
        title: "Intruder",
        content: "not allowed",
      }),
      "FORBIDDEN",
    );
  }, 30000);

  it("rejects announcement creation by students", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);

    await expectTrpcError(
      callerFor(student).announcement.create({
        courseId: course.id,
        title: "Student announcement",
        content: "not allowed",
      }),
      "FORBIDDEN",
    );
  }, 30000);

  it("lets the author delete an announcement but not a non-author teacher", async () => {
    const author = await createTestUser({ role: "teacher" });
    const otherTeacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(author.id, otherTeacher.id);

    const course = await createTestCourse(author.id);
    resourceIds.courses.push(course.id);

    const created = await callerFor(author).announcement.create({
      courseId: course.id,
      title: "To delete",
      content: "temporary",
    });

    // A different teacher cannot delete the author's announcement.
    await expectTrpcError(
      callerFor(otherTeacher).announcement.delete({ id: created.id }),
      "FORBIDDEN",
    );

    // The author can.
    await callerFor(author).announcement.delete({ id: created.id });
    const [deleted] = await db
      .select()
      .from(announcements)
      .where(eq(announcements.id, created.id));
    expect(deleted).toBeUndefined();
  }, 30000);

  it("lets an admin delete any announcement", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const admin = await createTestUser({ role: "admin" });
    resourceIds.users.push(teacher.id, admin.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);

    const created = await callerFor(teacher).announcement.create({
      courseId: course.id,
      title: "Admin deletes me",
      content: "temporary",
    });

    await callerFor(admin).announcement.delete({ id: created.id });
    const [deleted] = await db
      .select()
      .from(announcements)
      .where(eq(announcements.id, created.id));
    expect(deleted).toBeUndefined();
  }, 30000);
});
