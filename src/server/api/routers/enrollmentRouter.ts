import { TRPCError } from "@trpc/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";

import {
  assertOwnerOrAdmin,
  createTRPCRouter,
  protectedProcedure,
  strictRateLimitMiddleware,
  teacherProcedure,
} from "~/server/api/trpc";
import { createNotification } from "~/server/lib/notifications";
import { logAuditEvent } from "~/server/lib/audit";
import {
  courses,
  enrollments,
  platformSettings,
  user,
} from "~/server/db/schema";

/** Max student rows accepted in a single roster import. */
const ROSTER_IMPORT_MAX_ROWS = 500;

/**
 * Constant-time access-key comparison. Both sides are SHA-256 hashed first so
 * the comparison is length-independent and does not leak key length or
 * content through timing.
 */
function accessKeysMatch(
  expected: string,
  actual: string | undefined,
): boolean {
  const expectedHash = createHash("sha256").update(expected).digest();
  const actualHash = createHash("sha256")
    .update(actual ?? "")
    .digest();
  return timingSafeEqual(expectedHash, actualHash);
}

interface RosterRow {
  /** 1-based line number in the uploaded CSV, for error reporting. */
  line: number;
  email: string;
}

interface RosterParseResult {
  rows: RosterRow[];
  /** Non-empty lines that don't parse as `email[,name]` data rows. */
  invalid: { line: number; content: string }[];
}

/**
 * Parses a roster CSV: one student per line with `email` in the first column
 * and an optional `name` in the second. A conventional `email,name` header
 * row and blank lines are skipped; anything else that isn't a valid email
 * is reported back as invalid.
 */
function parseRosterCsv(content: string): RosterParseResult {
  const rows: RosterRow[] = [];
  const invalid: { line: number; content: string }[] = [];
  const lines = content.replace(/^\uFEFF/, "").split(/\r?\n/);

  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (!line) return;
    // Skip a conventional header row.
    if (index === 0 && /^e-?mail(\s*,|$)/i.test(line)) return;
    const email = (line.split(",")[0] ?? "").trim().toLowerCase();
    const parsed = z.email().safeParse(email);
    if (!parsed.success) {
      invalid.push({ line: index + 1, content: line });
      return;
    }
    rows.push({ line: index + 1, email: parsed.data });
  });

  return { rows, invalid };
}

