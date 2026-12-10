/**
 * Drizzle relational-query config (`db.query.<table>.findMany({ with: … })`).
 *
 * Tables live in the domain files; this module only wires relations so the
 * domain files stay free of cross-imports.
 */

import { relations } from "drizzle-orm";
import { user } from "./auth";
import { categories, courseSections, courseSessions, courses } from "./catalog";
import {
  announcements,
  messageThreads,
  messages,
  notifications,
} from "./communication";
import {
  activities,
  assignmentSubmissions,
  assignments,
  fileResources,
  lessonNodes,
  pages,
  quizAnswers,
  quizAttempts,
  quizQuestions,
  quizzes,
  textMediaBlocks,
  urlResources,
  wikiPages,
  wikiRevisions,
  workshopAssessments,
  workshopRubrics,
  workshopSubmissions,
  workshops,
} from "./content";
import { pointsLedger, userBadges } from "./gamification";
import { gradeCategories, grades } from "./grades";
import { enrollments } from "./learning";

// ─── Relations ────────────────────────────────────────────────────────────────
// Enables Drizzle's relational query API (`db.query.<table>.findMany({ with: {...} })`)
// alongside the existing hand-written joins used throughout the routers.
export const userRelations = relations(user, ({ many }) => ({
  courses: many(courses),
  enrollments: many(enrollments),
  grades: many(grades),
  points: many(pointsLedger),
  badges: many(userBadges),
}));

export const categoriesRelations = relations(categories, ({ one, many }) => ({
  parent: one(categories, {
    fields: [categories.parentId],
    references: [categories.id],
  }),
  courses: many(courses),
}));

export const coursesRelations = relations(courses, ({ one, many }) => ({
  category: one(categories, {
    fields: [courses.categoryId],
    references: [categories.id],
  }),
  teacher: one(user, {
    fields: [courses.teacherId],
    references: [user.id],
  }),
  sections: many(courseSections),
  sessions: many(courseSessions),
  gradeCategories: many(gradeCategories),
  enrollments: many(enrollments),
  announcements: many(announcements),
}));

export const courseSectionsRelations = relations(
  courseSections,
  ({ one, many }) => ({
    course: one(courses, {
      fields: [courseSections.courseId],
      references: [courses.id],
    }),
    activities: many(activities),
  }),
);

export const courseSessionsRelations = relations(courseSessions, ({ one }) => ({
  course: one(courses, {
    fields: [courseSessions.courseId],
    references: [courses.id],
  }),
}));

export const gradeCategoriesRelations = relations(
  gradeCategories,
  ({ one, many }) => ({
    course: one(courses, {
      fields: [gradeCategories.courseId],
      references: [courses.id],
    }),
    activities: many(activities),
    grades: many(grades),
  }),
);

export const activitiesRelations = relations(activities, ({ one, many }) => ({
  section: one(courseSections, {
    fields: [activities.sectionId],
    references: [courseSections.id],
  }),
  gradeCategory: one(gradeCategories, {
    fields: [activities.gradeCategoryId],
    references: [gradeCategories.id],
  }),
  grades: many(grades),
  fileResource: one(fileResources, {
    fields: [activities.id],
    references: [fileResources.activityId],
  }),
  lessonNode: one(lessonNodes, {
    fields: [activities.id],
    references: [lessonNodes.activityId],
  }),
  page: one(pages, {
    fields: [activities.id],
    references: [pages.activityId],
  }),
  quiz: one(quizzes, {
    fields: [activities.id],
    references: [quizzes.activityId],
  }),
  textMediaBlock: one(textMediaBlocks, {
    fields: [activities.id],
    references: [textMediaBlocks.activityId],
  }),
  urlResource: one(urlResources, {
    fields: [activities.id],
    references: [urlResources.activityId],
  }),
  workshop: one(workshops, {
    fields: [activities.id],
    references: [workshops.activityId],
  }),
  assignment: one(assignments, {
    fields: [activities.id],
    references: [assignments.activityId],
  }),
}));

export const enrollmentsRelations = relations(enrollments, ({ one }) => ({
  course: one(courses, {
    fields: [enrollments.courseId],
    references: [courses.id],
  }),
  user: one(user, {
    fields: [enrollments.userId],
    references: [user.id],
  }),
}));

export const gradesRelations = relations(grades, ({ one }) => ({
  activity: one(activities, {
    fields: [grades.activityId],
    references: [activities.id],
  }),
  user: one(user, {
    fields: [grades.userId],
    references: [user.id],
  }),
  gradeCategory: one(gradeCategories, {
    fields: [grades.gradeCategoryId],
    references: [gradeCategories.id],
  }),
}));

