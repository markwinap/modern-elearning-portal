import { TRPCError } from "@trpc/server";
import { and, eq, inArray } from "drizzle-orm";

import type { db as Database } from "~/server/db";
import {
  activities,
  courseSections,
  courses,
  enrollments,
} from "~/server/db/schema";

/**
 * Asserts that the current user owns a resource (e.g. is the course's teacher) or is an admin.
 * Centralizes the "teacherId === session.user.id || role === admin" check duplicated across
 * course/gradebook/section/quiz procedures.
 *
 * The pure assertion stays free of `db`/`better-auth` runtime imports so it can be unit tested
 * without database configuration. The helpers below take the database as an explicit parameter
 * (type-only import of `db`) and resolve ownership/enrollment from IDs.
 */
export function assertOwnerOrAdmin(
  ctx: { session: { user: { id: string; role?: string | null } } },
  ownerId: string | undefined,
) {
  if (ownerId !== ctx.session.user.id && ctx.session.user.role !== "admin") {
    throw new TRPCError({ code: "FORBIDDEN" });
  }
}

/**
 * Pure boolean form of the ownership check: is the caller the resource's
 * teacher/owner or an admin? Use when procedures need to *branch* on
 * ownership (masking answer keys, conditional access) rather than abort.
 * For the throwing form, use `assertOwnerOrAdmin`.
 */
export function isOwnerOrAdmin(
  ctx: CallerContext,
  ownerId: string | undefined,
) {
  return ownerId === ctx.session.user.id || ctx.session.user.role === "admin";
}

export interface CallerContext {
  session: { user: { id: string; role?: string | null } };
}

type Db = typeof Database;

/**
 * Resolve a course by id and assert the caller is its teacher or an admin.
 * Returns the course row (id, teacherId, title, slug, status).
 */
export async function getOwnedCourse(
  database: Db,
  ctx: CallerContext,
  courseId: number,
) {
  const [course] = await database
    .select({
      id: courses.id,
      teacherId: courses.teacherId,
      title: courses.title,
      slug: courses.slug,
      status: courses.status,
    })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1);
  if (!course) throw new TRPCError({ code: "NOT_FOUND" });
  assertOwnerOrAdmin(ctx, course.teacherId);
  return course;
}

/**
 * Resolve the course (id + teacherId) that contains an activity,
 * via activity → section → course. Throws NOT_FOUND when the activity
 * is not attached to a section/course.
 */
export async function getActivityCourse(
  database: Db,
  activityId: number,
): Promise<{ courseId: number; teacherId: string }> {
  const [row] = await database
    .select({
      courseId: courses.id,
      teacherId: courses.teacherId,
    })
    .from(activities)
    .innerJoin(courseSections, eq(activities.sectionId, courseSections.id))
    .innerJoin(courses, eq(courseSections.courseId, courses.id))
    .where(eq(activities.id, activityId))
    .limit(1);
  if (!row) throw new TRPCError({ code: "NOT_FOUND" });
  return row;
}

/**
 * Assert the caller manages the course that contains an activity
 * (course teacher or admin). Throws NOT_FOUND/FORBIDDEN otherwise.
 */
export async function assertActivityOwnership(
  database: Db,
  ctx: CallerContext,
  activityId: number,
) {
  const { courseId, teacherId } = await getActivityCourse(database, activityId);
  assertOwnerOrAdmin(ctx, teacherId);
  return { courseId, teacherId };
}

/**
 * Assert the caller may act as a learner of the course: either they manage the
 * course (teacher/admin), or they hold an enrollment with an active or completed
 * status. Suspended/waitlisted/pending/rejected enrollments are rejected.
 */
export async function assertEnrolled(
  database: Db,
  ctx: CallerContext,
  courseId: number,
) {
  const [course] = await database
    .select({ teacherId: courses.teacherId })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1);
  if (!course) throw new TRPCError({ code: "NOT_FOUND" });

  const role = ctx.session.user.role;
  if (role === "admin" || course.teacherId === ctx.session.user.id) return;

  const [enrollment] = await database
    .select({ id: enrollments.id })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.courseId, courseId),
        eq(enrollments.userId, ctx.session.user.id),
        inArray(enrollments.status, ["active", "completed"]),
      ),
    )
    .limit(1);
  if (!enrollment) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You are not enrolled in this course",
    });
  }
}

/**
 * Assert the caller may access the course that contains an activity:
 * course teacher/admin, or an enrolled learner (active/completed).
 */
export async function assertActivityAccess(
  database: Db,
  ctx: CallerContext,
  activityId: number,
) {
  const { courseId, teacherId } = await getActivityCourse(database, activityId);
  const role = ctx.session.user.role;
  if (role === "admin" || teacherId === ctx.session.user.id) {
    return { courseId, teacherId };
  }
  await assertEnrolled(database, ctx, courseId);
  return { courseId, teacherId };
}
