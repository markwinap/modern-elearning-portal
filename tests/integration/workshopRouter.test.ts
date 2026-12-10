// @vitest-environment node

import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "~/server/db";
import {
  workshopAssessments,
  workshopRubrics,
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
import { callerFor, expectTrpcError } from "./caller";

describe("workshopRouter integration", () => {
  const resourceIds = {
    users: [] as string[],
    courses: [] as number[],
  };

  afterAll(async () => {
    await deleteTestCourses(resourceIds.courses);
    await deleteTestUsers(resourceIds.users);
  });

  it("configures a workshop, manages rubrics, and reads them back", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "quiz");

    const teacherCaller = callerFor(teacher);
    const workshop = await teacherCaller.workshop.upsertWorkshop({
      activityId: activity.id,
      phase: "submission",
      maxSubmissions: 2,
    });
    if (!workshop) throw new Error("Failed to configure workshop");
    expect(workshop.activityId).toBe(activity.id);
    expect(workshop.phase).toBe("submission");

    const rubric = await teacherCaller.workshop.addRubric({
      workshopActivityId: activity.id,
      criterion: "Quality",
      description: "Overall quality of the work",
      maxPoints: 10,
      order: 1,
    });
    if (!rubric) throw new Error("Failed to create rubric");
    expect(rubric.criterion).toBe("Quality");

    const rubrics = await teacherCaller.workshop.listRubrics({
      workshopActivityId: activity.id,
    });
    expect(rubrics.some((r) => r.id === rubric.id)).toBe(true);

    const fetched = await teacherCaller.workshop.getWorkshop({
      activityId: activity.id,
    });
    expect(fetched?.activityId).toBe(activity.id);
  }, 30000);

  it("rejects workshop config and rubric edits by a teacher who does not own the course", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    resourceIds.users.push(owner.id, intruder.id);

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "quiz");

    const [rubric] = await db
      .insert(workshopRubrics)
      .values({
        workshopActivityId: activity.id,
        criterion: "Owner rubric",
        maxPoints: 5,
      })
      .returning();
    if (!rubric) throw new Error("Failed to create rubric");

    const intruderCaller = callerFor(intruder);
    await expectTrpcError(
      intruderCaller.workshop.upsertWorkshop({ activityId: activity.id }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      intruderCaller.workshop.addRubric({
        workshopActivityId: activity.id,
        criterion: "Intruder",
        maxPoints: 1,
      }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      intruderCaller.workshop.updateRubric({
        id: rubric.id,
        criterion: "Hacked",
      }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      intruderCaller.workshop.deleteRubric({ id: rubric.id }),
      "FORBIDDEN",
    );
  }, 30000);

  it("returns NOT_FOUND when updating or deleting a missing rubric", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);

    await expectTrpcError(
      callerFor(teacher).workshop.updateRubric({ id: 999_999, criterion: "x" }),
      "NOT_FOUND",
    );
    await expectTrpcError(
      callerFor(teacher).workshop.deleteRubric({ id: 999_999 }),
      "NOT_FOUND",
    );
  }, 30000);

  it("lets an enrolled student submit while the submission phase is open", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "quiz");
    await createTestEnrollment(student.id, course.id);

    await callerFor(teacher).workshop.upsertWorkshop({
      activityId: activity.id,
      phase: "submission",
    });

    const submission = await callerFor(student).workshop.submit({
      workshopActivityId: activity.id,
      content: "My submitted work",
    });
    expect(submission?.content).toBe("My submitted work");
    expect(submission?.userId).toBe(student.id);
  }, 30000);

  it("blocks submission when the workshop is not configured, phase is closed, deadline passed, or max reached", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    const outsider = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id, outsider.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const configuredActivity = await createTestActivity(section.id, "quiz");
    const unconfiguredActivity = await createTestActivity(section.id, "quiz");
    await createTestEnrollment(student.id, course.id);

    // Not configured.
    await expectTrpcError(
      callerFor(student).workshop.submit({
        workshopActivityId: unconfiguredActivity.id,
        content: "too early",
      }),
      "NOT_FOUND",
    );

    // Phase closed (setup).
    await callerFor(teacher).workshop.upsertWorkshop({
      activityId: configuredActivity.id,
      phase: "setup",
    });
    await expectTrpcError(
      callerFor(student).workshop.submit({
        workshopActivityId: configuredActivity.id,
        content: "closed phase",
      }),
      "FORBIDDEN",
    );

    // Deadline passed.
    await callerFor(teacher).workshop.upsertWorkshop({
      activityId: configuredActivity.id,
      phase: "submission",
      submissionDeadline: new Date(Date.now() - 86_400_000),
    });
    await expectTrpcError(
      callerFor(student).workshop.submit({
        workshopActivityId: configuredActivity.id,
        content: "late",
      }),
      "FORBIDDEN",
    );

    // Max submissions reached (maxSubmissions = 1, already submitted once).
    // Reset the deadline to the future — the previous step left it in the past.
    await callerFor(teacher).workshop.upsertWorkshop({
      activityId: configuredActivity.id,
      phase: "submission",
      submissionDeadline: new Date(Date.now() + 86_400_000),
      maxSubmissions: 1,
    });
    await callerFor(student).workshop.submit({
      workshopActivityId: configuredActivity.id,
      content: "first",
    });
    await expectTrpcError(
      callerFor(student).workshop.submit({
        workshopActivityId: configuredActivity.id,
        content: "second",
      }),
      "FORBIDDEN",
    );

    // Unenrolled student cannot submit.
    await expectTrpcError(
      callerFor(outsider).workshop.submit({
        workshopActivityId: configuredActivity.id,
        content: "intruder",
      }),
      "FORBIDDEN",
    );
  }, 30000);

  it("scopes submission listings: teachers see all, students see only their own", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const studentA = await createTestUser({ role: "student" });
    const studentB = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, studentA.id, studentB.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "quiz");
    await createTestEnrollment(studentA.id, course.id);
    await createTestEnrollment(studentB.id, course.id);

    await db.insert(workshopSubmissions).values([
      {
        workshopActivityId: activity.id,
        userId: studentA.id,
        content: "A work",
      },
      {
        workshopActivityId: activity.id,
        userId: studentB.id,
        content: "B work",
      },
    ]);

    const teacherSubmissions = await callerFor(
      teacher,
    ).workshop.listSubmissions({
      workshopActivityId: activity.id,
    });
    expect(teacherSubmissions).toHaveLength(2);

    const studentASubmissions = await callerFor(
      studentA,
    ).workshop.listSubmissions({
      workshopActivityId: activity.id,
    });
    expect(studentASubmissions).toHaveLength(1);
    expect(studentASubmissions[0]?.userId).toBe(studentA.id);
  }, 30000);

  it("lists peer submissions excluding own and already-assessed; unenrolled rejected", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const studentA = await createTestUser({ role: "student" });
    const studentB = await createTestUser({ role: "student" });
    const outsider = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, studentA.id, studentB.id, outsider.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "quiz");
    await createTestEnrollment(studentA.id, course.id);
    await createTestEnrollment(studentB.id, course.id);

    const [submissionB] = await db
      .insert(workshopSubmissions)
      .values({
        workshopActivityId: activity.id,
        userId: studentB.id,
        content: "B work",
      })
      .returning();
    if (!submissionB) throw new Error("Failed to create submission");

    // Unenrolled cannot list peer submissions.
    await expectTrpcError(
      callerFor(outsider).workshop.listPeerSubmissions({
        workshopActivityId: activity.id,
      }),
      "FORBIDDEN",
    );

    // Student A sees B's submission (not their own — A has none yet).
    const peerSubmissions = await callerFor(
      studentA,
    ).workshop.listPeerSubmissions({
      workshopActivityId: activity.id,
    });
    expect(peerSubmissions.some((s) => s.id === submissionB.id)).toBe(true);

    // Once A has assessed B, B no longer appears in A's peer list.
    await db.insert(workshopAssessments).values({
      submissionId: submissionB.id,
      assessorId: studentA.id,
      scores: {},
      totalScore: 0,
    });
    const afterAssessment = await callerFor(
      studentA,
    ).workshop.listPeerSubmissions({
      workshopActivityId: activity.id,
    });
    expect(afterAssessment.some((s) => s.id === submissionB.id)).toBe(false);
  }, 30000);

  it("rejects assessment scores for unknown rubric criteria", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const author = await createTestUser({ role: "student" });
    const peer = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, author.id, peer.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "quiz");
    await createTestEnrollment(peer.id, course.id);

    // Peer assessment requires the assessment phase to be open.
    await callerFor(teacher).workshop.upsertWorkshop({
      activityId: activity.id,
      phase: "assessment",
    });

    await db.insert(workshopSubmissions).values({
      workshopActivityId: activity.id,
      userId: author.id,
      content: "author work",
    });
    const [submission] = await db
      .select()
      .from(workshopSubmissions)
      .where(
        and(
          eq(workshopSubmissions.workshopActivityId, activity.id),
          eq(workshopSubmissions.userId, author.id),
        ),
      );
    if (!submission) throw new Error("Failed to create submission");

    await expectTrpcError(
      callerFor(peer).workshop.submitAssessment({
        submissionId: submission.id,
        scores: { "999999": 5 },
      }),
      "BAD_REQUEST",
    );
  }, 30000);

  it("lets the course teacher assess without being enrolled, and the submitter reads assessments", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const author = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, author.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const activity = await createTestActivity(section.id, "quiz");
    await createTestEnrollment(author.id, course.id);

    await db.insert(workshopRubrics).values({
      workshopActivityId: activity.id,
      criterion: "Quality",
      maxPoints: 10,
    });
    const [rubric] = await db
      .select()
      .from(workshopRubrics)
      .where(eq(workshopRubrics.workshopActivityId, activity.id));
    if (!rubric) throw new Error("Failed to create rubric");

    const [submission] = await db
      .insert(workshopSubmissions)
      .values({
        workshopActivityId: activity.id,
        userId: author.id,
        content: "author work",
      })
      .returning();
    if (!submission) throw new Error("Failed to create submission");

    // The teacher owns the course but is not enrolled; assessment is allowed.
    const assessment = await callerFor(teacher).workshop.submitAssessment({
      submissionId: submission.id,
      scores: { [rubric.id.toString()]: 8 },
      feedback: "Good work",
    });
    expect(assessment?.totalScore).toBe(8);

    // The submitter can read assessments on their own submission.
    const assessments = await callerFor(author).workshop.getAssessments({
      submissionId: submission.id,
    });
    expect(assessments.some((a) => a.id === assessment?.id)).toBe(true);
  }, 30000);
});
