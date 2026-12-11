import { TRPCError } from "@trpc/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import {
  assertActivityAccess,
  assertActivityOwnership,
  assertEnrolled,
  getActivityCourse,
} from "~/server/api/ownership";
import {
  createTRPCRouter,
  protectedProcedure,
  strictRateLimitMiddleware,
  teacherProcedure,
} from "~/server/api/trpc";
import {
  assignmentSubmissions,
  assignments,
  grades,
  user,
} from "~/server/db/schema";

export const assignmentRouter = createTRPCRouter({
  /** Get assignment settings (course teacher/admin or enrolled learners). */
  getAssignment: protectedProcedure
    .input(z.object({ activityId: z.number().int() }))
    .query(async ({ ctx, input }) => {
      await assertActivityAccess(ctx.db, ctx, input.activityId);
      const [assignment] = await ctx.db
        .select()
        .from(assignments)
        .where(eq(assignments.activityId, input.activityId))
        .limit(1);
      return assignment ?? null;
    }),

  /** Upsert assignment settings (course teacher or admin). */
  upsertAssignment: teacherProcedure
    .input(
      z.object({
        activityId: z.number().int(),
        instructions: z.string().max(20_000).optional(),
        dueDate: z.date().optional(),
        latePolicy: z
          .enum(["accept_late", "late_penalty", "reject_late"])
          .default("accept_late"),
        // Null means unlimited resubmissions.
        maxSubmissions: z.number().int().min(1).max(10).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await assertActivityOwnership(ctx.db, ctx, input.activityId);
      const [assignment] = await ctx.db
        .insert(assignments)
        .values({
          activityId: input.activityId,
          instructions: input.instructions,
          dueDate: input.dueDate,
          latePolicy: input.latePolicy,
          maxSubmissions: input.maxSubmissions,
        })
        .onConflictDoUpdate({
          target: [assignments.activityId],
          set: {
            instructions: input.instructions,
            dueDate: input.dueDate,
            latePolicy: input.latePolicy,
            maxSubmissions: input.maxSubmissions,
          },
        })
        .returning();
      return assignment;
    }),

  /** Learner submits (or resubmits) their work. */
  submit: protectedProcedure
    .use(strictRateLimitMiddleware)
    .input(
      z
        .object({
          activityId: z.number().int(),
          content: z.string().max(50_000).optional(),
          attachmentKey: z.string().max(500).optional(),
          attachmentName: z.string().max(256).optional(),
        })
        .refine(
          (input) =>
            (input.content?.trim().length ?? 0) > 0 ||
            Boolean(input.attachmentKey),
          { message: "Provide text content or an attachment" },
        ),
    )
    .mutation(async ({ ctx, input }) => {
      const [assignment] = await ctx.db
        .select()
        .from(assignments)
        .where(eq(assignments.activityId, input.activityId))
        .limit(1);
      if (!assignment) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Assignment is not configured yet",
        });
      }

      const { courseId } = await getActivityCourse(ctx.db, input.activityId);
      await assertEnrolled(ctx.db, ctx, courseId);

      const now = new Date();
      const isLate =
        assignment.dueDate !== null && now > new Date(assignment.dueDate);
      if (isLate && assignment.latePolicy === "reject_late") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "The due date has passed and late submissions are rejected",
        });
      }

      if (assignment.maxSubmissions !== null) {
        const existing = await ctx.db
          .select({ id: assignmentSubmissions.id })
          .from(assignmentSubmissions)
          .where(
            and(
              eq(assignmentSubmissions.assignmentActivityId, input.activityId),
              eq(assignmentSubmissions.userId, ctx.session.user.id),
            ),
          );
        if (existing.length >= assignment.maxSubmissions) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Maximum number of submissions reached",
          });
        }
      }

      const trimmedContent = input.content?.trim();
      const [submission] = await ctx.db
        .insert(assignmentSubmissions)
        .values({
          assignmentActivityId: input.activityId,
          userId: ctx.session.user.id,
          content:
            trimmedContent !== undefined && trimmedContent.length > 0
              ? trimmedContent
              : null,
          attachmentKey: input.attachmentKey,
          attachmentName: input.attachmentName,
          isLate,
          submittedAt: now,
        })
        .returning();
      return submission;
    }),

  /**
   * List submissions. Course teachers/admins see all submissions with
   * student names and current grades; learners see only their own.
   */
  listSubmissions: protectedProcedure
    .input(z.object({ activityId: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const { courseId } = await getActivityCourse(ctx.db, input.activityId);

      const role = ctx.session.user.role;
      const isManager = role === "teacher" || role === "admin";
      if (isManager) {
        await assertActivityOwnership(ctx.db, ctx, input.activityId);
      } else {
        await assertEnrolled(ctx.db, ctx, courseId);
      }

      const scope = isManager
        ? eq(assignmentSubmissions.assignmentActivityId, input.activityId)
        : and(
            eq(assignmentSubmissions.assignmentActivityId, input.activityId),
            eq(assignmentSubmissions.userId, ctx.session.user.id),
          );

      return ctx.db
        .select({
          id: assignmentSubmissions.id,
          userId: assignmentSubmissions.userId,
          studentName: user.name,
          studentEmail: user.email,
          content: assignmentSubmissions.content,
          attachmentKey: assignmentSubmissions.attachmentKey,
          attachmentName: assignmentSubmissions.attachmentName,
          isLate: assignmentSubmissions.isLate,
          submittedAt: assignmentSubmissions.submittedAt,
          rawScore: grades.rawScore,
          maxScore: grades.maxScore,
          percentage: grades.percentage,
          letterGrade: grades.letterGrade,
          feedback: grades.feedback,
          gradedAt: grades.gradedAt,
        })
        .from(assignmentSubmissions)
        .innerJoin(user, eq(assignmentSubmissions.userId, user.id))
        .leftJoin(
          grades,
          and(
            eq(grades.activityId, input.activityId),
            eq(grades.userId, assignmentSubmissions.userId),
          ),
        )
        .where(scope)
        .orderBy(desc(assignmentSubmissions.submittedAt));
    }),
});
