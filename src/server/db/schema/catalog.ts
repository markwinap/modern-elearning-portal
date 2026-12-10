/**
 * Course catalog: categories, courses, sections, sessions.
 */

import { sql } from "drizzle-orm";
import { index, pgEnum } from "drizzle-orm/pg-core";
import { createTable, tsvector } from "./primitives";
import { user } from "./auth";

export const courseStatusEnum = pgEnum("course_status", [
  "draft",
  "published",
  "archived",
]);

export const courseLocationTypeEnum = pgEnum("course_location_type", [
  "online",
  "onsite",
]);

export const sectionDurationModeEnum = pgEnum("section_duration_mode", [
  "manual",
  "auto",
]);

// ─── Categories (adjacency-list tree) ────────────────────────────────────────
export const categories = createTable(
  "category",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    name: d.varchar({ length: 128 }).notNull(),
    slug: d.varchar({ length: 128 }).notNull().unique(),
    parentId: d.integer(),
    description: d.text(),
    order: d.integer().default(0).notNull(),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
  }),
  (t) => [
    index("category_parent_idx").on(t.parentId),
    index("category_slug_idx").on(t.slug),
  ],
);

// ─── Courses ──────────────────────────────────────────────────────────────────
export const courses = createTable(
  "course",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    title: d.varchar({ length: 256 }).notNull(),
    slug: d.varchar({ length: 256 }).notNull().unique(),
    description: d.text(),
    categoryId: d
      .integer()
      .notNull()
      .references(() => categories.id),
    teacherId: d
      .text()
      .notNull()
      .references(() => user.id),
    status: courseStatusEnum("status").default("draft").notNull(),
    coverImageUrl: d.text(),
    accessKey: d.varchar({ length: 64 }),
    maxEnrollments: d.integer(),
    locationType: courseLocationTypeEnum("location_type")
      .default("online")
      .notNull(),
    siteLocation: d.text(),
    classroom: d.text(),
    instructorBio: d.text(),
    startsAt: d.timestamp({ withTimezone: true }),
    endsAt: d.timestamp({ withTimezone: true }),
    searchVector: tsvector("search_vector")
      .generatedAlwaysAs(
        sql`to_tsvector('english', coalesce(title, '') || ' ' || coalesce(description, ''))`,
      )
      .notNull(),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
  }),
  (t) => [
    index("course_category_idx").on(t.categoryId),
    index("course_teacher_idx").on(t.teacherId),
    index("course_status_idx").on(t.status),
    index("course_slug_idx").on(t.slug),
    index("course_search_vector_idx").using("gin", t.searchVector),
  ],
);

// ─── Course Sections ──────────────────────────────────────────────────────────
export const courseSections = createTable(
  "course_section",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    courseId: d
      .integer()
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    title: d.varchar({ length: 256 }).notNull(),
    order: d.integer().default(0).notNull(),
    visible: d.boolean().default(true).notNull(),
    gradable: d.boolean().default(true).notNull(),
    durationMins: d.integer().default(0).notNull(),
    durationMode: sectionDurationModeEnum("duration_mode")
      .default("manual")
      .notNull(),
    pickCount: d.integer(),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
  }),
  (t) => [index("section_course_idx").on(t.courseId)],
);

// ─── Course Sessions (on-site schedules) ──────────────────────────────────────
export const courseSessions = createTable(
  "course_session",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    courseId: d
      .integer()
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    dayOfWeek: d.integer().notNull(),
    startDate: d.date({ mode: "string" }).notNull(),
    endDate: d.date({ mode: "string" }),
    startTime: d.time().notNull(),
    endTime: d.time().notNull(),
    location: d.text(),
    classroom: d.text(),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
  }),
  (t) => [index("course_session_course_idx").on(t.courseId)],
);

export type Course = typeof courses.$inferSelect;

export type NewCourse = typeof courses.$inferInsert;

export type Category = typeof categories.$inferSelect;

export type NewCategory = typeof categories.$inferInsert;

export type CourseSection = typeof courseSections.$inferSelect;

export type CourseSession = typeof courseSessions.$inferSelect;

export type NewCourseSession = typeof courseSessions.$inferInsert;
