/**
 * Announcements, messaging, notifications, email logs, audit logs,
platform settings.
 */

import { sql } from "drizzle-orm";
import { index, pgEnum } from "drizzle-orm/pg-core";
import { createTable, tsvector } from "./primitives";
import { user } from "./auth";
import { courses } from "./catalog";

export const settingsEnrollmentModeEnum = pgEnum("settings_enrollment_mode", [
  "open",
  "approval",
]);

export const settingsDigestFrequencyEnum = pgEnum("settings_digest_frequency", [
  "off",
  "daily",
  "weekly",
]);

export const userDigestFrequencyEnum = pgEnum("user_digest_frequency", [
  "off",
  "daily",
  "weekly",
]);

export const emailLogStatusEnum = pgEnum("email_log_status", [
  "pending",
  "sent",
  "failed",
  "bounced",
]);

// ─── Communication ────────────────────────────────────────────────────────────
export const announcements = createTable(
  "announcement",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    courseId: d
      .integer()
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    authorId: d
      .text()
      .notNull()
      .references(() => user.id),
    title: d.varchar({ length: 256 }).notNull(),
    content: d.text().notNull(),
    pinned: d.boolean().default(false).notNull(),
    /** Optional: announcement only becomes visible to learners at this time. */
    scheduledAt: d.timestamp({ withTimezone: true }),
    /** Optional: announcement stops being visible to learners after this time. */
    expiresAt: d.timestamp({ withTimezone: true }),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
  }),
  (t) => [index("announcement_course_idx").on(t.courseId)],
);

export const messageThreads = createTable(
  "message_thread",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    courseId: d.integer().references(() => courses.id, { onDelete: "cascade" }),
    subject: d.varchar({ length: 256 }).notNull(),
    createdBy: d
      .text()
      .notNull()
      .references(() => user.id),
    searchVector: tsvector("search_vector")
      .generatedAlwaysAs(sql`to_tsvector('english', coalesce(subject, ''))`)
      .notNull(),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
  }),
  (t) => [
    index("message_thread_course_idx").on(t.courseId),
    index("message_thread_search_vector_idx").using("gin", t.searchVector),
  ],
);

export const messages = createTable(
  "message",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    threadId: d
      .integer()
      .notNull()
      .references(() => messageThreads.id, { onDelete: "cascade" }),
    authorId: d
      .text()
      .notNull()
      .references(() => user.id),
    content: d.text().notNull(),
    searchVector: tsvector("search_vector")
      .generatedAlwaysAs(sql`to_tsvector('english', coalesce(content, ''))`)
      .notNull(),
    sentAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
  }),
  (t) => [
    index("message_thread_sent_idx").on(t.threadId, t.sentAt),
    index("message_search_vector_idx").using("gin", t.searchVector),
  ],
);

export const notifications = createTable(
  "notification",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    userId: d
      .text()
      .notNull()
      .references(() => user.id),
    type: d.text().notNull(),
    payload: d.jsonb().$type<Record<string, unknown>>().notNull().default({}),
    readAt: d.timestamp({ withTimezone: true }),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
  }),
  (t) => [index("notification_user_read_idx").on(t.userId, t.readAt)],
);

export const notificationPreferences = createTable(
  "notification_preference",
  (d) => ({
    userId: d
      .text()
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    emailEnabled: d.boolean().notNull().default(true),
    digestFrequency: userDigestFrequencyEnum("digest_frequency")
      .notNull()
      .default("daily"),
    lastDigestSentAt: d.timestamp({ withTimezone: true }),
    createdAt: d
      .timestamp({ withTimezone: true })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: d
      .timestamp({ withTimezone: true })
      .notNull()
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date()),
  }),
  (t) => [
    index("notification_preference_digest_idx").on(
      t.digestFrequency,
      t.lastDigestSentAt,
    ),
  ],
);

export const emailLogs = createTable(
  "email_log",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    userId: d.text().references(() => user.id, { onDelete: "set null" }),
    notificationId: d
      .integer()
      .references(() => notifications.id, { onDelete: "set null" }),
    emailType: d.varchar({ length: 64 }).notNull(),
    recipientEmail: d.varchar({ length: 255 }).notNull(),
    subject: d.varchar({ length: 512 }).notNull(),
    status: emailLogStatusEnum("status").notNull().default("pending"),
    providerResponse: d.text(),
    errorMessage: d.text(),
    createdAt: d
      .timestamp({ withTimezone: true })
      .notNull()
      .$defaultFn(() => new Date()),
    sentAt: d.timestamp({ withTimezone: true }),
  }),
  (t) => [
    index("email_log_user_created_idx").on(t.userId, t.createdAt),
    index("email_log_status_created_idx").on(t.status, t.createdAt),
  ],
);

export const auditLogs = createTable(
  "audit_log",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    actorId: d.text().references(() => user.id, { onDelete: "set null" }),
    action: d.varchar({ length: 64 }).notNull(),
    resourceType: d.varchar({ length: 64 }),
    resourceId: d.text(),
    metadata: d.jsonb().$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: d.varchar({ length: 64 }),
    userAgent: d.text(),
    createdAt: d.timestamp({ withTimezone: true }).notNull().defaultNow(),
  }),
  (t) => [
    index("audit_log_actor_created_idx").on(t.actorId, t.createdAt),
    index("audit_log_action_created_idx").on(t.action, t.createdAt),
    index("audit_log_resource_idx").on(t.resourceType, t.resourceId),
  ],
);

export const platformSettings = createTable(
  "platform_settings",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    platformName: d
      .varchar({ length: 128 })
      .notNull()
      .default("Modern E-Learning Portal"),
    supportEmail: d
      .varchar({ length: 255 })
      .notNull()
      .default("support@modern-elearning-portal.local"),
    defaultCourseCapacity: d.integer().notNull().default(100),
    defaultEnrollmentMode: settingsEnrollmentModeEnum("default_enrollment_mode")
      .notNull()
      .default("open"),
    digestFrequency: settingsDigestFrequencyEnum("digest_frequency")
      .notNull()
      .default("daily"),
    emailFromAddress: d
      .varchar({ length: 255 })
      .notNull()
      .default("noreply@modern-elearning-portal.local"),
    emailFromName: d
      .varchar({ length: 128 })
      .notNull()
      .default("Modern E-Learning Portal"),
    sendSystemAnnouncements: d.boolean().notNull().default(true),
    maintenanceMode: d.boolean().notNull().default(false),
    maintenanceMessage: d
      .text()
      .notNull()
      .default(
        "Platform maintenance is in progress. Please check back shortly.",
      ),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date()),
  }),
  (t) => [index("platform_settings_created_idx").on(t.createdAt)],
);

export type PlatformSettings = typeof platformSettings.$inferSelect;

export type NewPlatformSettings = typeof platformSettings.$inferInsert;

export type NotificationPreference =
  typeof notificationPreferences.$inferSelect;

export type NewNotificationPreference =
  typeof notificationPreferences.$inferInsert;

export type EmailLog = typeof emailLogs.$inferSelect;

export type NewEmailLog = typeof emailLogs.$inferInsert;

export type AuditLog = typeof auditLogs.$inferSelect;

export type NewAuditLog = typeof auditLogs.$inferInsert;
