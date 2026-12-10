/**
 * Gradebook: grade categories and grades.
 */

import { index, unique } from "drizzle-orm/pg-core";
import { createTable } from "./primitives";
import { user } from "./auth";
import { courses } from "./catalog";
import { activities } from "./content";

// ─── Gradebook ────────────────────────────────────────────────────────────────
export const gradeCategories = createTable(
  "grade_category",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    courseId: d
      .integer()
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    name: d.varchar({ length: 128 }).notNull(),
    weight: d.integer().default(100).notNull(),
    order: d.integer().default(0).notNull(),
  }),
  (t) => [index("grade_category_course_idx").on(t.courseId)],
);

// ─── Gradebook ────────────────────────────────────────────────────────────────
export const grades = createTable(
  "grade",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    activityId: d
      .integer()
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    userId: d
      .text()
      .notNull()
      .references(() => user.id),
    gradeCategoryId: d
      .integer()
      .references(() => gradeCategories.id, { onDelete: "set null" }),
    rawScore: d.integer(),
    maxScore: d.integer(),
    percentage: d.integer(),
    letterGrade: d.varchar({ length: 4 }),
    feedback: d.text(),
    gradedAt: d.timestamp({ withTimezone: true }),
    gradedById: d.text().references(() => user.id),
    isAutoGraded: d.boolean().default(false).notNull(),
  }),
  (t) => [
    unique("grade_activity_user").on(t.activityId, t.userId),
    index("grade_user_activity_idx").on(t.userId, t.activityId),
  ],
);

export type Grade = typeof grades.$inferSelect;
