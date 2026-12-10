/**
 * Learner state: enrollments, progress, release rules, certificates,
skills, learning paths.
 */

import { index, pgEnum, unique } from "drizzle-orm/pg-core";
import { createTable } from "./primitives";
import { user } from "./auth";
import { courseSections, courses } from "./catalog";
import { activities } from "./content";

export const enrollmentStatusEnum = pgEnum("enrollment_status", [
  "active",
  "suspended",
  "completed",
  "waitlisted",
  "pending",
  "rejected",
]);

export const enrollmentRoleEnum = pgEnum("enrollment_role", [
  "student",
  "teacher",
]);

export const activityProgressStatusEnum = pgEnum("activity_progress_status", [
  "not_started",
  "in_progress",
  "completed",
]);

export const completionTypeEnum = pgEnum("completion_type", [
  "view",
  "submit",
  "grade",
  "time",
]);

export const releaseRuleTypeEnum = pgEnum("release_rule_type", [
  "date",
  "enrollment_offset",
  "activity_completion",
  "prerequisite_score",
  "manual",
]);

// ─── Enrollments ──────────────────────────────────────────────────────────────
export const enrollments = createTable(
  "enrollment",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    courseId: d
      .integer()
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    userId: d
      .text()
      .notNull()
      .references(() => user.id),
    role: enrollmentRoleEnum("role").default("student").notNull(),
    status: enrollmentStatusEnum("status").default("active").notNull(),
    enrolledAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    reviewedBy: d.text().references(() => user.id),
    reviewedAt: d.timestamp({ withTimezone: true }),
    rejectionReason: d.text(),
    startDate: d.timestamp({ withTimezone: true }),
    endDate: d.timestamp({ withTimezone: true }),
  }),
  (t) => [
    unique("enrollment_course_user").on(t.courseId, t.userId),
    index("enrollment_course_status_idx").on(t.courseId, t.status),
    index("enrollment_user_status_idx").on(t.userId, t.status),
  ],
);

// ─── Progress ─────────────────────────────────────────────────────────────────
export const activityProgress = createTable(
  "activity_progress",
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
    status: activityProgressStatusEnum("status")
      .default("not_started")
      .notNull(),
    firstViewedAt: d.timestamp({ withTimezone: true }),
    completedAt: d.timestamp({ withTimezone: true }),
    timeSpentSecs: d.integer().default(0).notNull(),
  }),
  (t) => [unique("activity_progress_activity_user").on(t.activityId, t.userId)],
);

export const sectionReleaseRules = createTable(
  "section_release_rule",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    sectionId: d
      .integer()
      .notNull()
      .references(() => courseSections.id, { onDelete: "cascade" }),
    type: releaseRuleTypeEnum("type").notNull(),
    releaseAt: d.timestamp({ withTimezone: true }),
    offsetDays: d.integer(),
    prerequisiteActivityId: d
      .integer()
      .references(() => activities.id, { onDelete: "cascade" }),
    minimumScore: d.integer(),
    manuallyReleased: d.boolean().default(false).notNull(),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
  }),
  (t) => [index("section_release_rule_section_idx").on(t.sectionId)],
);

export const activityReleaseRules = createTable(
  "activity_release_rule",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    activityId: d
      .integer()
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    type: releaseRuleTypeEnum("type").notNull(),
    releaseAt: d.timestamp({ withTimezone: true }),
    offsetDays: d.integer(),
    prerequisiteActivityId: d
      .integer()
      .references(() => activities.id, { onDelete: "cascade" }),
    minimumScore: d.integer(),
    manuallyReleased: d.boolean().default(false).notNull(),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
  }),
  (t) => [index("activity_release_rule_activity_idx").on(t.activityId)],
);

export const certificateTemplates = createTable(
  "certificate_template",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    courseId: d.integer().references(() => courses.id, { onDelete: "cascade" }),
    name: d.varchar({ length: 128 }).notNull(),
    title: d
      .varchar({ length: 256 })
      .default("Certificate of Completion")
      .notNull(),
    issuer: d
      .varchar({ length: 256 })
      .default("Modern E-Learning Portal")
      .notNull(),
    signerName: d.varchar({ length: 256 }),
    accentColor: d.varchar({ length: 16 }).default("#1677ff").notNull(),
    autoIssue: d.boolean().default(true).notNull(),
    validityDays: d.integer(),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
  }),
  (t) => [index("certificate_template_course_idx").on(t.courseId)],
);

export const certificates = createTable(
  "certificate",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    serial: d.varchar({ length: 64 }).notNull(),
    userId: d
      .text()
      .notNull()
      .references(() => user.id),
    courseId: d
      .integer()
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    templateId: d
      .integer()
      .references(() => certificateTemplates.id, { onDelete: "set null" }),
    issuedAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    expiresAt: d.timestamp({ withTimezone: true }),
    revokedAt: d.timestamp({ withTimezone: true }),
    svg: d.text().notNull(),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
  }),
  (t) => [
    unique("certificate_serial_unique").on(t.serial),
    unique("certificate_course_user").on(t.courseId, t.userId),
    index("certificate_user_idx").on(t.userId),
  ],
);