export const enrollmentRouter = createTRPCRouter({
  enroll: protectedProcedure
    .use(strictRateLimitMiddleware)
    .input(
      z.object({
        courseId: z.number().int(),
        accessKey: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [course] = await ctx.db
        .select({
          status: courses.status,
          accessKey: courses.accessKey,
          maxEnrollments: courses.maxEnrollments,
          teacherId: courses.teacherId,
          title: courses.title,
          slug: courses.slug,
        })
        .from(courses)
        .where(eq(courses.id, input.courseId))
        .limit(1);
      if (!course) throw new TRPCError({ code: "NOT_FOUND" });
      if (course.status !== "published")
        throw new TRPCError({ code: "FORBIDDEN" });
      if (
        course.accessKey &&
        !accessKeysMatch(course.accessKey, input.accessKey)
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Invalid access key",
        });
      }

      const [settings] = await ctx.db
        .select({
          defaultEnrollmentMode: platformSettings.defaultEnrollmentMode,
        })
        .from(platformSettings)
        .orderBy(desc(platformSettings.id))
        .limit(1);
      const requiresApproval = settings?.defaultEnrollmentMode === "approval";

      if (course.maxEnrollments) {
        const [cnt] = await ctx.db
          .select({ count: sql<number>`count(*)::int` })
          .from(enrollments)
          .where(
            and(
              eq(enrollments.courseId, input.courseId),
              eq(enrollments.status, "active"),
            ),
          );
        if ((cnt?.count ?? 0) >= course.maxEnrollments) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Course is full" });
        }
      }
      const [existing] = await ctx.db
        .select()
        .from(enrollments)
        .where(
          and(
            eq(enrollments.courseId, input.courseId),
            eq(enrollments.userId, ctx.session.user.id),
          ),
        )
        .limit(1);
      if (existing && existing.status !== "rejected") return existing;

      const newStatus = requiresApproval ? "pending" : "active";
      let enrollment: typeof existing;

      if (existing) {
        // A previously rejected student is re-applying
        [enrollment] = await ctx.db
          .update(enrollments)
          .set({
            status: newStatus,
            enrolledAt: new Date(),
            reviewedBy: null,
            reviewedAt: null,
            rejectionReason: null,
          })
          .where(eq(enrollments.id, existing.id))
          .returning();
      } else {
        [enrollment] = await ctx.db
          .insert(enrollments)
          .values({
            courseId: input.courseId,
            userId: ctx.session.user.id,
            role: "student",
            status: newStatus,
          })
          .returning();
      }

      if (!enrollment) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      }

      if (course.teacherId !== ctx.session.user.id) {
        await createNotification({
          userId: course.teacherId,
          type: requiresApproval ? "enrollment_request" : "course_enrollment",
          payload: {
            courseId: input.courseId,
            courseSlug: course.slug,
            courseTitle: course.title,
            enrollmentId: enrollment.id,
            studentId: ctx.session.user.id,
            status: newStatus,
          },
        });
      }

      return enrollment;
    }),

  unenroll: protectedProcedure
    .input(z.object({ courseId: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .delete(enrollments)
        .where(
          and(
            eq(enrollments.courseId, input.courseId),
            eq(enrollments.userId, ctx.session.user.id),
          ),
        );
    }),

  getMyEnrollments: protectedProcedure.query(async ({ ctx }) => {
    return ctx.db
      .select({
        id: enrollments.id,
        courseId: enrollments.courseId,
        status: enrollments.status,
        enrolledAt: enrollments.enrolledAt,
        courseTitle: courses.title,
        courseSlug: courses.slug,
        courseCoverImageUrl: courses.coverImageUrl,
      })
      .from(enrollments)
      .innerJoin(courses, eq(enrollments.courseId, courses.id))
      .where(eq(enrollments.userId, ctx.session.user.id))
      .orderBy(desc(enrollments.enrolledAt));
  }),

  getStudents: teacherProcedure
    .input(z.object({ courseId: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const [course] = await ctx.db
        .select({ teacherId: courses.teacherId })
        .from(courses)
        .where(eq(courses.id, input.courseId))
        .limit(1);
      assertOwnerOrAdmin(ctx, course?.teacherId);
      return ctx.db
        .select({
          enrollmentId: enrollments.id,
          userId: enrollments.userId,
          status: enrollments.status,
          enrolledAt: enrollments.enrolledAt,
          userName: user.name,
          userEmail: user.email,
        })
        .from(enrollments)
        .innerJoin(user, eq(enrollments.userId, user.id))
        .where(
          and(
            eq(enrollments.courseId, input.courseId),
            eq(enrollments.role, "student"),
          ),
        );
    }),

  updateStatus: teacherProcedure
    .input(
      z.object({
        enrollmentId: z.number().int(),
        status: z.enum(["active", "suspended", "completed", "waitlisted"]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [enrollment] = await ctx.db
        .select({
          courseId: enrollments.courseId,
          userId: enrollments.userId,
          status: enrollments.status,
        })
        .from(enrollments)
        .where(eq(enrollments.id, input.enrollmentId))
        .limit(1);
      if (!enrollment) throw new TRPCError({ code: "NOT_FOUND" });
      const [course] = await ctx.db
        .select({
          teacherId: courses.teacherId,
          title: courses.title,
          slug: courses.slug,
        })
        .from(courses)
        .where(eq(courses.id, enrollment.courseId))
        .limit(1);
      assertOwnerOrAdmin(ctx, course?.teacherId);
      await ctx.db
        .update(enrollments)
        .set({ status: input.status })
        .where(eq(enrollments.id, input.enrollmentId));

      if (
        enrollment.userId !== ctx.session.user.id &&
        enrollment.status !== input.status
      ) {
        await createNotification({
          userId: enrollment.userId,
          type: "enrollment_status_changed",
          payload: {
            enrollmentId: input.enrollmentId,
            courseId: enrollment.courseId,
            courseSlug: course?.slug,
            courseTitle: course?.title,
            oldStatus: enrollment.status,
            newStatus: input.status,
          },
        });
      }
    }),

  /**
   * Bulk-enroll existing platform users from a CSV roster (SUGGESTIONS #17).
   * Rows are `email[,name]`; accounts are matched by email — unknown emails
   * are reported back as errors rather than silently creating accounts.
   * Existing enrollments are skipped, except previously rejected ones, which
   * the roster re-admits (the roster is authoritative).
   */
  importRoster: teacherProcedure
    .use(strictRateLimitMiddleware)
    .input(
      z.object({
        courseId: z.number().int(),
        csv: z.string().max(200_000),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [course] = await ctx.db
        .select({
          teacherId: courses.teacherId,
          title: courses.title,
          slug: courses.slug,
          maxEnrollments: courses.maxEnrollments,
        })
        .from(courses)
        .where(eq(courses.id, input.courseId))
        .limit(1);
      if (!course) throw new TRPCError({ code: "NOT_FOUND" });
      assertOwnerOrAdmin(ctx, course.teacherId);

      const { rows, invalid } = parseRosterCsv(input.csv);
      if (rows.length + invalid.length === 0) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "No student rows found — expected one email per line.",
        });
      }
      if (rows.length > ROSTER_IMPORT_MAX_ROWS) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Rosters are limited to ${ROSTER_IMPORT_MAX_ROWS} students per import.`,
        });
      }

      const [cnt] = await ctx.db
        .select({ count: sql<number>`count(*)::int` })
        .from(enrollments)
        .where(
          and(
            eq(enrollments.courseId, input.courseId),
            eq(enrollments.status, "active"),
          ),
        );
      let activeCount = cnt?.count ?? 0;

      const errors: { line: number; email: string; reason: string }[] =
        invalid.map((row) => ({
          line: row.line,
          email: row.content,
          reason: "Not a valid email address",
        }));
      let enrolled = 0;
      let skipped = 0;

      const notifyRosterEnrollment = (userId: string) =>
        createNotification({
          userId,
          type: "roster_enrolled",
          payload: {
            courseId: input.courseId,
            courseSlug: course.slug,
            courseTitle: course.title,
          },
        });

      for (const row of rows) {
        const [account] = await ctx.db
          .select({ id: user.id })
          .from(user)
          .where(eq(user.email, row.email))
          .limit(1);
        if (!account) {
          errors.push({
            line: row.line,
            email: row.email,
            reason: "No account with this email",
          });
          continue;
        }
        if (course.maxEnrollments && activeCount >= course.maxEnrollments) {
          errors.push({
            line: row.line,
            email: row.email,
            reason: "Course is full",
          });
          continue;
        }

        const [existing] = await ctx.db
          .select({ id: enrollments.id, status: enrollments.status })
          .from(enrollments)
          .where(
            and(
              eq(enrollments.courseId, input.courseId),
              eq(enrollments.userId, account.id),
            ),
          )
          .limit(1);

        if (existing) {
          if (existing.status === "rejected") {
            await ctx.db
              .update(enrollments)
              .set({
                status: "active",
                enrolledAt: new Date(),
                reviewedBy: ctx.session.user.id,
                reviewedAt: new Date(),
                rejectionReason: null,
              })
              .where(eq(enrollments.id, existing.id));
            activeCount += 1;
            enrolled += 1;
            await notifyRosterEnrollment(account.id);
          } else {
            skipped += 1;
          }
          continue;
        }

        await ctx.db.insert(enrollments).values({
          courseId: input.courseId,
          userId: account.id,
          role: "student",
          status: "active",
          reviewedBy: ctx.session.user.id,
          reviewedAt: new Date(),
        });
        activeCount += 1;
        enrolled += 1;

        await notifyRosterEnrollment(account.id);
      }

      await logAuditEvent(ctx, {
        action: "enrollment.importRoster",
        actorId: ctx.session.user.id,
        resourceType: "course",
        resourceId: input.courseId,
        metadata: { enrolled, skipped, errorCount: errors.length },
      });

      return { enrolled, skipped, errors };
    }),

  isEnrolled: protectedProcedure
    .input(z.object({ courseId: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const [row] = await ctx.db
        .select({
          id: enrollments.id,
          status: enrollments.status,
          rejectionReason: enrollments.rejectionReason,
        })
        .from(enrollments)
        .where(
          and(
            eq(enrollments.courseId, input.courseId),
            eq(enrollments.userId, ctx.session.user.id),
          ),
        )
        .limit(1);
      return row ?? null;
    }),

  /** List pending enrollment requests for a course. */
  listPending: teacherProcedure
    .input(z.object({ courseId: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const [course] = await ctx.db
        .select({ teacherId: courses.teacherId })
        .from(courses)
        .where(eq(courses.id, input.courseId))
        .limit(1);
      assertOwnerOrAdmin(ctx, course?.teacherId);
      return ctx.db
        .select({
          enrollmentId: enrollments.id,
          userId: enrollments.userId,
          status: enrollments.status,
          enrolledAt: enrollments.enrolledAt,
          userName: user.name,
          userEmail: user.email,
        })
        .from(enrollments)
        .innerJoin(user, eq(enrollments.userId, user.id))
        .where(
          and(
            eq(enrollments.courseId, input.courseId),
            eq(enrollments.status, "pending"),
          ),
        )
        .orderBy(desc(enrollments.enrolledAt));
    }),

  /** Approve a pending enrollment request. */
  approve: teacherProcedure
    .input(z.object({ enrollmentId: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      const [enrollment] = await ctx.db
        .select({
          id: enrollments.id,
          courseId: enrollments.courseId,
          userId: enrollments.userId,
          status: enrollments.status,
        })
        .from(enrollments)
        .where(eq(enrollments.id, input.enrollmentId))
        .limit(1);
      if (!enrollment) throw new TRPCError({ code: "NOT_FOUND" });
      if (enrollment.status !== "pending") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Enrollment is not pending",
        });
      }

      const [course] = await ctx.db
        .select({
          teacherId: courses.teacherId,
          maxEnrollments: courses.maxEnrollments,
          title: courses.title,
          slug: courses.slug,
        })
        .from(courses)
        .where(eq(courses.id, enrollment.courseId))
        .limit(1);
      assertOwnerOrAdmin(ctx, course?.teacherId);

      if (course?.maxEnrollments) {
        const [cnt] = await ctx.db
          .select({ count: sql<number>`count(*)::int` })
          .from(enrollments)
          .where(
            and(
              eq(enrollments.courseId, enrollment.courseId),
              eq(enrollments.status, "active"),
            ),
          );
        if ((cnt?.count ?? 0) >= course.maxEnrollments) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Course is full" });
        }
      }

      const [updated] = await ctx.db
        .update(enrollments)
        .set({
          status: "active",
          reviewedBy: ctx.session.user.id,
          reviewedAt: new Date(),
        })
        .where(eq(enrollments.id, input.enrollmentId))
        .returning();

      if (updated) {
        await createNotification({
          userId: enrollment.userId,
          type: "enrollment_approved",
          payload: {
            enrollmentId: updated.id,
            courseId: enrollment.courseId,
            courseSlug: course?.slug,
            courseTitle: course?.title,
          },
        });

        await logAuditEvent(ctx, {
          action: "enrollment.approve",
          actorId: ctx.session.user.id,
          resourceType: "enrollment",
          resourceId: updated.id,
          metadata: {
            courseId: enrollment.courseId,
            studentId: enrollment.userId,
          },
        });
      }

      return updated;
    }),

  /** Reject a pending enrollment request. */
  reject: teacherProcedure
    .input(
      z.object({
        enrollmentId: z.number().int(),
        reason: z.string().max(500).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [enrollment] = await ctx.db
        .select({
          id: enrollments.id,
          courseId: enrollments.courseId,
          userId: enrollments.userId,
          status: enrollments.status,
        })
        .from(enrollments)
        .where(eq(enrollments.id, input.enrollmentId))
        .limit(1);
      if (!enrollment) throw new TRPCError({ code: "NOT_FOUND" });
      if (enrollment.status !== "pending") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Enrollment is not pending",
        });
      }

      const [course] = await ctx.db
        .select({
          teacherId: courses.teacherId,
          title: courses.title,
          slug: courses.slug,
        })
        .from(courses)
        .where(eq(courses.id, enrollment.courseId))
        .limit(1);
      assertOwnerOrAdmin(ctx, course?.teacherId);

      const [updated] = await ctx.db
        .update(enrollments)
        .set({
          status: "rejected",
          reviewedBy: ctx.session.user.id,
          reviewedAt: new Date(),
          rejectionReason: input.reason ?? null,
        })
        .where(eq(enrollments.id, input.enrollmentId))
        .returning();

      if (updated) {
        await createNotification({
          userId: enrollment.userId,
          type: "enrollment_rejected",
          payload: {
            enrollmentId: updated.id,
            courseId: enrollment.courseId,
            courseSlug: course?.slug,
            courseTitle: course?.title,
            reason: input.reason,
          },
        });

        await logAuditEvent(ctx, {
          action: "enrollment.reject",
          actorId: ctx.session.user.id,
          resourceType: "enrollment",
          resourceId: updated.id,
          metadata: {
            courseId: enrollment.courseId,
            studentId: enrollment.userId,
            reason: input.reason,
          },
        });
      }

      return updated;
    }),
});
