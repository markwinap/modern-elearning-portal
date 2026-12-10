// @vitest-environment node

import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { auth } from "~/server/better-auth";
import { db } from "~/server/db";
import { account, session, user } from "~/server/db/schema";
import {
  createTestCourse,
  createTestEnrollment,
  createTestUser,
  deleteTestCourses,
  deleteTestUsers,
} from "../factories";
import { callerFor, expectTrpcError } from "./caller";

describe("userRouter integration", () => {
  const resourceIds = {
    users: [] as string[],
    courses: [] as number[],
  };

  afterAll(async () => {
    await deleteTestCourses(resourceIds.courses);
    await deleteTestUsers(resourceIds.users);
  });

  it("exports the caller's personal data", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    await createTestEnrollment(student.id, course.id);

    const exported = await callerFor(student).user.exportData();

    expect(exported.profile.email).toBe(student.email);
    expect(exported.profile.name).toBe(student.name);
    expect(
      exported.enrollments.some((e) => e.courseTitle === course.title),
    ).toBe(true);
    expect(exported.learning).toBeDefined();
    expect(exported.assessments).toBeDefined();
    expect(exported.achievements).toBeDefined();
    expect(exported.communication).toBeDefined();
  }, 30000);

  it("anonymizes the account and removes credentials on self-deletion", async () => {
    const password = "Delete-Me-Please-1!";
    const email = `test-delete-${crypto.randomUUID()}@modern-elearning-portal.local`;
    const signUp = await auth.api.signUpEmail({
      body: { name: "Delete Me", email, password },
    });
    const userId = signUp.user.id;
    resourceIds.users.push(userId);

    // The test session stands in for the browser session the UI sends.
    const caller = callerFor({
      id: userId,
      name: signUp.user.name,
      email,
      role: "student",
    });

    const result = await caller.user.deleteAccount({ password });
    expect(result).toEqual({ deleted: true });

    const [row] = await db
      .select()
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    expect(row?.name).toBe("Deleted User");
    expect(row?.email).toBe(`deleted+${userId}@deleted.invalid`);

    // Credentials and sessions are gone, so the account can never sign in
    // again and the original email is free for re-registration.
    const accounts = await db
      .select()
      .from(account)
      .where(eq(account.userId, userId));
    expect(accounts).toHaveLength(0);
    const sessions = await db
      .select()
      .from(session)
      .where(eq(session.userId, userId));
    expect(sessions).toHaveLength(0);
  }, 30000);

  it("rejects self-deletion with a wrong password and leaves the account intact", async () => {
    const password = "Right-Password-1!";
    const email = `test-delete-wrong-${crypto.randomUUID()}@modern-elearning-portal.local`;
    const signUp = await auth.api.signUpEmail({
      body: { name: "Wrong Password", email, password },
    });
    const userId = signUp.user.id;
    resourceIds.users.push(userId);

    const caller = callerFor({
      id: userId,
      name: signUp.user.name,
      email,
      role: "student",
    });

    await expectTrpcError(
      caller.user.deleteAccount({ password: "Wrong-Password-2!" }),
      "BAD_REQUEST",
    );

    const [row] = await db
      .select()
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    expect(row?.email).toBe(email);
    expect(row?.name).toBe("Wrong Password");
  }, 30000);

  it("rejects self-deletion for admins", async () => {
    const admin = await createTestUser({ role: "admin" });
    resourceIds.users.push(admin.id);

    await expectTrpcError(
      callerFor(admin).user.deleteAccount({ password: "whatever" }),
      "BAD_REQUEST",
    );
  }, 30000);
});
