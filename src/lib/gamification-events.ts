/**
 * Gamification event shapes.
 *
 * These are plain types (not zod schemas): the only consumer is
 * `processGamificationEvent` in `~/server/lib/gamification`, which narrows on
 * `event.type` in a switch. The event payloads are constructed inline at the
 * call sites (progress/quiz/gamification routers), so runtime schema
 * validation is unnecessary here — the discriminated union gives compile-time
 * safety where it matters.
 */

export interface ActivityCompletedEvent {
  type: "activity_completed";
  activityId: number;
  courseId: number;
}

export interface QuizPassedEvent {
  type: "quiz_passed";
  activityId: number;
  courseId: number;
  attemptId: number;
  score: number;
  maxScore: number;
}

export interface CourseCompletedEvent {
  type: "course_completed";
  courseId: number;
}

export interface SkillAttainedEvent {
  type: "skill_attained";
  skillId: number;
}

export interface DailyLoginEvent {
  type: "daily_login";
  date: string;
}

export type GamificationEvent =
  | ActivityCompletedEvent
  | QuizPassedEvent
  | CourseCompletedEvent
  | SkillAttainedEvent
  | DailyLoginEvent;
