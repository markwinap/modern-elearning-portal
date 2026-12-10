import { TRPCError } from "@trpc/server";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";

import {
  adminProcedure,
  createTRPCRouter,
  protectedProcedure,
  teacherProcedure,
} from "~/server/api/trpc";
import { auth } from "~/server/better-auth";
import {
  account,
  activities,
  activityProgress,
  announcements,
  badgeDefinitions,
  certificates,
  courseProgress,
  courseSections,
  courses,
  enrollments,
  gradeCategories,
  grades,
  learningPaths,
  messageThreads,
  messages,
  notificationPreferences,
  pathEnrollments,
  pointsLedger,
  quizAttempts,
  session,
  twoFactor,
  user,
  userBadges,
  userLevels,
  userStreaks,
  verification,
  workshopSubmissions,
} from "~/server/db/schema";
import { logAuditEvent } from "~/server/lib/audit";

export const userRouter = createTRPCRouter({
  /** Get the currently authenticated user's profile. */
  getMe: protectedProcedure.query(async ({ ctx }) => {
    const [me] = await ctx.db
      .select()
      .from(user)
      .where(eq(user.id, ctx.session.user.id))
      .limit(1);
    if (!me) throw new TRPCError({ code: "NOT_FOUND" });
    return me;
  }),

  /** Student dashboard counters for the currently authenticated user. */
  getDashboardStats: protectedProcedure.query(async ({ ctx }) => {
    const role =
      (ctx.session.user.role as "student" | "teacher" | "admin") ?? "student";

    if (role === "admin") {
      const [
        usersResult,
        coursesResult,
        enrollmentsResult,
        completedActivitiesResult,
      ] = await Promise.all([
        ctx.db.select({ count: sql<number>`count(*)::int` }).from(user),
        ctx.db.select({ count: sql<number>`count(*)::int` }).from(courses),
        ctx.db.select({ count: sql<number>`count(*)::int` }).from(enrollments),
        ctx.db
          .select({ count: sql<number>`count(*)::int` })
          .from(activityProgress)
          .where(eq(activityProgress.status, "completed")),
      ]);

      return {
        role,
        users: usersResult?.[0]?.count ?? 0,
        courses: coursesResult?.[0]?.count ?? 0,
        enrollments: enrollmentsResult?.[0]?.count ?? 0,
        completedActivities: completedActivitiesResult?.[0]?.count ?? 0,
      };
    }

    if (role === "teacher") {
      const [
        teachingCoursesResult,
        publishedCoursesResult,
        activeStudentsResult,
      ] = await Promise.all([
        ctx.db
          .select({ count: sql<number>`count(*)::int` })
          .from(courses)
          .where(eq(courses.teacherId, ctx.session.user.id)),
        ctx.db
          .select({ count: sql<number>`count(*)::int` })
          .from(courses)
          .where(
            and(
              eq(courses.teacherId, ctx.session.user.id),
              eq(courses.status, "published"),
            ),
          ),
        ctx.db
          .select({ count: sql<number>`count(*)::int` })
          .from(enrollments)
          .innerJoin(courses, eq(enrollments.courseId, courses.id))
          .where(
            and(
              eq(courses.teacherId, ctx.session.user.id),
              eq(enrollments.role, "student"),
              eq(enrollments.status, "active"),
            ),
          ),
      ]);

      const teachingCourses = teachingCoursesResult?.[0]?.count ?? 0;
      const activeStudents = activeStudentsResult?.[0]?.count ?? 0;

      return {
        role,
        teachingCourses,
        publishedCourses: publishedCoursesResult?.[0]?.count ?? 0,
        activeStudents,
        avgStudentsPerCourse:
          teachingCourses > 0
            ? Math.round((activeStudents / teachingCourses) * 10) / 10
            : 0,
      };
    }

    const [
      enrolledCoursesResult,
      completedActivitiesResult,
      timeSpentResult,
      averageGradeResult,
    ] = await Promise.all([
      ctx.db
        .select({ count: sql<number>`count(*)::int` })
        .from(enrollments)
        .where(
          and(
            eq(enrollments.userId, ctx.session.user.id),
            eq(enrollments.status, "active"),
          ),
        ),
      ctx.db
        .select({ count: sql<number>`count(*)::int` })
        .from(activityProgress)
        .where(
          and(
            eq(activityProgress.userId, ctx.session.user.id),
            eq(activityProgress.status, "completed"),
          ),
        ),
      ctx.db
        .select({
          seconds: sql<number>`coalesce(sum(${activityProgress.timeSpentSecs}), 0)::int`,
        })
        .from(activityProgress)
        .where(eq(activityProgress.userId, ctx.session.user.id)),
      ctx.db
        .select({
          average: sql<number | null>`avg(${grades.percentage})::float`,
        })
        .from(grades)
        .innerJoin(activities, eq(grades.activityId, activities.id))
        .innerJoin(courseSections, eq(activities.sectionId, courseSections.id))
        .where(
          and(
            eq(grades.userId, ctx.session.user.id),
            eq(activities.gradable, true),
            eq(courseSections.gradable, true),
            isNotNull(grades.percentage),
          ),
        ),
    ]);

    const totalSeconds = timeSpentResult?.[0]?.seconds ?? 0;
    const hoursLearned = Math.round((totalSeconds / 3600) * 10) / 10;
    const averageGradeRaw = averageGradeResult?.[0]?.average ?? null;

    return {
      role,
      enrolledCourses: enrolledCoursesResult?.[0]?.count ?? 0,
      completedActivities: completedActivitiesResult?.[0]?.count ?? 0,
      hoursLearned,
      averageGrade:
        averageGradeRaw === null
          ? null
          : Math.round(Number(averageGradeRaw) * 10) / 10,
    };
  }),

  /** List all users (admin only). */
  listUsers: adminProcedure
    .input(
      z.object({
        page: z.number().int().min(1).default(1),
        limit: z.number().int().min(1).max(100).default(20),
        search: z.string().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const offset = (input.page - 1) * input.limit;

      const rows = await ctx.db
        .select({
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          banned: user.banned,
          createdAt: user.createdAt,
        })
        .from(user)
        .limit(input.limit)
        .offset(offset);

      return rows;
    }),

  /** List teachers/admins for course assignment. */
  listTeachers: teacherProcedure.query(async ({ ctx }) => {
    return ctx.db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      })
      .from(user)
      .where(inArray(user.role, ["teacher", "admin"]));
  }),

  /** Set a user's role (admin only). */
  setRole: adminProcedure
    .input(
      z.object({
        userId: z.string(),
        role: z.enum(["student", "teacher", "admin"]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .update(user)
        .set({ role: input.role })
        .where(eq(user.id, input.userId));

      await logAuditEvent(ctx, {
        action: "user.setRole",
        actorId: ctx.session.user.id,
        resourceType: "user",
        resourceId: input.userId,
        metadata: { newRole: input.role },
      });
    }),

  /** Ban a user (admin only). */
  banUser: adminProcedure
    .input(
      z.object({
        userId: z.string(),
        reason: z.string().min(1),
        expiresAt: z.date().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .update(user)
        .set({
          banned: true,
          banReason: input.reason,
          banExpires: input.expiresAt ?? null,
        })
        .where(eq(user.id, input.userId));

      await logAuditEvent(ctx, {
        action: "user.ban",
        actorId: ctx.session.user.id,
        resourceType: "user",
        resourceId: input.userId,
        metadata: { reason: input.reason, expiresAt: input.expiresAt },
      });
    }),

  /** Unban a user (admin only). */
  unbanUser: adminProcedure
    .input(z.object({ userId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .update(user)
        .set({ banned: false, banReason: null, banExpires: null })
        .where(eq(user.id, input.userId));

      await logAuditEvent(ctx, {
        action: "user.unban",
        actorId: ctx.session.user.id,
        resourceType: "user",
        resourceId: input.userId,
      });
    }),

  /** Platform-wide stats (admin only). */
  getStats: adminProcedure.query(async ({ ctx }) => {
    const [userCount] = await ctx.db
      .select({ count: sql<number>`count(*)::int` })
      .from(user);
    const [courseCount] = await ctx.db
      .select({ count: sql<number>`count(*)::int` })
      .from(courses);
    const [enrollmentCount] = await ctx.db
      .select({ count: sql<number>`count(*)::int` })
      .from(enrollments);
    return {
      users: userCount?.count ?? 0,
      courses: courseCount?.count ?? 0,
      enrollments: enrollmentCount?.count ?? 0,
    };
  }),

  /**
   * Full personal-data export (GDPR/CCPA portability, SUGGESTIONS #19).
   * Everything the account holds: profile, preferences, enrollments,
   * progress, assessments, achievements, and communication authored by
   * the user. Returned as JSON; the profile UI offers it as a download.
   */
  exportData: protectedProcedure.query(async ({ ctx }) => {
    const userId = ctx.session.user.id;
    const [me] = await ctx.db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        createdAt: user.createdAt,
      })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    if (!me) throw new TRPCError({ code: "NOT_FOUND" });

    const [
      preferences,
      enrollmentRows,
      ownedCourses,
      progressRows,
      courseProgressRows,
      pathRows,
      quizAttemptRows,
      gradeRows,
      certificateRows,
      badgeRows,
      pointsRows,
      levelRows,
      streakRows,
      threadRows,
      messageRows,
      announcementRows,
      workshopRows,
    ] = await Promise.all([
      ctx.db
        .select({
          emailEnabled: notificationPreferences.emailEnabled,
          digestFrequency: notificationPreferences.digestFrequency,
        })
        .from(notificationPreferences)
        .where(eq(notificationPreferences.userId, userId))
        .limit(1),
      ctx.db
        .select({
          courseId: courses.id,
          courseTitle: courses.title,
          courseSlug: courses.slug,
          role: enrollments.role,
          status: enrollments.status,
          enrolledAt: enrollments.enrolledAt,
        })
        .from(enrollments)
        .innerJoin(courses, eq(enrollments.courseId, courses.id))
        .where(eq(enrollments.userId, userId)),
      ctx.db
        .select({
          id: courses.id,
          title: courses.title,
          slug: courses.slug,
          status: courses.status,
        })
        .from(courses)
        .where(eq(courses.teacherId, userId)),
      ctx.db
        .select({
          activityTitle: activities.title,
          status: activityProgress.status,
          completedAt: activityProgress.completedAt,
          timeSpentSecs: activityProgress.timeSpentSecs,
        })
        .from(activityProgress)
        .leftJoin(activities, eq(activityProgress.activityId, activities.id))
        .where(eq(activityProgress.userId, userId)),
      ctx.db
        .select({
          courseTitle: courses.title,
          progressPct: courseProgress.progressPct,
          completedAt: courseProgress.completedAt,
        })
        .from(courseProgress)
        .leftJoin(courses, eq(courseProgress.courseId, courses.id))
        .where(eq(courseProgress.userId, userId)),
      ctx.db
        .select({
          pathTitle: learningPaths.title,
          progressPct: pathEnrollments.progressPct,
          startedAt: pathEnrollments.startedAt,
          completedAt: pathEnrollments.completedAt,
        })
        .from(pathEnrollments)
        .leftJoin(learningPaths, eq(pathEnrollments.pathId, learningPaths.id))
        .where(eq(pathEnrollments.userId, userId)),
      ctx.db
        .select({
          activityTitle: activities.title,
          courseTitle: courses.title,
          score: quizAttempts.score,
          maxScore: quizAttempts.maxScore,
          startedAt: quizAttempts.startedAt,
          submittedAt: quizAttempts.submittedAt,
        })
        .from(quizAttempts)
        .leftJoin(activities, eq(quizAttempts.quizActivityId, activities.id))
        .leftJoin(courseSections, eq(activities.sectionId, courseSections.id))
        .leftJoin(courses, eq(courseSections.courseId, courses.id))
        .where(eq(quizAttempts.userId, userId)),
      ctx.db
        .select({
          activityTitle: activities.title,
          courseTitle: courses.title,
          rawScore: grades.rawScore,
          maxScore: grades.maxScore,
          percentage: grades.percentage,
          letterGrade: grades.letterGrade,
          feedback: grades.feedback,
          gradedAt: grades.gradedAt,
        })
        .from(grades)
        .leftJoin(activities, eq(grades.activityId, activities.id))
        .leftJoin(
          gradeCategories,
          eq(grades.gradeCategoryId, gradeCategories.id),
        )
        .leftJoin(courses, eq(gradeCategories.courseId, courses.id))
        .where(eq(grades.userId, userId)),
      ctx.db
        .select({
          courseTitle: courses.title,
          serial: certificates.serial,
          issuedAt: certificates.issuedAt,
          revokedAt: certificates.revokedAt,
        })
        .from(certificates)
        .leftJoin(courses, eq(certificates.courseId, courses.id))
        .where(eq(certificates.userId, userId)),
      ctx.db
        .select({
          badge: badgeDefinitions.name,
          description: badgeDefinitions.description,
          awardedAt: userBadges.awardedAt,
        })
        .from(userBadges)
        .leftJoin(badgeDefinitions, eq(userBadges.badgeId, badgeDefinitions.id))
        .where(eq(userBadges.userId, userId)),
      ctx.db
        .select({
          amount: pointsLedger.amount,
          sourceType: pointsLedger.sourceType,
          reason: pointsLedger.reason,
          createdAt: pointsLedger.createdAt,
        })
        .from(pointsLedger)
        .where(eq(pointsLedger.userId, userId)),
      ctx.db
        .select({
          totalPoints: userLevels.totalPoints,
          level: userLevels.level,
          updatedAt: userLevels.updatedAt,
        })
        .from(userLevels)
        .where(eq(userLevels.userId, userId)),
      ctx.db
        .select({
          currentStreak: userStreaks.currentStreak,
          longestStreak: userStreaks.longestStreak,
          lastActivityDate: userStreaks.lastActivityDate,
        })
        .from(userStreaks)
        .where(eq(userStreaks.userId, userId)),
      ctx.db
        .select({
          subject: messageThreads.subject,
          courseTitle: courses.title,
          createdAt: messageThreads.createdAt,
        })
        .from(messageThreads)
        .leftJoin(courses, eq(messageThreads.courseId, courses.id))
        .where(eq(messageThreads.createdBy, userId)),
      ctx.db
        .select({
          threadId: messages.threadId,
          content: messages.content,
          sentAt: messages.sentAt,
        })
        .from(messages)
        .where(eq(messages.authorId, userId)),
      ctx.db
        .select({
          title: announcements.title,
          content: announcements.content,
          courseTitle: courses.title,
          createdAt: announcements.createdAt,
        })
        .from(announcements)
        .leftJoin(courses, eq(announcements.courseId, courses.id))
        .where(eq(announcements.authorId, userId)),
      ctx.db
        .select({
          activityTitle: activities.title,
          content: workshopSubmissions.content,
          submittedAt: workshopSubmissions.submittedAt,
        })
        .from(workshopSubmissions)
        .leftJoin(
          activities,
          eq(workshopSubmissions.workshopActivityId, activities.id),
        )
        .where(eq(workshopSubmissions.userId, userId)),
    ]);

    return {
      exportedAt: new Date().toISOString(),
      profile: me,
      preferences: preferences[0] ?? null,
      enrollments: enrollmentRows,
      ownedCourses,
      learning: {
        activityProgress: progressRows,
        courseProgress: courseProgressRows,
        pathEnrollments: pathRows,
      },
      assessments: {
        quizAttempts: quizAttemptRows,
        grades: gradeRows,
        workshopSubmissions: workshopRows,
      },
      achievements: {
        certificates: certificateRows,
        badges: badgeRows,
        pointsLedger: pointsRows,
        levels: levelRows,
        streaks: streakRows,
      },
      communication: {
        threads: threadRows,
        messages: messageRows,
        authoredAnnouncements: announcementRows,
      },
    };
  }),

  /**
   * Self-service account deletion (GDPR/CCPA erasure, SUGGESTIONS #19).
   *
   * The account is anonymized rather than hard-deleted: identity columns
   * (name/email/image) are scrubbed and all credentials, sessions, and 2FA
   * rows are removed, so the account can never sign in again and the
   * original email is freed for re-registration. Authored content (courses,
   * announcements, messages) stays in place for the community it belongs
   * to, detached from any identifiable person. Password confirmation guards
   * against deletion from a hijacked session. Admins are excluded to
   * prevent accidental platform lockout — another admin must remove them.
   */
  deleteAccount: protectedProcedure
    .input(z.object({ password: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      const [me] = await ctx.db
        .select({ id: user.id, email: user.email, role: user.role })
        .from(user)
        .where(eq(user.id, userId))
        .limit(1);
      if (!me) throw new TRPCError({ code: "NOT_FOUND" });
      if (me.role === "admin") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Admins cannot delete their own account. Have another admin remove it instead.",
        });
      }

      // Verify the password before destroying anything. The server-side
      // sign-in throws on a wrong password; when 2FA is on it answers with
      // `{ twoFactorRedirect: true }` instead of a session (the password
      // step already passed). Any session created here is removed with the
      // rest of the transaction below.
      let passwordOk = false;
      try {
        const result = (await auth.api.signInEmail({
          body: { email: me.email, password: input.password },
        })) as { twoFactorRedirect?: boolean; user?: { id?: string } };
        passwordOk =
          result.twoFactorRedirect === true || result.user?.id === userId;
      } catch {
        passwordOk = false;
      }
      if (!passwordOk) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Incorrect password.",
        });
      }

      await ctx.db.transaction(async (tx) => {
        // Verification rows are keyed by email identifier, not userId.
        await tx
          .delete(verification)
          .where(eq(verification.identifier, me.email));
        await tx.delete(session).where(eq(session.userId, userId));
        await tx.delete(account).where(eq(account.userId, userId));
        await tx.delete(twoFactor).where(eq(twoFactor.userId, userId));
        await tx
          .update(user)
          .set({
            name: "Deleted User",
            email: `deleted+${userId}@deleted.invalid`,
            image: null,
            twoFactorEnabled: false,
            updatedAt: new Date(),
          })
          .where(eq(user.id, userId));
      });

      await logAuditEvent(ctx, {
        action: "account.delete_self",
        actorId: userId,
        resourceType: "user",
        resourceId: userId,
        metadata: { anonymized: true },
      });

      return { deleted: true };
    }),
});
