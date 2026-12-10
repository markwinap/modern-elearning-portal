/**
 * Course content: activities, quizzes, question bank, wiki, workshops.
 */

import { sql } from "drizzle-orm";
import { index, pgEnum, unique } from "drizzle-orm/pg-core";
import type {
  QuizCorrectAnswer,
  QuizQuestionOptions,
  QuizStudentAnswer,
} from "~/lib/quiz";
import { createTable, tsvector } from "./primitives";
import { user } from "./auth";
import { courseSections } from "./catalog";
import { gradeCategories } from "./grades";
import { completionTypeEnum } from "./learning";

// ─── Enums ────────────────────────────────────────────────────────────────────
export const activityTypeEnum = pgEnum("activity_type", [
  "assignment",
  "file",
  "lesson",
  "page",
  "quiz",
  "text_media",
  "url",
  "wiki",
  "workshop",
]);

export const assignmentLatePolicyEnum = pgEnum("assignment_late_policy", [
  "accept_late",
  "late_penalty",
  "reject_late",
]);

export const workshopPhaseEnum = pgEnum("workshop_phase", [
  "setup",
  "submission",
  "assessment",
  "grading",
  "closed",
]);

export const quizQuestionTypeEnum = pgEnum("quiz_question_type", [
  "multiple_choice",
  "true_false",
  "short_answer",
  "fill_blank",
  "matching",
  "ordering",
  "essay",
]);

export const quizFeedbackModeEnum = pgEnum("quiz_feedback_mode", [
  "immediate",
  "after_last_attempt",
  "after_due_date",
  "never",
]);

export const questionDifficultyEnum = pgEnum("question_difficulty", [
  "easy",
  "medium",
  "hard",
]);

export const urlOpenModeEnum = pgEnum("url_open_mode", [
  "same_tab",
  "new_tab",
  "modal",
]);

// ─── Activities (polymorphic header) ─────────────────────────────────────────
export const activities = createTable(
  "activity",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    sectionId: d
      .integer()
      .notNull()
      .references(() => courseSections.id, { onDelete: "cascade" }),
    gradeCategoryId: d
      .integer()
      .references(() => gradeCategories.id, { onDelete: "set null" }),
    type: activityTypeEnum("type").notNull(),
    title: d.varchar({ length: 256 }).notNull(),
    order: d.integer().default(0).notNull(),
    visible: d.boolean().default(true).notNull(),
    gradable: d.boolean().default(true).notNull(),
    completionType: completionTypeEnum("completion_type")
      .default("view")
      .notNull(),
    completionGrade: d.integer(),
    completionTimeSecs: d.integer(),
    searchVector: tsvector("search_vector")
      .generatedAlwaysAs(sql`to_tsvector('english', coalesce(title, ''))`)
      .notNull(),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
  }),
  (t) => [
    index("activity_section_idx").on(t.sectionId),
    index("activity_type_idx").on(t.type),
    index("activity_search_vector_idx").using("gin", t.searchVector),
  ],
);

// ─── File Resources ───────────────────────────────────────────────────────────
export const fileResources = createTable("file_resource", (d) => ({
  activityId: d
    .integer()
    .primaryKey()
    .references(() => activities.id, { onDelete: "cascade" }),
  storageKey: d.text().notNull(),
  originalName: d.varchar({ length: 512 }).notNull(),
  mimeType: d.varchar({ length: 128 }).notNull(),
  sizeBytes: d.integer().notNull(),
  forceDownload: d.boolean().default(false).notNull(),
  version: d.integer().default(1).notNull(),
  createdAt: d
    .timestamp({ withTimezone: true })
    .$defaultFn(() => new Date())
    .notNull(),
}));

// ─── Lessons (branching node graph stored as JSONB) ───────────────────────────
export const lessonNodes = createTable("lesson_node", (d) => ({
  activityId: d
    .integer()
    .primaryKey()
    .references(() => activities.id, { onDelete: "cascade" }),
  graph: d.jsonb().$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
}));

// ─── Pages (rich-text) ────────────────────────────────────────────────────────
export const pages = createTable("page", (d) => ({
  activityId: d
    .integer()
    .primaryKey()
    .references(() => activities.id, { onDelete: "cascade" }),
  content: d.text().notNull().default(""),
  updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
}));

// ─── Quizzes ──────────────────────────────────────────────────────────────────
export const quizzes = createTable("quiz", (d) => ({
  activityId: d
    .integer()
    .primaryKey()
    .references(() => activities.id, { onDelete: "cascade" }),
  timeLimitSecs: d.integer(),
  maxAttempts: d.integer().default(1).notNull(),
  questionsPerAttempt: d.integer(),
  oneQuestionAtATime: d.boolean().default(false).notNull(),
  shuffleQuestions: d.boolean().default(false).notNull(),
  shuffleAnswers: d.boolean().default(false).notNull(),
  showFeedback: d.boolean().default(true).notNull(),
  feedbackMode: quizFeedbackModeEnum("feedback_mode")
    .default("immediate")
    .notNull(),
  availableUntil: d.timestamp({ withTimezone: true }),
  updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
}));

