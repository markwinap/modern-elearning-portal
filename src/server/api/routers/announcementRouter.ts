import { TRPCError } from "@trpc/server";
import { and, desc, eq, gt, isNull, lte, or } from "drizzle-orm";
import { z } from "zod";

import { assertEnrolled } from "~/server/api/ownership";
import {
  assertOwnerOrAdmin,
  createTRPCRouter,
  protectedProcedure,
  teacherProcedure,
} from "~/server/api/trpc";
import { sendNotificationEmail } from "~/server/lib/notifications";
import {
  announcements,
  courses,
  enrollments,
  notifications,
} from "~/server/db/schema";

export const announcementRouter = createTRPCRouter({
  /**
   * List announcements for a course (enrolled members or course teacher).
   *
   * Learners only see announcements inside their visibility window
   * (`scheduledAt` <= now < `expiresAt`, either end optional). The course
   * teacher and admins see everything, including scheduled and expired rows,
   * so they can manage them.
   */
  listByCourse: protectedProcedure
    .input(z.object({ courseId: z.number().int() }))
    .query(async ({ ctx, input }) => {
      await assertEnrolled(ctx.db, ctx, input.courseId);
      const [course] = await ctx.db
        .select({ teacherId: courses.teacherId })
        .from(courses)
        .where(eq(courses.id, input.courseId))
        .limit(1);
      if (!course) throw new TRPCError({ code: "NOT_FOUND" });

      const isStaff =
        ctx.session.user.role === "admin" ||
        course.teacherId === ctx.session.user.id;
      const now = new Date();
      const visible = and(
        or(
          isNull(announcements.scheduledAt),
          lte(announcements.scheduledAt, now),
        ),
        or(isNull(announcements.expiresAt), gt(announcements.expiresAt, now)),
      );

      return ctx.db
        .select()
        .from(announcements)
        .where(
          isStaff
            ? eq(announcements.courseId, input.courseId)
            : and(eq(announcements.courseId, input.courseId), visible),
        )
        .orderBy(desc(announcements.createdAt));
    }),

  /**
   * Create an announcement (teacher of the course), optionally scheduled
   * (`scheduledAt` in the future) and/or expiring (`expiresAt`).
   *
   * Notifications go out immediately, but only for announcements that are
   * visible right away — a scheduled announcement surfaces on the dashboard
   * and course page when its window opens, without a push notification.
   */
  create: teacherProcedure
    .input(
      z.object({
        courseId: z.number().int(),
        title: z.string().min(1).max(256),
        content: z.string().min(1),
        scheduledAt: z.coerce.date().optional(),
        expiresAt: z.coerce.date().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (
        input.scheduledAt &&
        input.expiresAt &&
        input.scheduledAt > input.expiresAt
      ) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "scheduledAt must be before expiresAt",
        });
      }
      const [course] = await ctx.db
        .select({
          teacherId: courses.teacherId,
          title: courses.title,
          slug: courses.slug,
        })
        .from(courses)
        .where(eq(courses.id, input.courseId))
        .limit(1);
      if (!course) throw new TRPCError({ code: "NOT_FOUND" });
      assertOwnerOrAdmin(ctx, course.teacherId);
      const [announcement] = await ctx.db
        .insert(announcements)
        .values({
          courseId: input.courseId,
          title: input.title,
          content: input.content,
          scheduledAt: input.scheduledAt,
          expiresAt: input.expiresAt,
          authorId: ctx.session.user.id,
        })
        .returning();
      if (!announcement) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      }

      // Scheduled announcements become visible later; notify only when the
      // window is already open so recipients don't get notified about
      // announcements they can't see yet.
      const visibleNow = !input.scheduledAt || input.scheduledAt <= new Date();
      if (!visibleNow) {
        return announcement;
      }

      const recipients = await ctx.db
        .select({ userId: enrollments.userId })
        .from(enrollments)
        .where(
          and(
            eq(enrollments.courseId, input.courseId),
            eq(enrollments.status, "active"),
          ),
        );

      const recipientValues = recipients
        .map((recipient) => recipient.userId)
        .filter((userId) => userId !== ctx.session.user.id)
        .map((userId) => ({
          userId,
          type: "announcement_posted",
          payload: {
            courseId: input.courseId,
            courseSlug: course.slug,
            courseTitle: course.title,
            announcementId: announcement.id,
            title: announcement.title,
          },
        }));

      if (recipientValues.length > 0) {
        const created = await ctx.db
          .insert(notifications)
          .values(recipientValues)
          .returning();
        for (const notification of created) {
          await sendNotificationEmail(notification).catch(() => undefined);
        }
      }

      return announcement;
    }),

  delete: teacherProcedure
    .input(z.object({ id: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      const [announcement] = await ctx.db
        .select({
          courseId: announcements.courseId,
          authorId: announcements.authorId,
        })
        .from(announcements)
        .where(eq(announcements.id, input.id))
        .limit(1);
      if (!announcement) throw new TRPCError({ code: "NOT_FOUND" });
      assertOwnerOrAdmin(ctx, announcement.authorId);
      await ctx.db.delete(announcements).where(eq(announcements.id, input.id));
    }),
});
