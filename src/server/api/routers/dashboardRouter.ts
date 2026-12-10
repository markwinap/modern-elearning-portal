import { and, eq, gte, isNull, lte, or } from "drizzle-orm";
import { z } from "zod";

import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import {
  getContinueLearning,
  getRecentAnnouncements,
  getUpcomingDeadlines,
} from "~/server/lib/dashboard";
import { getRecommendations } from "~/server/lib/recommendations";
import * as schema from "~/server/db/schema";

/** Calendar events span at most one quarter — bounds the session expansion loop. */
const MAX_RANGE_DAYS = 92;

export interface CalendarEvent {
  id: string;
  type: "quiz" | "workshop" | "assignment" | "session";
  title: string;
  courseTitle: string;
  courseSlug: string | null;
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  /** HH:MM for recurring sessions; null for deadline-style events. */
  time: string | null;
  meta: string | null;
  href: string | null;
}

/** YYYY-MM-DD in the server's local timezone (deterministic "en-CA" format). */
function formatYMD(date: Date): string {
  return date.toLocaleDateString("en-CA");
}

export const dashboardRouter = createTRPCRouter({
  getLearnerHome: protectedProcedure.query(async ({ ctx }) => {
    const userId = ctx.session.user.id;

    const [
      continueLearning,
      upcomingDeadlines,
      announcements,
      recommendations,
    ] = await Promise.all([
      getContinueLearning(ctx.db, userId),
      getUpcomingDeadlines(ctx.db, userId),
      getRecentAnnouncements(ctx.db, userId),
      getRecommendations(ctx.db, userId, 5),
    ]);

    return {
      continueLearning,
      upcomingDeadlines,
      announcements,
      recommendations,
    };
  }),

  /**
   * Calendar feed for the learner calendar view (SUGGESTIONS #18): quiz
   * availability deadlines, workshop submission/assessment deadlines, and
   * weekly course-session occurrences, all restricted to the caller's active
   * enrollments in published courses.
   */
  getCalendarEvents: protectedProcedure
    .input(
      z
        .object({
          from: z.coerce.date(),
          to: z.coerce.date(),
        })
        .refine(
          ({ from, to }) =>
            to.getTime() >= from.getTime() &&
            to.getTime() - from.getTime() <= MAX_RANGE_DAYS * 86_400_000,
          {
            message: `Range must end after it starts and span at most ${MAX_RANGE_DAYS} days`,
          },
        ),
    )
    .query(async ({ ctx, input }): Promise<{ events: CalendarEvent[] }> => {
      const { from, to } = input;
      const userId = ctx.session.user.id;

      const enrolledInPublished = and(
        eq(schema.enrollments.userId, userId),
        eq(schema.enrollments.status, "active"),
        eq(schema.courses.status, "published"),
      );

      const [quizRows, workshopRows, assignmentRows, sessionRows] =
        await Promise.all([
          ctx.db
            .select({
              activityId: schema.activities.id,
              title: schema.activities.title,
              courseTitle: schema.courses.title,
              courseSlug: schema.courses.slug,
              availableUntil: schema.quizzes.availableUntil,
            })
            .from(schema.quizzes)
            .innerJoin(
              schema.activities,
              eq(schema.quizzes.activityId, schema.activities.id),
            )
            .innerJoin(
              schema.courseSections,
              eq(schema.activities.sectionId, schema.courseSections.id),
            )
            .innerJoin(
              schema.courses,
              eq(schema.courseSections.courseId, schema.courses.id),
            )
            .innerJoin(
              schema.enrollments,
              and(
                eq(schema.enrollments.courseId, schema.courses.id),
                eq(schema.enrollments.userId, userId),
              ),
            )
            .where(
              and(
                enrolledInPublished,
                gte(schema.quizzes.availableUntil, from),
                lte(schema.quizzes.availableUntil, to),
              ),
            ),
          ctx.db
            .select({
              activityId: schema.activities.id,
              title: schema.activities.title,
              courseTitle: schema.courses.title,
              courseSlug: schema.courses.slug,
              submissionDeadline: schema.workshops.submissionDeadline,
              assessmentDeadline: schema.workshops.assessmentDeadline,
            })
            .from(schema.workshops)
            .innerJoin(
              schema.activities,
              eq(schema.workshops.activityId, schema.activities.id),
            )
            .innerJoin(
              schema.courseSections,
              eq(schema.activities.sectionId, schema.courseSections.id),
            )
            .innerJoin(
              schema.courses,
              eq(schema.courseSections.courseId, schema.courses.id),
            )
            .innerJoin(
              schema.enrollments,
              and(
                eq(schema.enrollments.courseId, schema.courses.id),
                eq(schema.enrollments.userId, userId),
              ),
            )
            .where(
              and(
                enrolledInPublished,
                or(
                  gte(schema.workshops.submissionDeadline, from),
                  gte(schema.workshops.assessmentDeadline, from),
                ),
              ),
            ),
          ctx.db
            .select({
              activityId: schema.activities.id,
              title: schema.activities.title,
              courseTitle: schema.courses.title,
              courseSlug: schema.courses.slug,
              dueDate: schema.assignments.dueDate,
            })
            .from(schema.assignments)
            .innerJoin(
              schema.activities,
              eq(schema.assignments.activityId, schema.activities.id),
            )
            .innerJoin(
              schema.courseSections,
              eq(schema.activities.sectionId, schema.courseSections.id),
            )
            .innerJoin(
              schema.courses,
              eq(schema.courseSections.courseId, schema.courses.id),
            )
            .innerJoin(
              schema.enrollments,
              and(
                eq(schema.enrollments.courseId, schema.courses.id),
                eq(schema.enrollments.userId, userId),
              ),
            )
            .where(
              and(
                enrolledInPublished,
                gte(schema.assignments.dueDate, from),
                lte(schema.assignments.dueDate, to),
              ),
            ),
          ctx.db
            .select({
              id: schema.courseSessions.id,
              courseTitle: schema.courses.title,
              courseSlug: schema.courses.slug,
              dayOfWeek: schema.courseSessions.dayOfWeek,
              startDate: schema.courseSessions.startDate,
              endDate: schema.courseSessions.endDate,
              startTime: schema.courseSessions.startTime,
              location: schema.courseSessions.location,
              classroom: schema.courseSessions.classroom,
            })
            .from(schema.courseSessions)
            .innerJoin(
              schema.courses,
              eq(schema.courseSessions.courseId, schema.courses.id),
            )
            .innerJoin(
              schema.enrollments,
              and(
                eq(schema.enrollments.courseId, schema.courses.id),
                eq(schema.enrollments.userId, userId),
              ),
            )
            .where(
              and(
                enrolledInPublished,
                lte(schema.courseSessions.startDate, formatYMD(to)),
                or(
                  isNull(schema.courseSessions.endDate),
                  gte(schema.courseSessions.endDate, formatYMD(from)),
                ),
              ),
            ),
        ]);

      const events: CalendarEvent[] = [];

      for (const row of quizRows) {
        if (!row.availableUntil) continue;
        events.push({
          id: `quiz-${row.activityId}-${formatYMD(row.availableUntil)}`,
          type: "quiz",
          title: row.title,
          courseTitle: row.courseTitle,
          courseSlug: row.courseSlug,
          date: formatYMD(row.availableUntil),
          time: null,
          meta: "Quiz closes",
          href: row.courseSlug
            ? `/courses/${row.courseSlug}/learn/${row.activityId}`
            : null,
        });
      }

      for (const row of workshopRows) {
        const deadlines: Array<{
          at: Date | null;
          meta: string;
          suffix: string;
        }> = [
          {
            at: row.submissionDeadline,
            meta: "Submission deadline",
            suffix: "submit",
          },
          {
            at: row.assessmentDeadline,
            meta: "Assessment deadline",
            suffix: "assess",
          },
        ];
        for (const deadline of deadlines) {
          if (!deadline.at) continue;
          if (deadline.at < from || deadline.at > to) continue;
          events.push({
            id: `workshop-${row.activityId}-${deadline.suffix}-${formatYMD(deadline.at)}`,
            type: "workshop",
            title: row.title,
            courseTitle: row.courseTitle,
            courseSlug: row.courseSlug,
            date: formatYMD(deadline.at),
            time: null,
            meta: deadline.meta,
            href: row.courseSlug
              ? `/courses/${row.courseSlug}/learn/${row.activityId}`
              : null,
          });
        }
      }

      for (const row of assignmentRows) {
        if (!row.dueDate) continue;
        events.push({
          id: `assignment-${row.activityId}-${formatYMD(row.dueDate)}`,
          type: "assignment",
          title: row.title,
          courseTitle: row.courseTitle,
          courseSlug: row.courseSlug,
          date: formatYMD(row.dueDate),
          time: null,
          meta: "Assignment due",
          href: row.courseSlug
            ? `/courses/${row.courseSlug}/learn/${row.activityId}`
            : null,
        });
      }

      for (const row of sessionRows) {
        // Expand the weekly recurrence into occurrences inside [from, to].
        const startMs = Math.max(
          from.getTime(),
          new Date(`${row.startDate}T00:00:00`).getTime(),
        );
        const endMs = row.endDate
          ? Math.min(
              to.getTime(),
              new Date(`${row.endDate}T00:00:00`).getTime(),
            )
          : to.getTime();
        const cursor = new Date(startMs);
        while (cursor.getTime() <= endMs) {
          if (cursor.getDay() === row.dayOfWeek) {
            const date = formatYMD(cursor);
            const metaParts = [row.location, row.classroom].filter(Boolean);
            events.push({
              id: `session-${row.id}-${date}`,
              type: "session",
              title: row.courseTitle,
              courseTitle: row.courseTitle,
              courseSlug: row.courseSlug,
              date,
              time: row.startTime.slice(0, 5),
              meta: metaParts.length > 0 ? metaParts.join(" · ") : null,
              href: row.courseSlug ? `/courses/${row.courseSlug}` : null,
            });
          }
          cursor.setDate(cursor.getDate() + 1);
        }
      }

      events.sort((a, b) =>
        a.date === b.date
          ? (a.time ?? "").localeCompare(b.time ?? "")
          : a.date.localeCompare(b.date),
      );

      return { events };
    }),
});
