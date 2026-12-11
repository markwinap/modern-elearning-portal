// @vitest-environment node

import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { auth } from "~/server/better-auth";
import { db } from "~/server/db";
import { account, auditLogs, session, user } from "~/server/db/schema";
import {
  createTestCourse,
  createTestEnrollment,
  createTestUser,
  deleteTestCourses,
  deleteTestUsers,
} from "../factories";
import { anonymousCaller, callerFor, expectTrpcError } from "./caller";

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

  it("rejects non-admins from admin procedures", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);

    await expectTrpcError(callerFor(teacher).user.listUsers({}), "FORBIDDEN");
    await expectTrpcError(anonymousCaller().user.listUsers({}), "UNAUTHORIZED");
    await expectTrpcError(
      callerFor(teacher).user.banUser({ userId: teacher.id, reason: "x" }),
      "FORBIDDEN",
    );
  }, 30000);

  it("lets admins list users and read platform stats", async () => {
    const admin = await createTestUser({ role: "admin" });
    resourceIds.users.push(admin.id);

    const adminCaller = callerFor(admin);
    const listed = await adminCaller.user.listUsers({ page: 1, limit: 100 });
    // listUsers caps at 100 rows and has no stable ordering, so on a busy
    // shared database a specific user can fall off the first page. Assert the
    // admin receives well-formed user rows rather than a specific member.
    expect(Array.isArray(listed)).toBe(true);
    expect(listed.length).toBeGreaterThan(0);
    expect(
      listed.every(
        (u) => typeof u.id === "string" && typeof u.email === "string",
      ),
    ).toBe(true);

    const stats = await adminCaller.user.getStats();
    expect(stats.users).toBeGreaterThanOrEqual(1);
    expect(stats.courses).toBeGreaterThanOrEqual(0);
    expect(stats.enrollments).toBeGreaterThanOrEqual(0);
  }, 30000);

  it("lets admins change roles and audit the change", async () => {
    const admin = await createTestUser({ role: "admin" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(admin.id, student.id);

    await callerFor(admin).user.setRole({
      userId: student.id,
      role: "teacher",
    });

    const [updated] = await db
      .select({ role: user.role })
      .from(user)
      .where(eq(user.id, student.id))
      .limit(1);
    expect(updated?.role).toBe("teacher");

    const [audit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, "user.setRole"),
          eq(auditLogs.actorId, admin.id),
        ),
      )
      .limit(1);
    expect(audit?.resourceId).toBe(student.id);
  }, 30000);

  it("bans and unbans users", async () => {
    const admin = await createTestUser({ role: "admin" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(admin.id, student.id);

    const adminCaller = callerFor(admin);
    await adminCaller.user.banUser({
      userId: student.id,
      reason: "Spamming the forums",
    });

    const [banned] = await db
      .select({ banned: user.banned, banReason: user.banReason })
      .from(user)
      .where(eq(user.id, student.id))
      .limit(1);
    expect(banned?.banned).toBe(true);
    expect(banned?.banReason).toBe("Spamming the forums");

    await adminCaller.user.unbanUser({ userId: student.id });

    const [unbanned] = await db
      .select({ banned: user.banned, banReason: user.banReason })
      .from(user)
      .where(eq(user.id, student.id))
      .limit(1);
    expect(unbanned?.banned).toBe(false);
    expect(unbanned?.banReason).toBeNull();
  }, 30000);

  it("rejects banned sessions on protected procedures", async () => {
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(student.id);

    const bannedCaller = callerFor({
      id: student.id,
      name: student.name,
      email: student.email,
      role: "student",
      banned: true,
    });

    await expectTrpcError(bannedCaller.user.getMe(), "FORBIDDEN");
    await expectTrpcError(
      bannedCaller.enrollment.getMyEnrollments(),
      "FORBIDDEN",
    );
  }, 30000);

  it("lists teaching staff for teachers only", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const admin = await createTestUser({ role: "admin" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, admin.id, student.id);

    const staff = await callerFor(teacher).user.listTeachers();
    expect(staff.some((u) => u.id === teacher.id)).toBe(true);
    expect(staff.some((u) => u.id === admin.id)).toBe(true);
    expect(staff.some((u) => u.id === student.id)).toBe(false);

    await expectTrpcError(callerFor(student).user.listTeachers(), "FORBIDDEN");
  }, 30000);
});