export const questionBankEntries = createTable(
  "question_bank_entry",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    ownerId: d
      .text()
      .notNull()
      .references(() => user.id),
    type: quizQuestionTypeEnum("type").notNull(),
    prompt: d.text().notNull(),
    options: d.jsonb().$type<QuizQuestionOptions>(),
    correctAnswer: d.jsonb().$type<QuizCorrectAnswer>(),
    allowMultiple: d.boolean().default(false).notNull(),
    points: d.integer().default(1).notNull(),
    recommendedTimeMins: d.integer().default(1).notNull(),
    difficulty: questionDifficultyEnum("difficulty")
      .default("medium")
      .notNull(),
    explanation: d.text(),
    usageCount: d.integer().default(0).notNull(),
    attemptCount: d.integer().default(0).notNull(),
    correctCount: d.integer().default(0).notNull(),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
  }),
  (t) => [
    index("question_bank_owner_idx").on(t.ownerId),
    index("question_bank_difficulty_idx").on(t.difficulty),
  ],
);

export const questionTags = createTable(
  "question_tag",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    ownerId: d
      .text()
      .notNull()
      .references(() => user.id),
    name: d.varchar({ length: 64 }).notNull(),
  }),
  (t) => [unique("question_tag_owner_name").on(t.ownerId, t.name)],
);

export const questionBankEntryTags = createTable(
  "question_bank_entry_tag",
  (d) => ({
    questionId: d
      .integer()
      .notNull()
      .references(() => questionBankEntries.id, { onDelete: "cascade" }),
    tagId: d
      .integer()
      .notNull()
      .references(() => questionTags.id, { onDelete: "cascade" }),
  }),
  (t) => [unique("question_bank_entry_tag_unique").on(t.questionId, t.tagId)],
);

export const quizQuestions = createTable(
  "quiz_question",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    quizActivityId: d
      .integer()
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    bankQuestionId: d
      .integer()
      .references(() => questionBankEntries.id, { onDelete: "set null" }),
    type: quizQuestionTypeEnum("type").notNull(),
    prompt: d.text().notNull(),
    options: d.jsonb().$type<QuizQuestionOptions>(),
    correctAnswer: d.jsonb().$type<QuizCorrectAnswer>(),
    allowMultiple: d.boolean().default(false).notNull(),
    points: d.integer().default(1).notNull(),
    order: d.integer().default(0).notNull(),
    recommendedTimeMins: d.integer().default(1).notNull(),
  }),
  (t) => [index("quiz_question_activity_idx").on(t.quizActivityId)],
);

export const quizAttempts = createTable(
  "quiz_attempt",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    quizActivityId: d
      .integer()
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    userId: d
      .text()
      .notNull()
      .references(() => user.id),
    startedAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    submittedAt: d.timestamp({ withTimezone: true }),
    score: d.integer(),
    maxScore: d.integer(),
    questionIds: d.jsonb().$type<number[]>(),
  }),
  (t) => [
    index("quiz_attempt_activity_user_idx").on(t.quizActivityId, t.userId),
  ],
);

export const quizAnswers = createTable(
  "quiz_answer",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    attemptId: d
      .integer()
      .notNull()
      .references(() => quizAttempts.id, { onDelete: "cascade" }),
    questionId: d
      .integer()
      .notNull()
      .references(() => quizQuestions.id, { onDelete: "cascade" }),
    answer: d.jsonb().$type<QuizStudentAnswer>().notNull(),
    isCorrect: d.boolean(),
    pointsAwarded: d.integer().default(0).notNull(),
    timeSpentSecs: d.integer().default(0).notNull(),
  }),
  (t) => [index("quiz_answer_attempt_idx").on(t.attemptId)],
);

// ─── Text & Media ─────────────────────────────────────────────────────────────
export const textMediaBlocks = createTable("text_media_block", (d) => ({
  activityId: d
    .integer()
    .primaryKey()
    .references(() => activities.id, { onDelete: "cascade" }),
  content: d.text().notNull().default(""),
  updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
}));

export type TextMediaBlock = typeof textMediaBlocks.$inferSelect;

// ─── URL Resources ────────────────────────────────────────────────────────────
export const urlResources = createTable("url_resource", (d) => ({
  activityId: d
    .integer()
    .primaryKey()
    .references(() => activities.id, { onDelete: "cascade" }),
  url: d.text().notNull(),
  label: d.varchar({ length: 256 }),
  description: d.text(),
  openMode: urlOpenModeEnum("open_mode").default("new_tab").notNull(),
  thumbnailUrl: d.text(),
}));

