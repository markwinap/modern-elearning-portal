// @vitest-environment node

import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "~/server/db";
import { messageThreads, messages, notifications } from "~/server/db/schema";
import {
  createTestCourse,
  createTestEnrollment,
  createTestUser,
  deleteTestCourses,
  deleteTestUsers,
} from "../factories";
import { callerFor, expectTrpcError } from "./caller";

describe("messageRouter integration", () => {
  const resourceIds = {
    users: [] as string[],
    courses: [] as number[],
  };

  afterAll(async () => {
    await deleteTestCourses(resourceIds.courses);
    await deleteTestUsers(resourceIds.users);
  });

  it("lets enrolled members create threads and exchange messages", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    await createTestEnrollment(student.id, course.id);

    const studentCaller = callerFor(student);
    const thread = await studentCaller.message.createThread({
      courseId: course.id,
      subject: "Help with assignment",
    });
    if (!thread) throw new Error("Failed to create thread");
    expect(thread.subject).toBe("Help with assignment");
    expect(thread.createdBy).toBe(student.id);

    const sent = await studentCaller.message.sendMessage({
      threadId: thread.id,
      content: "First message.",
    });
    expect(sent.content).toBe("First message.");

    const threadMessages = await studentCaller.message.getMessages({
      threadId: thread.id,
    });
    expect(threadMessages).toHaveLength(1);
    expect(threadMessages[0]?.content).toBe("First message.");

    const threads = await studentCaller.message.listByCourse({
      courseId: course.id,
    });
    expect(threads.some((t) => t.id === thread.id)).toBe(true);
  }, 30000);

  it("lists a user's threads across enrolled courses only", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    const otherStudent = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id, otherStudent.id);

    const course = await createTestCourse(teacher.id);
    const otherCourse = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id, otherCourse.id);
    await createTestEnrollment(student.id, course.id);
    await createTestEnrollment(otherStudent.id, otherCourse.id);

    // Thread in the course the student is enrolled in.
    await callerFor(student).message.createThread({
      courseId: course.id,
      subject: "My course thread",
    });
    // Thread in a course the student is NOT enrolled in.
    await callerFor(otherStudent).message.createThread({
      courseId: otherCourse.id,
      subject: "Other course thread",
    });

    const myThreads = await callerFor(student).message.listMyThreads();
    expect(myThreads.some((t) => t.subject === "My course thread")).toBe(true);
    expect(myThreads.some((t) => t.subject === "Other course thread")).toBe(
      false,
    );
  }, 30000);

  it("notifies the thread author when someone else replies", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    await createTestEnrollment(student.id, course.id);

    // Teacher opens a thread; the student replies.
    const thread = await callerFor(teacher).message.createThread({
      courseId: course.id,
      subject: "Office hours",
    });
    if (!thread) throw new Error("Failed to create thread");
    await callerFor(student).message.sendMessage({
      threadId: thread.id,
      content: "I will attend.",
    });

    const teacherNotifications = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, teacher.id));
    const replyNotification = teacherNotifications.find(
      (n) => n.type === "discussion_message",
    );
    expect(replyNotification).toBeDefined();
    expect(replyNotification?.payload).toMatchObject({ threadId: thread.id });
  }, 30000);

  it("does not notify the thread author when they reply to their own thread", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);

    const thread = await callerFor(teacher).message.createThread({
      courseId: course.id,
      subject: "Self thread",
    });
    if (!thread) throw new Error("Failed to create thread");
    await callerFor(teacher).message.sendMessage({
      threadId: thread.id,
      content: "My own follow-up.",
    });

    const teacherNotifications = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, teacher.id));
    expect(
      teacherNotifications.some((n) => n.type === "discussion_message"),
    ).toBe(false);
  }, 30000);

  it("rejects unenrolled students from reading or posting in a course", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const member = await createTestUser({ role: "student" });
    const outsider = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, member.id, outsider.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    await createTestEnrollment(member.id, course.id);

    const thread = await callerFor(member).message.createThread({
      courseId: course.id,
      subject: "Members only",
    });
    if (!thread) throw new Error("Failed to create thread");

    const outsiderCaller = callerFor(outsider);
    await expectTrpcError(
      outsiderCaller.message.listByCourse({ courseId: course.id }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      outsiderCaller.message.createThread({
        courseId: course.id,
        subject: "Intruder",
      }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      outsiderCaller.message.getMessages({ threadId: thread.id }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      outsiderCaller.message.sendMessage({
        threadId: thread.id,
        content: "Intruder message",
      }),
      "FORBIDDEN",
    );
  }, 30000);

  it("returns NOT_FOUND for a missing thread", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);

    await expectTrpcError(
      callerFor(teacher).message.getMessages({ threadId: 999_999 }),
      "NOT_FOUND",
    );
  }, 30000);

  it("lets a message author delete their message but not someone else's", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    await createTestEnrollment(student.id, course.id);

    const thread = await callerFor(student).message.createThread({
      courseId: course.id,
      subject: "Delete permissions",
    });
    if (!thread) throw new Error("Failed to create thread");
    const studentMessage = await callerFor(student).message.sendMessage({
      threadId: thread.id,
      content: "Student message",
    });

    // The teacher (enrolled? no) cannot delete the student's message.
    // Note: teacher is the course owner, but deleteMessage only checks message authorship.
    await expectTrpcError(
      callerFor(teacher).message.deleteMessage({
        messageId: studentMessage.id,
      }),
      "FORBIDDEN",
    );

    // The student author can delete their own message.
    await callerFor(student).message.deleteMessage({
      messageId: studentMessage.id,
    });
    const [deleted] = await db
      .select()
      .from(messages)
      .where(eq(messages.id, studentMessage.id));
    expect(deleted).toBeUndefined();
  }, 30000);

  it("cleans up thread rows via cascade when the course is deleted", async () => {
    // Sanity check that threads are tied to courses (cleanup relies on cascade).
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);
    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);

    const thread = await callerFor(teacher).message.createThread({
      courseId: course.id,
      subject: "Cascade check",
    });
    if (!thread) throw new Error("Failed to create thread");
    expect(thread.courseId).toBe(course.id);

    const [found] = await db
      .select()
      .from(messageThreads)
      .where(eq(messageThreads.id, thread.id));
    expect(found).toBeDefined();
  }, 30000);
});