export const quizzesRelations = relations(quizzes, ({ one, many }) => ({
  activity: one(activities, {
    fields: [quizzes.activityId],
    references: [activities.id],
  }),
  questions: many(quizQuestions),
}));

export const quizQuestionsRelations = relations(
  quizQuestions,
  ({ one, many }) => ({
    quiz: one(quizzes, {
      fields: [quizQuestions.quizActivityId],
      references: [quizzes.activityId],
    }),
    answers: many(quizAnswers),
  }),
);

export const quizAttemptsRelations = relations(
  quizAttempts,
  ({ one, many }) => ({
    quiz: one(quizzes, {
      fields: [quizAttempts.quizActivityId],
      references: [quizzes.activityId],
    }),
    user: one(user, {
      fields: [quizAttempts.userId],
      references: [user.id],
    }),
    answers: many(quizAnswers),
  }),
);

export const quizAnswersRelations = relations(quizAnswers, ({ one }) => ({
  attempt: one(quizAttempts, {
    fields: [quizAnswers.attemptId],
    references: [quizAttempts.id],
  }),
  question: one(quizQuestions, {
    fields: [quizAnswers.questionId],
    references: [quizQuestions.id],
  }),
}));

export const wikiPagesRelations = relations(wikiPages, ({ one, many }) => ({
  activity: one(activities, {
    fields: [wikiPages.activityId],
    references: [activities.id],
  }),
  author: one(user, {
    fields: [wikiPages.authorId],
    references: [user.id],
  }),
  revisions: many(wikiRevisions),
}));

export const wikiRevisionsRelations = relations(wikiRevisions, ({ one }) => ({
  wikiPage: one(wikiPages, {
    fields: [wikiRevisions.wikiPageId],
    references: [wikiPages.id],
  }),
  author: one(user, {
    fields: [wikiRevisions.authorId],
    references: [user.id],
  }),
}));

export const workshopsRelations = relations(workshops, ({ one, many }) => ({
  activity: one(activities, {
    fields: [workshops.activityId],
    references: [activities.id],
  }),
  rubrics: many(workshopRubrics),
  submissions: many(workshopSubmissions),
}));

export const workshopRubricsRelations = relations(
  workshopRubrics,
  ({ one }) => ({
    workshop: one(workshops, {
      fields: [workshopRubrics.workshopActivityId],
      references: [workshops.activityId],
    }),
  }),
);

export const workshopSubmissionsRelations = relations(
  workshopSubmissions,
  ({ one, many }) => ({
    workshop: one(workshops, {
      fields: [workshopSubmissions.workshopActivityId],
      references: [workshops.activityId],
    }),
    user: one(user, {
      fields: [workshopSubmissions.userId],
      references: [user.id],
    }),
    assessments: many(workshopAssessments),
  }),
);

export const workshopAssessmentsRelations = relations(
  workshopAssessments,
  ({ one }) => ({
    submission: one(workshopSubmissions, {
      fields: [workshopAssessments.submissionId],
      references: [workshopSubmissions.id],
    }),
    assessor: one(user, {
      fields: [workshopAssessments.assessorId],
      references: [user.id],
    }),
  }),
);

export const assignmentsRelations = relations(assignments, ({ one, many }) => ({
  activity: one(activities, {
    fields: [assignments.activityId],
    references: [activities.id],
  }),
  submissions: many(assignmentSubmissions),
}));

export const assignmentSubmissionsRelations = relations(
  assignmentSubmissions,
  ({ one }) => ({
    assignment: one(activities, {
      fields: [assignmentSubmissions.assignmentActivityId],
      references: [activities.id],
    }),
    user: one(user, {
      fields: [assignmentSubmissions.userId],
      references: [user.id],
    }),
  }),
);

export const announcementsRelations = relations(announcements, ({ one }) => ({
  course: one(courses, {
    fields: [announcements.courseId],
    references: [courses.id],
  }),
  author: one(user, {
    fields: [announcements.authorId],
    references: [user.id],
  }),
}));

export const messageThreadsRelations = relations(
  messageThreads,
  ({ one, many }) => ({
    course: one(courses, {
      fields: [messageThreads.courseId],
      references: [courses.id],
    }),
    creator: one(user, {
      fields: [messageThreads.createdBy],
      references: [user.id],
    }),
    messages: many(messages),
  }),
);

export const messagesRelations = relations(messages, ({ one }) => ({
  thread: one(messageThreads, {
    fields: [messages.threadId],
    references: [messageThreads.id],
  }),
  author: one(user, {
    fields: [messages.authorId],
    references: [user.id],
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(user, {
    fields: [notifications.userId],
    references: [user.id],
  }),
}));