// ─── Wiki ─────────────────────────────────────────────────────────────────────
export const wikiPages = createTable(
  "wiki_page",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    activityId: d
      .integer()
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    title: d.varchar({ length: 256 }).notNull(),
    slug: d.varchar({ length: 256 }).notNull(),
    content: d.text().notNull().default(""),
    authorId: d
      .text()
      .notNull()
      .references(() => user.id),
    version: d.integer().default(1).notNull(),
    lockedBy: d.text().references(() => user.id),
    searchVector: tsvector("search_vector")
      .generatedAlwaysAs(
        sql`to_tsvector('english', coalesce(title, '') || ' ' || coalesce(content, ''))`,
      )
      .notNull(),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
  }),
  (t) => [
    index("wiki_page_activity_idx").on(t.activityId),
    unique("wiki_page_activity_slug").on(t.activityId, t.slug),
    index("wiki_page_search_vector_idx").using("gin", t.searchVector),
  ],
);

export const wikiRevisions = createTable(
  "wiki_revision",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    wikiPageId: d
      .integer()
      .notNull()
      .references(() => wikiPages.id, { onDelete: "cascade" }),
    content: d.text().notNull(),
    authorId: d
      .text()
      .notNull()
      .references(() => user.id),
    version: d.integer().notNull(),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
  }),
  (t) => [index("wiki_revision_page_idx").on(t.wikiPageId)],
);

// ─── Workshops ────────────────────────────────────────────────────────────────
export const workshops = createTable("workshop", (d) => ({
  activityId: d
    .integer()
    .primaryKey()
    .references(() => activities.id, { onDelete: "cascade" }),
  phase: workshopPhaseEnum("phase").default("setup").notNull(),
  submissionDeadline: d.timestamp({ withTimezone: true }),
  assessmentDeadline: d.timestamp({ withTimezone: true }),
  maxSubmissions: d.integer().default(1).notNull(),
  peerAssessmentsRequired: d.integer().default(3).notNull(),
  teacherWeighting: d.integer().default(50).notNull(),
  peerWeighting: d.integer().default(50).notNull(),
  updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
}));

export const workshopRubrics = createTable(
  "workshop_rubric",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    workshopActivityId: d
      .integer()
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    criterion: d.varchar({ length: 256 }).notNull(),
    description: d.text(),
    maxPoints: d.integer().notNull(),
    order: d.integer().default(0).notNull(),
  }),
  (t) => [index("workshop_rubric_activity_idx").on(t.workshopActivityId)],
);

export const workshopSubmissions = createTable(
  "workshop_submission",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    workshopActivityId: d
      .integer()
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    userId: d
      .text()
      .notNull()
      .references(() => user.id),
    content: d.text().notNull(),
    attachmentKey: d.text(),
    submittedAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
  }),
  (t) => [
    index("workshop_submission_activity_user_idx").on(
      t.workshopActivityId,
      t.userId,
    ),
  ],
);

export const workshopAssessments = createTable(
  "workshop_assessment",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    submissionId: d
      .integer()
      .notNull()
      .references(() => workshopSubmissions.id, { onDelete: "cascade" }),
    assessorId: d
      .text()
      .notNull()
      .references(() => user.id),
    scores: d.jsonb().$type<Record<string, number>>().notNull().default({}),
    feedback: d.text(),
    totalScore: d.integer(),
    submittedAt: d.timestamp({ withTimezone: true }),
  }),
  (t) => [
    index("workshop_assessment_submission_idx").on(
      t.submissionId,
      t.assessorId,
    ),
  ],
);

// ─── Assignments (simple "hand in a document" activities) ────────────────────
export const assignments = createTable("assignment", (d) => ({
  activityId: d
    .integer()
    .primaryKey()
    .references(() => activities.id, { onDelete: "cascade" }),
  instructions: d.text(),
  dueDate: d.timestamp({ withTimezone: true }),
  latePolicy: assignmentLatePolicyEnum("late_policy")
    .default("accept_late")
    .notNull(),
  // Null means unlimited resubmissions.
  maxSubmissions: d.integer(),
  updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
}));

export const assignmentSubmissions = createTable(
  "assignment_submission",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    assignmentActivityId: d
      .integer()
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    userId: d
      .text()
      .notNull()
      .references(() => user.id),
    // Text and/or file submission — the router requires at least one.
    content: d.text(),
    attachmentKey: d.text(),
    attachmentName: d.varchar({ length: 256 }),
    isLate: d.boolean().default(false).notNull(),
    submittedAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => new Date())
      .notNull(),
  }),
  (t) => [
    index("assignment_submission_activity_user_idx").on(
      t.assignmentActivityId,
      t.userId,
    ),
  ],
);

export type Activity = typeof activities.$inferSelect;

export type QuizAttempt = typeof quizAttempts.$inferSelect;

export type WorkshopSubmission = typeof workshopSubmissions.$inferSelect;

export type AssignmentSubmission = typeof assignmentSubmissions.$inferSelect;