export const badgeAssertions = createTable(
  "badge_assertion",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    uid: d.varchar({ length: 64 }).notNull(),
    userId: d
      .text()
      .notNull()
      .references(() => user.id),
    courseId: d
      .integer()
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    certificateId: d
      .integer()
      .references(() => certificates.id, { onDelete: "set null" }),
    name: d.varchar({ length: 256 }).notNull(),
    description: d.text(),
    issuedOn: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    expiresAt: d.timestamp({ withTimezone: true }),
    revokedAt: d.timestamp({ withTimezone: true }),
    evidenceUrl: d.text(),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
  }),
  (t) => [
    unique("badge_assertion_uid").on(t.uid),
    unique("badge_assertion_course_user").on(t.courseId, t.userId),
    index("badge_assertion_user_idx").on(t.userId),
  ],
);

export const pathStatusEnum = pgEnum("learning_path_status", [
  "draft",
  "published",
  "archived",
]);

export const skillCategories = createTable("skill_category", (d) => ({
  id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
  name: d.varchar({ length: 128 }).notNull(),
  description: d.text(),
  createdAt: d
    .timestamp({ withTimezone: true })
    .$defaultFn(() => new Date())
    .notNull(),
}));

export const skills = createTable(
  "skill",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    categoryId: d.integer().references(() => skillCategories.id, {
      onDelete: "set null",
    }),
    name: d.varchar({ length: 128 }).notNull(),
    description: d.text(),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
  }),
  (t) => [
    index("skill_category_idx").on(t.categoryId),
    unique("skill_name_unique").on(t.name),
  ],
);

export const courseSkills = createTable(
  "course_skill",
  (d) => ({
    courseId: d
      .integer()
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    skillId: d
      .integer()
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    weight: d.integer().default(100).notNull(),
  }),
  (t) => [unique("course_skill_unique").on(t.courseId, t.skillId)],
);

export const activitySkills = createTable(
  "activity_skill",
  (d) => ({
    activityId: d
      .integer()
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    skillId: d
      .integer()
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    weight: d.integer().default(100).notNull(),
  }),
  (t) => [unique("activity_skill_unique").on(t.activityId, t.skillId)],
);

export const userSkills = createTable(
  "user_skill",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    userId: d
      .text()
      .notNull()
      .references(() => user.id),
    skillId: d
      .integer()
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    score: d.integer().default(0).notNull(),
    evidenceCourseId: d.integer().references(() => courses.id, {
      onDelete: "set null",
    }),
    attainedAt: d.timestamp({ withTimezone: true }),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
  }),
  (t) => [
    unique("user_skill_unique").on(t.userId, t.skillId),
    index("user_skill_user_idx").on(t.userId),
  ],
);

export const learningPaths = createTable(
  "learning_path",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    title: d.varchar({ length: 256 }).notNull(),
    description: d.text(),
    status: pathStatusEnum("status").default("draft").notNull(),
    targetRole: d.varchar({ length: 128 }),
    createdBy: d.text().references(() => user.id, { onDelete: "set null" }),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
  }),
  (t) => [index("learning_path_status_idx").on(t.status)],
);

export const pathCourses = createTable(
  "path_course",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    pathId: d
      .integer()
      .notNull()
      .references(() => learningPaths.id, { onDelete: "cascade" }),
    courseId: d
      .integer()
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    order: d.integer().default(0).notNull(),
    prerequisiteCourseId: d.integer().references(() => courses.id, {
      onDelete: "set null",
    }),
    requiredScore: d.integer(),
  }),
  (t) => [
    unique("path_course_unique").on(t.pathId, t.courseId),
    index("path_course_path_idx").on(t.pathId),
  ],
);

export const pathSkillTargets = createTable(
  "path_skill_target",
  (d) => ({
    pathId: d
      .integer()
      .notNull()
      .references(() => learningPaths.id, { onDelete: "cascade" }),
    skillId: d
      .integer()
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    targetLevel: d.integer().default(100).notNull(),
  }),
  (t) => [unique("path_skill_target_unique").on(t.pathId, t.skillId)],
);

export const pathEnrollments = createTable(
  "path_enrollment",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    pathId: d
      .integer()
      .notNull()
      .references(() => learningPaths.id, { onDelete: "cascade" }),
    userId: d
      .text()
      .notNull()
      .references(() => user.id),
    progressPct: d.integer().default(0).notNull(),
    startedAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    completedAt: d.timestamp({ withTimezone: true }),
  }),
  (t) => [
    unique("path_enrollment_unique").on(t.pathId, t.userId),
    index("path_enrollment_user_idx").on(t.userId),
  ],
);

export const courseProgress = createTable(
  "course_progress",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    courseId: d
      .integer()
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    userId: d
      .text()
      .notNull()
      .references(() => user.id),
    progressPct: d.integer().default(0).notNull(),
    completedAt: d.timestamp({ withTimezone: true }),
  }),
  (t) => [unique("course_progress_course_user").on(t.courseId, t.userId)],
);

export type Enrollment = typeof enrollments.$inferSelect;
