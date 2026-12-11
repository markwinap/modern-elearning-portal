// @vitest-environment node

import { afterAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";

import { env } from "~/env";
import { db } from "~/server/db";
import {
  courseSessions,
  learningPaths,
  workshopSubmissions,
} from "~/server/db/schema";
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
 * - draft learning paths, course sessions, course structure reads, and
 *   course leaderboards are gated (Batch F, 2026-12-11)
 * - public badge reads expose no internal ids or raw recipient emails
 */
describe("security gating", () => {
  const resourceIds = {
    users: [] as string[],
    courses: [] as number[],
    pathIds: [] as number[],
  };

  afterAll(async () => {
    await deleteTestCourses(resourceIds.courses);
    if (resourceIds.pathIds.length)
      await db
        .delete(learningPaths)
        .where(inArray(learningPaths.id, resourceIds.pathIds));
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

  it("hides draft learning paths from non-admins", async () => {
    const admin = await createTestUser({ role: "admin" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(admin.id, student.id);

    const [draft] = await db
      .insert(learningPaths)
      .values({ title: "Draft gating path", status: "draft" })
      .returning();
    const [published] = await db
      .insert(learningPaths)
      .values({ title: "Published gating path", status: "published" })
      .returning();
    if (!draft || !published) throw new Error("Failed to create test paths");
    resourceIds.pathIds.push(draft.id, published.id);

    // Anonymous and signed-in students get NOT_FOUND for drafts…
    await expectTrpcError(
      anonymousCaller().learningPath.getById({ id: draft.id }),
      "NOT_FOUND",
    );
    await expectTrpcError(
      callerFor(student).learningPath.getById({ id: draft.id }),
      "NOT_FOUND",
    );

    // …while admins still see them, and everyone sees published paths.
    const asAdmin = await callerFor(admin).learningPath.getById({
      id: draft.id,
    });
    expect(asAdmin.path.id).toBe(draft.id);
    const asAnonymous = await anonymousCaller().learningPath.getById({
      id: published.id,
    });
    expect(asAnonymous.path.id).toBe(published.id);
  }, 30000);

  it("restricts course session listing to the course owner or an admin", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const otherTeacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(owner.id, otherTeacher.id);

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);
    await db.insert(courseSessions).values({
      courseId: course.id,
      dayOfWeek: 1,
      startDate: "2026-01-05",
      startTime: "09:00",
      endTime: "10:30",
      location: "Room 1",
    });

    // Session times/locations are scheduling data: non-owner teachers
    // are rejected.
    await expectTrpcError(
      callerFor(otherTeacher).course.session.list({ courseId: course.id }),
      "FORBIDDEN",
    );

    const sessions = await callerFor(owner).course.session.list({
      courseId: course.id,
    });
    expect(sessions.length).toBe(1);
  }, 30000);

  it("restricts course structure reads to enrolled learners and the owner", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const enrolled = await createTestUser({ role: "student" });
    const outsider = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, enrolled.id, outsider.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "quiz");
    await createTestEnrollment(enrolled.id, course.id);

    // An unenrolled student cannot read section structure, the activity
    // list, the release state, or a single activity of an arbitrary course.
    await expectTrpcError(
      callerFor(outsider).section.listByCourse({ courseId: course.id }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      callerFor(outsider).activity.listBySection({ sectionId: section.id }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      callerFor(outsider).activity.getCourseReleaseState({
        courseId: course.id,
      }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      callerFor(outsider).activity.getById({ id: activity.id }),
      "FORBIDDEN",
    );

    // Enrolled learners and the course owner can read the structure.
    const enrolledSections = await callerFor(enrolled).section.listByCourse({
      courseId: course.id,
    });
    expect(enrolledSections.some((s) => s.id === section.id)).toBe(true);
    const ownerSections = await callerFor(teacher).section.listByCourse({
      courseId: course.id,
    });
    expect(ownerSections.some((s) => s.id === section.id)).toBe(true);
    const enrolledActivity = await callerFor(enrolled).activity.getById({
      id: activity.id,
    });
    expect(enrolledActivity.id).toBe(activity.id);
  }, 30000);

  it("restricts course-scoped leaderboards to enrolled learners", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const outsider = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, outsider.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);

    // Course leaderboards name the learners in a course — unenrolled
    // students are rejected.
    await expectTrpcError(
      callerFor(outsider).gamification.getLeaderboard({
        scope: "course",
        courseId: course.id,
      }),
      "FORBIDDEN",
    );

    // Global leaderboards stay available to any signed-in user.
    const global = await callerFor(outsider).gamification.getLeaderboard({
      scope: "global",
    });
    expect(Array.isArray(global.entries)).toBe(true);
  }, 30000);

  it("exposes no internal ids or raw emails on public badge reads", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);

    await callerFor(teacher).certificate.issueManual({
      courseId: course.id,
      userId: student.id,
    });
    const [badge] = await callerFor(student).certificate.myBadges();
    if (!badge) throw new Error("Expected a badge assertion");

    // verifyBadge returns display fields only — no internal user/course ids.
    const result = await anonymousCaller().certificate.verifyBadge({
      uid: badge.uid,
    });
    if (result.reason === "not_found")
      throw new Error("Expected a badge assertion");
    expect(result.valid).toBe(true);
    expect("userId" in result.assertion).toBe(false);
    expect("courseId" in result.assertion).toBe(false);

    // badgeJson hashes the recipient with a server-keyed HMAC (not the raw
    // email, not a public-salt hash) and pins the origin to the trusted
    // server env — callers cannot influence it.
    const json = await anonymousCaller().certificate.badgeJson({
      uid: badge.uid,
    });
    expect(json.recipient.identity).toMatch(/^[0-9a-f]{64}$/);
    expect(json.recipient.identity).not.toBe(student.email);
    expect(json.id).toBe(
      `${env.NEXT_PUBLIC_APP_URL}/badge/${badge.uid}/assertion`,
    );
    expect(json.verification.verificationUrl).toBe(
      `${env.NEXT_PUBLIC_APP_URL}/badge/${badge.uid}`,
    );
  }, 30000);
});
