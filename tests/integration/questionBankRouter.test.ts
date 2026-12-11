// @vitest-environment node

import { and, eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "~/server/db";
import {
  questionBankEntries,
  questionBankEntryTags,
  questionTags,
  quizQuestions,
} from "~/server/db/schema";
import {
  createTestActivity,
  createTestCourse,
  createTestSection,
  createTestUser,
  deleteTestCourses,
  deleteTestUsers,
} from "../factories";
import { callerFor, expectTrpcError } from "./caller";

describe("questionBankRouter integration", () => {
  const resourceIds = {
    users: [] as string[],
    courses: [] as number[],
    ownerIds: [] as string[],
  };

  afterAll(async () => {
    // questionBankEntries.ownerId has no cascade, so clear the banks (and
    // their tag links, which cascade) before deleting the users.
    if (resourceIds.ownerIds.length) {
      const entries = await db
        .select({ id: questionBankEntries.id })
        .from(questionBankEntries)
        .where(inArray(questionBankEntries.ownerId, resourceIds.ownerIds));
      if (entries.length) {
        await db.delete(questionBankEntryTags).where(
          inArray(
            questionBankEntryTags.questionId,
            entries.map((e) => e.id),
          ),
        );
      }
      await db
        .delete(questionBankEntries)
        .where(inArray(questionBankEntries.ownerId, resourceIds.ownerIds));
      await db
        .delete(questionTags)
        .where(inArray(questionTags.ownerId, resourceIds.ownerIds));
    }
    await deleteTestCourses(resourceIds.courses);
    await deleteTestUsers(resourceIds.users);
  });

  it("imports short-answer questions from CSV with tags", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);
    resourceIds.ownerIds.push(teacher.id);

    // NB: answers are non-numeric on purpose. The jsonb column coerces a
    // purely numeric string ("4") into a JSON number on the way in, so a
    // raw read-back returns 4 (number), not "4" (string) — the equality
    // assertion below needs a non-numeric answer. Export and grading now
    // coerce JSON scalars to strings (TECH_DEBT §17).
    const result = await callerFor(teacher).questionBank.import({
      format: "csv",
      content: [
        "prompt,answer,difficulty,tags",
        "What is 2+2?,four,easy,math|arithmetic",
        "Capital of France?,Paris,medium,geography",
      ].join("\n"),
    });
    expect(result).toEqual({ imported: 2 });

    const listed = await callerFor(teacher).questionBank.list({ search: "" });
    const tagged = listed.find((q) => q.prompt === "What is 2+2?");
    expect(tagged).toBeDefined();
    expect(tagged?.correctAnswer).toBe("four");
    expect(tagged?.difficulty).toBe("easy");
    expect(tagged?.tags.sort()).toEqual(["arithmetic", "math"]);
  }, 30000);

  it("imports short-answer questions from GIFT", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);
    resourceIds.ownerIds.push(teacher.id);

    const result = await callerFor(teacher).questionBank.import({
      format: "gift",
      content: "What is 2+2?{=four}\nCapital of France?{=Paris}\n",
    });
    expect(result).toEqual({ imported: 2 });

    const listed = await callerFor(teacher).questionBank.list({ search: "" });
    expect(listed.map((q) => q.prompt).sort()).toEqual([
      "Capital of France?",
      "What is 2+2?",
    ]);
  }, 30000);

  it("imports nothing from a header-only or empty CSV", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);
    resourceIds.ownerIds.push(teacher.id);

    const result = await callerFor(teacher).questionBank.import({
      format: "csv",
      content: "prompt,answer,difficulty,tags\n",
    });
    expect(result).toEqual({ imported: 0 });
  }, 30000);

  it("exports the owner's bank as CSV and GIFT", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);
    resourceIds.ownerIds.push(teacher.id);

    await callerFor(teacher).questionBank.import({
      format: "csv",
      content: "prompt,answer,difficulty,tags\nWhat is 2+2?,four,easy,\n",
    });

    const csv = await callerFor(teacher).questionBank.export({ format: "csv" });
    expect(csv).toContain("prompt,answer,difficulty,tags");
    expect(csv).toContain('"What is 2+2?","four",easy,');

    const gift = await callerFor(teacher).questionBank.export({
      format: "gift",
    });
    expect(gift).toBe("What is 2+2?{=four}");
  }, 30000);

  it("exports numeric answers as text (jsonb stores them as numbers)", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id);
    resourceIds.ownerIds.push(teacher.id);

    // "12" is stored as the JSON number 12 by jsonb coercion — the export
    // must stringify it instead of emitting "" (TECH_DEBT §17).
    await callerFor(teacher).questionBank.create({
      type: "short_answer",
      prompt: "What is 6+6?",
      correctAnswer: "12",
      tags: [],
    });

    const csv = await callerFor(teacher).questionBank.export({ format: "csv" });
    expect(csv).toContain('"What is 6+6?","12",');

    const gift = await callerFor(teacher).questionBank.export({
      format: "gift",
    });
    expect(gift).toBe("What is 6+6?{=12}");
  }, 30000);

  it("scopes bank reads and writes to the owner", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    resourceIds.users.push(owner.id, intruder.id);
    resourceIds.ownerIds.push(owner.id);

    const created = await callerFor(owner).questionBank.create({
      type: "short_answer",
      prompt: "Owner private question",
      correctAnswer: "answer",
      tags: [],
    });

    // The intruder cannot see, update, or delete the owner's entry.
    const intruderList = await callerFor(intruder).questionBank.list({
      search: "",
    });
    expect(intruderList.some((q) => q.id === created.id)).toBe(false);
    await expectTrpcError(
      callerFor(intruder).questionBank.update({
        id: created.id,
        type: "short_answer",
        prompt: "Hijacked",
        correctAnswer: "x",
        allowMultiple: false,
        points: 1,
        recommendedTimeMins: 1,
        difficulty: "medium",
        tags: [],
      }),
      "NOT_FOUND",
    );
    await expectTrpcError(
      callerFor(intruder).questionBank.delete({ id: created.id }),
      "NOT_FOUND",
    );
  }, 30000);

  it("adds bank questions to a quiz the caller owns", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    resourceIds.users.push(owner.id, intruder.id);
    resourceIds.ownerIds.push(owner.id);

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    const quizActivity = await createTestActivity(section.id, "quiz");

    const imported = await callerFor(owner).questionBank.import({
      format: "csv",
      content: [
        "prompt,answer,difficulty,tags",
        "Q one?,a1,easy,",
        "Q two?,a2,medium,",
        "Q three?,a3,hard,",
      ].join("\n"),
    });
    expect(imported.imported).toBe(3);

    const bank = await callerFor(owner).questionBank.list({ search: "" });
    const ids = bank.map((q) => q.id);

    // Non-owners cannot add to someone else's quiz.
    await expectTrpcError(
      callerFor(intruder).questionBank.addToQuiz({
        quizActivityId: quizActivity.id,
        questionIds: ids,
      }),
      "FORBIDDEN",
    );

    // Explicit selection adds exactly those questions.
    const added = await callerFor(owner).questionBank.addToQuiz({
      quizActivityId: quizActivity.id,
      questionIds: [ids[0]!, ids[1]!],
    });
    expect(added).toEqual({ added: 2 });

    const questions = await db
      .select()
      .from(quizQuestions)
      .where(eq(quizQuestions.quizActivityId, quizActivity.id));
    expect(questions).toHaveLength(2);
    expect(
      questions.every(
        (q) => q.bankQuestionId !== null && ids.includes(q.bankQuestionId),
      ),
    ).toBe(true);

    // usageCount increments for the selected rows only.
    const [used] = await db
      .select()
      .from(questionBankEntries)
      .where(
        and(
          eq(questionBankEntries.id, ids[0]!),
          eq(questionBankEntries.ownerId, owner.id),
        ),
      )
      .limit(1);
    expect(used?.usageCount).toBe(1);

    // randomCount draws a subset.
    const random = await callerFor(owner).questionBank.addToQuiz({
      quizActivityId: quizActivity.id,
      questionIds: ids,
      randomCount: 2,
    });
    expect(random).toEqual({ added: 2 });
  }, 30000);
});
