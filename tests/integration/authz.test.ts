// @vitest-environment node

import { TRPCError } from "@trpc/server";
import { afterAll, describe, expect, it } from "vitest";

import { appRouter } from "~/server/api/root";
import { createCallerFactory } from "~/server/api/trpc";
import { db } from "~/server/db";
import {
  workshopRubrics,
  workshopSubmissions,
  workshops,
} from "~/server/db/schema";
import {
  createTestActivity,
  createTestCourse,
  createTestEnrollment,
  createTestMultipleChoiceQuestion,
  createTestQuizConfig,
  createTestSection,
  createTestUser,
  deleteTestCourses,
  deleteTestUsers,
} from "../factories";
import { createTestSession } from "../helpers";

const createCaller = createCallerFactory(appRouter);

function callerFor(user: {
  id: string;
  name: string;
  email: string;
  role: "student" | "teacher" | "admin";
}) {
  return createCaller({
    db,
    session: createTestSession(user),
    headers: new Headers(),
  });
}

async function expectTrpcError(promise: Promise<unknown>, code: string) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(TRPCError);
    if (error instanceof TRPCError) {
      expect(error.code).toBe(code);
    }
    return;
  }
  expect.unreachable("Expected the procedure to reject");
}

describe("authorization integration", () => {
  const resourceIds = {
    users: [] as string[],
    courses: [] as number[],
  };

  afterAll(async () => {
    await deleteTestCourses(resourceIds.courses);
    await deleteTestUsers(resourceIds.users);
  });

  it("strips correctAnswer from listQuestions for students, keeps it for the course owner", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "quiz");
    await createTestQuizConfig(activity.id);
    await createTestMultipleChoiceQuestion(activity.id, ["A", "B"], "B");
    await createTestEnrollment(student.id, course.id);

    const studentCaller = callerFor(student);
    const questions = await studentCaller.quiz.listQuestions({
      activityId: activity.id,
    });
    expect(questions.length).toBeGreaterThan(0);
    for (const question of questions) {
      expect(question.correctAnswer).toBeNull();
    }

    const teacherCaller = callerFor(teacher);
    const ownerQuestions = await teacherCaller.quiz.listQuestions({
      activityId: activity.id,
    });
    expect(ownerQuestions[0]?.correctAnswer).toBe("B");
  }, 30000);

  it("rejects a non-owner teacher from editing another course's quiz", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    resourceIds.users.push(owner.id, intruder.id);

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "quiz");

    const intruderCaller = callerFor(intruder);
    await expectTrpcError(
      intruderCaller.quiz.createQuestion({
        quizActivityId: activity.id,
        type: "multiple_choice",
        prompt: "Intruder question",
        options: ["A", "B"],
        correctAnswer: "A",
      }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      intruderCaller.quiz.upsertQuiz({ activityId: activity.id }),
      "FORBIDDEN",
    );
  }, 30000);

  it("rejects unenrolled students from discussions and announcements", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const member = await createTestUser({ role: "student" });
    const outsider = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, member.id, outsider.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    await createTestEnrollment(member.id, course.id);

    const outsiderCaller = callerFor(outsider);
    await expectTrpcError(
      outsiderCaller.message.listByCourse({ courseId: course.id }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      outsiderCaller.message.createThread({
        courseId: course.id,
        subject: "Intruder thread",
      }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      outsiderCaller.announcement.listByCourse({ courseId: course.id }),
      "FORBIDDEN",
    );

    const memberCaller = callerFor(member);
    const threads = await memberCaller.message.listByCourse({
      courseId: course.id,
    });
    expect(Array.isArray(threads)).toBe(true);
  }, 30000);

  it("restricts wiki editing to the course teacher", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    const intruder = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id, student.id, intruder.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "page");
    await createTestEnrollment(student.id, course.id);

    const studentCaller = callerFor(student);
    await expectTrpcError(
      studentCaller.wiki.upsertPage({
        activityId: activity.id,
        title: "Student page",
        content: "not allowed",
      }),
      "FORBIDDEN",
    );

    const intruderCaller = callerFor(intruder);
    await expectTrpcError(
      intruderCaller.wiki.upsertPage({
        activityId: activity.id,
        title: "Intruder page",
        content: "not allowed",
      }),
      "FORBIDDEN",
    );

    const teacherCaller = callerFor(teacher);
    const page = await teacherCaller.wiki.upsertPage({
      activityId: activity.id,
      title: "Owner page",
      content: "allowed",
    });
    if (!page) throw new Error("Expected wiki page to be created");
    expect(page.id).toBeDefined();
  }, 30000);

  it("rejects file deletion by a teacher who does not own the course", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    resourceIds.users.push(owner.id, intruder.id);

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "file");

    const intruderCaller = callerFor(intruder);
    await expectTrpcError(
      intruderCaller.file.delete({ activityId: activity.id }),
      "FORBIDDEN",
    );
  }, 30000);

  it("hides draft courses from non-owners via course.getById", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id, { status: "draft" });
    resourceIds.courses.push(course.id);

    const studentCaller = callerFor(student);
    await expectTrpcError(
      studentCaller.course.getById({ id: course.id }),
      "NOT_FOUND",
    );

    const teacherCaller = callerFor(teacher);
    const result = await teacherCaller.course.getById({ id: course.id });
    expect(result.id).toBe(course.id);
  }, 30000);

  it("rejects grading a user who is not enrolled in the course", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const outsider = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, outsider.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "quiz");

    const teacherCaller = callerFor(teacher);
    await expectTrpcError(
      teacherCaller.gradebook.submitGrade({
        activityId: activity.id,
        userId: outsider.id,
        rawScore: 5,
        maxScore: 10,
      }),
      "BAD_REQUEST",
    );
  }, 30000);

  it("workshop assessments: no self-assessment, server-computed totalScore, enrollment required", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const author = await createTestUser({ role: "student" });
    const peer = await createTestUser({ role: "student" });
    const outsider = await createTestUser({ role: "student" });
    const uninvolvedTeacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(
      teacher.id,
      author.id,
      peer.id,
      outsider.id,
      uninvolvedTeacher.id,
    );

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "quiz");
    await db
      .insert(workshops)
      .values({ activityId: activity.id, phase: "assessment" });
    const [rubric] = await db
      .insert(workshopRubrics)
      .values({
        workshopActivityId: activity.id,
        criterion: "Quality",
        maxPoints: 10,
      })
      .returning();
    if (!rubric) throw new Error("Failed to create rubric");

    await createTestEnrollment(author.id, course.id);
    await createTestEnrollment(peer.id, course.id);

    const [submission] = await db
      .insert(workshopSubmissions)
      .values({
        workshopActivityId: activity.id,
        userId: author.id,
        content: "My work",
      })
      .returning();
    if (!submission) throw new Error("Failed to create submission");

    // Self-assessment is rejected.
    const authorCaller = callerFor(author);
    await expectTrpcError(
      authorCaller.workshop.submitAssessment({
        submissionId: submission.id,
        scores: { [rubric.id.toString()]: 5 },
      }),
      "FORBIDDEN",
    );

    // An enrolled peer may assess; scores are clamped and totalScore computed.
    const peerCaller = callerFor(peer);
    const assessment = await peerCaller.workshop.submitAssessment({
      submissionId: submission.id,
      scores: { [rubric.id.toString()]: 20 },
    });
    if (!assessment) throw new Error("Expected assessment to be created");
    expect(assessment.totalScore).toBe(10);
    expect(assessment.scores).toEqual({ [rubric.id.toString()]: 10 });

    // A teacher who does not own the course and is not enrolled is rejected.
    const uninvolvedCaller = callerFor(uninvolvedTeacher);
    await expectTrpcError(
      uninvolvedCaller.workshop.submitAssessment({
        submissionId: submission.id,
        scores: { [rubric.id.toString()]: 5 },
      }),
      "FORBIDDEN",
    );

    // Assessments are scoped: an unenrolled student cannot read them.
    const outsiderCaller = callerFor(outsider);
    await expectTrpcError(
      outsiderCaller.workshop.getAssessments({
        submissionId: submission.id,
      }),
      "FORBIDDEN",
    );
  }, 30000);
});
