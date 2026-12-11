import { TRPCError } from "@trpc/server";
import { and, count, eq, inArray, not, notInArray } from "drizzle-orm";
import { z } from "zod";

import {
  assertActivityAccess,
  assertEnrolled,
  getActivityCourse,
} from "~/server/api/ownership";
import {
  assertOwnerOrAdmin,
  createTRPCRouter,
  protectedProcedure,
  teacherProcedure,
} from "~/server/api/trpc";
import { type db } from "~/server/db";
import {
  activities,
  courseSections,
  courses,
  workshopAssessments,
  workshopRubrics,
  workshopSubmissions,
  workshops,
} from "~/server/db/schema";

type DB = typeof db;

async function getCourseTeacherId(database: DB, activityId: number) {
  const [section] = await database
    .select({ courseId: courseSections.courseId })
    .from(activities)
    .innerJoin(courseSections, eq(activities.sectionId, courseSections.id))
    .where(eq(activities.id, activityId))
    .limit(1);
  if (!section) throw new TRPCError({ code: "NOT_FOUND" });
  const [course] = await database
    .select({ teacherId: courses.teacherId })
    .from(courses)
    .where(eq(courses.id, section.courseId))
    .limit(1);
  return course?.teacherId;
}

export const workshopRouter = createTRPCRouter({
  /** Get workshop settings (course teacher/admin or enrolled learners). */
  getWorkshop: protectedProcedure
    .input(z.object({ activityId: z.number().int() }))
    .query(async ({ ctx, input }) => {
      await assertActivityAccess(ctx.db, ctx, input.activityId);
      const [workshop] = await ctx.db
        .select()
        .from(workshops)
        .where(eq(workshops.activityId, input.activityId))
        .limit(1);
      return workshop ?? null;
    }),

  /** Upsert workshop settings (teacher). */
  upsertWorkshop: teacherProcedure
    .input(
      z.object({
        activityId: z.number().int(),
        phase: z
          .enum(["setup", "submission", "assessment", "grading", "closed"])
          .default("setup"),
        submissionDeadline: z.date().optional(),
        assessmentDeadline: z.date().optional(),
        maxSubmissions: z.number().int().default(1),
        peerAssessmentsRequired: z.number().int().default(3),
        teacherWeighting: z.number().min(0).max(100).default(50),
        peerWeighting: z.number().min(0).max(100).default(50),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const teacherId = await getCourseTeacherId(ctx.db, input.activityId);
      assertOwnerOrAdmin(ctx, teacherId);
      const [workshop] = await ctx.db
        .insert(workshops)
        .values(input)
        .onConflictDoUpdate({
          target: [workshops.activityId],
          set: {
            phase: input.phase,
            submissionDeadline: input.submissionDeadline,
            assessmentDeadline: input.assessmentDeadline,
            maxSubmissions: input.maxSubmissions,
            peerAssessmentsRequired: input.peerAssessmentsRequired,
            teacherWeighting: input.teacherWeighting,
            peerWeighting: input.peerWeighting,
          },
        })
        .returning();
      return workshop;
    }),

  /** List rubric criteria for a workshop. */
  listRubrics: protectedProcedure
    .input(z.object({ workshopActivityId: z.number().int() }))
    .query(async ({ ctx, input }) => {
      return ctx.db
        .select()
        .from(workshopRubrics)
        .where(eq(workshopRubrics.workshopActivityId, input.workshopActivityId))
        .orderBy(workshopRubrics.order);
    }),

  /** Add rubric criterion (teacher). */
  addRubric: teacherProcedure
    .input(
      z.object({
        workshopActivityId: z.number().int(),
        criterion: z.string().min(1),
        description: z.string().optional(),
        maxPoints: z.number().int(),
        order: z.number().int().default(0),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const teacherId = await getCourseTeacherId(
        ctx.db,
        input.workshopActivityId,
      );
      assertOwnerOrAdmin(ctx, teacherId);
      const [rubric] = await ctx.db
        .insert(workshopRubrics)
        .values(input)
        .returning();
      return rubric;
    }),

  /** Update a rubric criterion (teacher). */
  updateRubric: teacherProcedure
    .input(
      z.object({
        id: z.number().int(),
        criterion: z.string().min(1).optional(),
        description: z.string().optional(),
        maxPoints: z.number().int().optional(),
        order: z.number().int().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [existing] = await ctx.db
        .select({ workshopActivityId: workshopRubrics.workshopActivityId })
        .from(workshopRubrics)
        .where(eq(workshopRubrics.id, input.id))
        .limit(1);
      if (!existing) throw new TRPCError({ code: "NOT_FOUND" });
      const teacherId = await getCourseTeacherId(
        ctx.db,
        existing.workshopActivityId,
      );
      assertOwnerOrAdmin(ctx, teacherId);
      const { id, ...data } = input;
      const [rubric] = await ctx.db
        .update(workshopRubrics)
        .set(data)
        .where(eq(workshopRubrics.id, id))
        .returning();
      return rubric;
    }),

  /** Delete a rubric criterion (teacher). */
  deleteRubric: teacherProcedure
    .input(z.object({ id: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      const [existing] = await ctx.db
        .select({ workshopActivityId: workshopRubrics.workshopActivityId })
        .from(workshopRubrics)
        .where(eq(workshopRubrics.id, input.id))
        .limit(1);
      if (!existing) throw new TRPCError({ code: "NOT_FOUND" });
      const teacherId = await getCourseTeacherId(
        ctx.db,
        existing.workshopActivityId,
      );
      assertOwnerOrAdmin(ctx, teacherId);
      await ctx.db
        .delete(workshopRubrics)
        .where(eq(workshopRubrics.id, input.id));
    }),

  /** Submit work (enrolled student). */
  submit: protectedProcedure
    .input(
      z.object({
        workshopActivityId: z.number().int(),
        content: z.string().min(1),
        attachmentKey: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [workshop] = await ctx.db
        .select()
        .from(workshops)
        .where(eq(workshops.activityId, input.workshopActivityId))
        .limit(1);
      if (!workshop) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Workshop is not configured yet",
        });
      }

      const { courseId } = await getActivityCourse(
        ctx.db,
        input.workshopActivityId,
      );
      await assertEnrolled(ctx.db, ctx, courseId);

      if (workshop.phase !== "submission") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Submissions are not open for this workshop",
        });
      }
      if (
        workshop.submissionDeadline &&
        new Date() > new Date(workshop.submissionDeadline)
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "The submission deadline has passed",
        });
      }

      const [submissionCount] = await ctx.db
        .select({ count: count() })
        .from(workshopSubmissions)
        .where(
          and(
            eq(
              workshopSubmissions.workshopActivityId,
              input.workshopActivityId,
            ),
            eq(workshopSubmissions.userId, ctx.session.user.id),
          ),
        );
      const maxSubmissions = workshop.maxSubmissions ?? 1;
      if (Number(submissionCount?.count ?? 0) >= maxSubmissions) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Maximum number of submissions reached",
        });
      }

      const [submission] = await ctx.db
        .insert(workshopSubmissions)
        .values({
          workshopActivityId: input.workshopActivityId,
          userId: ctx.session.user.id,
          content: input.content,
          attachmentKey: input.attachmentKey,
          submittedAt: new Date(),
        })
        .returning();
      return submission;
    }),

  /** List submissions for a workshop. */
  listSubmissions: protectedProcedure
    .input(z.object({ workshopActivityId: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const role = ctx.session.user.role;
      if (role === "teacher" || role === "admin") {
        // Only the course's teacher (or an admin) may see all submissions —
        // otherwise any teacher could read every student's work in any course.
        const teacherId = await getCourseTeacherId(
          ctx.db,
          input.workshopActivityId,
        );
        assertOwnerOrAdmin(ctx, teacherId);
        return ctx.db
          .select()
          .from(workshopSubmissions)
          .where(
            eq(
              workshopSubmissions.workshopActivityId,
              input.workshopActivityId,
            ),
          );
      }
      return ctx.db
        .select()
        .from(workshopSubmissions)
        .where(
          and(
            eq(
              workshopSubmissions.workshopActivityId,
              input.workshopActivityId,
            ),
            eq(workshopSubmissions.userId, ctx.session.user.id),
          ),
        );
    }),

  /** List peer submissions available for assessment (enrolled students). */
  listPeerSubmissions: protectedProcedure
    .input(z.object({ workshopActivityId: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const { courseId } = await getActivityCourse(
        ctx.db,
        input.workshopActivityId,
      );
      await assertEnrolled(ctx.db, ctx, courseId);

      // Scope "already assessed" to this workshop's submissions.
      const workshopSubmissionIds = ctx.db
        .select({ id: workshopSubmissions.id })
        .from(workshopSubmissions)
        .where(
          eq(workshopSubmissions.workshopActivityId, input.workshopActivityId),
        );

      const alreadyAssessed = ctx.db
        .select({ submissionId: workshopAssessments.submissionId })
        .from(workshopAssessments)
        .where(
          and(
            eq(workshopAssessments.assessorId, ctx.session.user.id),
            inArray(workshopAssessments.submissionId, workshopSubmissionIds),
          ),
        );

      return ctx.db
        .select()
        .from(workshopSubmissions)
        .where(
          and(
            eq(
              workshopSubmissions.workshopActivityId,
              input.workshopActivityId,
            ),
            not(eq(workshopSubmissions.userId, ctx.session.user.id)),
            notInArray(workshopSubmissions.id, alreadyAssessed),
          ),
        );
    }),

  /** Submit an assessment (peer or course teacher/admin). */
  submitAssessment: protectedProcedure
    .input(
      z.object({
        submissionId: z.number().int(),
        scores: z.record(z.string(), z.number()),
        feedback: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [submission] = await ctx.db
        .select()
        .from(workshopSubmissions)
        .where(eq(workshopSubmissions.id, input.submissionId))
        .limit(1);
      if (!submission) throw new TRPCError({ code: "NOT_FOUND" });

      // No self-assessment.
      if (submission.userId === ctx.session.user.id) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You cannot assess your own submission",
        });
      }

      const { courseId, teacherId } = await getActivityCourse(
        ctx.db,
        submission.workshopActivityId,
      );
      const isOwner =
        ctx.session.user.role === "admin" || teacherId === ctx.session.user.id;

      const [workshop] = await ctx.db
        .select({ phase: workshops.phase })
        .from(workshops)
        .where(eq(workshops.activityId, submission.workshopActivityId))
        .limit(1);

      if (!isOwner) {
        await assertEnrolled(ctx.db, ctx, courseId);
        if (workshop?.phase !== "assessment") {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Peer assessment is not open for this workshop",
          });
        }
      }

      // Validate submitted scores against the workshop rubric and compute the
      // total server-side — never trust a client-supplied totalScore.
      const rubrics = await ctx.db
        .select({
          id: workshopRubrics.id,
          maxPoints: workshopRubrics.maxPoints,
        })
        .from(workshopRubrics)
        .where(
          eq(workshopRubrics.workshopActivityId, submission.workshopActivityId),
        );

      const rubricById = new Map(rubrics.map((r) => [r.id.toString(), r]));
      const validatedScores: Record<string, number> = {};
      let totalScore = 0;
      for (const [key, rawScore] of Object.entries(input.scores)) {
        const rubric = rubricById.get(key);
        if (!rubric) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Score for unknown rubric criterion: ${key}`,
          });
        }
        if (!Number.isFinite(rawScore)) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Score for criterion ${key} is not a finite number`,
          });
        }
        const clamped = Math.min(Math.max(0, rawScore), rubric.maxPoints);
        validatedScores[key] = clamped;
        totalScore += clamped;
      }

      const [assessment] = await ctx.db
        .insert(workshopAssessments)
        .values({
          submissionId: input.submissionId,
          assessorId: ctx.session.user.id,
          scores: validatedScores,
          feedback: input.feedback,
          totalScore,
          submittedAt: new Date(),
        })
        .returning();
      return assessment;
    }),

  /** Get assessments for a submission (submitter, course members, owner). */
  getAssessments: protectedProcedure
    .input(z.object({ submissionId: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const [submission] = await ctx.db
        .select({
          id: workshopSubmissions.id,
          userId: workshopSubmissions.userId,
          workshopActivityId: workshopSubmissions.workshopActivityId,
        })
        .from(workshopSubmissions)
        .where(eq(workshopSubmissions.id, input.submissionId))
        .limit(1);
      if (!submission) throw new TRPCError({ code: "NOT_FOUND" });

      const { courseId, teacherId } = await getActivityCourse(
        ctx.db,
        submission.workshopActivityId,
      );
      const isOwner =
        ctx.session.user.role === "admin" || teacherId === ctx.session.user.id;
      const isSubmitter = submission.userId === ctx.session.user.id;
      if (!isOwner && !isSubmitter) {
        await assertEnrolled(ctx.db, ctx, courseId);
      }

      return ctx.db
        .select()
        .from(workshopAssessments)
        .where(eq(workshopAssessments.submissionId, input.submissionId));
    }),
});
