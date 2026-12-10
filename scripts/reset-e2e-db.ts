import "dotenv/config";

import { eq, inArray, like, or } from "drizzle-orm";

import { db } from "~/server/db";
import {
  activities,
  assignmentSubmissions,
  courseSections,
  courses,
  learningPaths,
  user,
} from "~/server/db/schema";

/**
 * Removes rows that E2E specs create at runtime (TECH_DEBT §14).
 *
 * Specs that create data normally clean up after themselves, but a crashed or
 * timed-out run leaves orphans behind (observed: 11 courses from
 * teacher-course-nav, 3 disposable 2FA accounts). This script deletes only
 * marker-matched rows:
 *
 * - courses created by `teacher-course-nav.spec.ts` (slug prefix
 *   `e2e-created-course-`, titles "E2E Created/Edited Course …"); their
 *   sections/activities/quizzes/etc. cascade with the course.
 * - learning paths created by `admin/learning-paths.spec.ts` (titles
 *   "E2E Learning Path …").
 * - disposable two-factor accounts created by `two-factor.spec.ts` (emails
 *   `e2e-2fa-…@example.com`); auth rows cascade with the user.
 * - assignment submissions on the seeded "E2E Assignment" activity (the
 *   submission spec resubmits on every run; the seeded activity itself is
 *   never touched).
 *
 * Seeded fixtures are never touched: the "E2E Quiz Course" / "E2E Access
 * Course" (slug-matched in seed-e2e.ts), the "E2E Category", the shared
 * E2E teacher/student/admin users, and `e2e/e2e-fixtures.json` stay valid.
 * Announcements/discussions created by security-flows.spec.ts are deleted
 * by the spec itself and have no stable marker — ignore any stragglers.
 */
async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to run db:reset:e2e against a production DB.");
  }

  const deletedCourses = await db
    .delete(courses)
    .where(
      or(
        like(courses.slug, "e2e-created-course-%"),
        like(courses.title, "E2E Created Course%"),
        like(courses.title, "E2E Edited Course%"),
      ),
    )
    .returning({ id: courses.id, title: courses.title });

  const deletedPaths = await db
    .delete(learningPaths)
    .where(like(learningPaths.title, "E2E Learning Path%"))
    .returning({ id: learningPaths.id, title: learningPaths.title });

  const deletedUsers = await db
    .delete(user)
    .where(like(user.email, "e2e-2fa-%@example.com"))
    .returning({ id: user.id, email: user.email });

  // Submissions on the seeded assignment activity (student spec resubmits
  // each run; the seeded activity and its config stay untouched).
  const seededAssignmentActivities = await db
    .select({ id: activities.id })
    .from(activities)
    .innerJoin(courseSections, eq(activities.sectionId, courseSections.id))
    .innerJoin(courses, eq(courseSections.courseId, courses.id))
    .where(eq(courses.slug, "e2e-quiz-course"));
  const deletedSubmissions = await db
    .delete(assignmentSubmissions)
    .where(
      inArray(
        assignmentSubmissions.assignmentActivityId,
        seededAssignmentActivities.map((row) => row.id),
      ),
    )
    .returning({ id: assignmentSubmissions.id });

  console.log(
    `E2E reset complete: ${deletedCourses.length} course(s), ` +
      `${deletedPaths.length} learning path(s), ` +
      `${deletedUsers.length} disposable 2FA user(s), ` +
      `${deletedSubmissions.length} assignment submission(s) removed.`,
  );
  for (const row of deletedCourses) {
    console.log(`  course #${row.id}: ${row.title}`);
  }
  for (const row of deletedPaths) {
    console.log(`  learning path #${row.id}: ${row.title}`);
  }
  for (const row of deletedUsers) {
    console.log(`  user: ${row.email}`);
  }
  console.log(
    "Seeded fixtures untouched — no re-seed needed. (If you reset the " +
      "whole DB instead, run `pnpm seed:e2e` afterwards.)",
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("E2E reset failed:", error);
    process.exit(1);
  });
