// @vitest-environment node

import { afterAll, describe, expect, it } from "vitest";

import { db } from "~/server/db";
import { assignments, courseSessions, workshops } from "~/server/db/schema";
import {
  createTestActivity,
  createTestCourse,
  createTestEnrollment,
  createTestQuizConfig,
  createTestSection,
  createTestUser,
  deleteTestCourses,
  deleteTestUsers,
} from "../factories";
import { callerFor, expectTrpcError } from "./caller";

/** Local-noon date N days from today — DST-proof for YMD comparisons. */
function daysFromNow(days: number): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12);
}

function ymd(date: Date): string {
  return date.toLocaleDateString("en-CA");
}

describe("dashboardRouter calendar integration", () => {
  const resourceIds = {
    users: [] as string[],
    courses: [] as number[],
  };

  afterAll(async () => {
    await deleteTestCourses(resourceIds.courses);
    await deleteTestUsers(resourceIds.users);
  });

  it("returns quiz, workshop, assignment, and session events for enrolled students", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id, {
      title: "Calendar Course",
    });
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    await createTestEnrollment(student.id, course.id);

    // Quiz closing in 5 days.
    const quizActivity = await createTestActivity(section.id, "quiz", {
      title: "Calendar Quiz",
    });
    await createTestQuizConfig(quizActivity.id, {
      availableUntil: daysFromNow(5),
    });

    // Workshop with submission (10 days) and assessment (20 days) deadlines.
    const workshopActivity = await createTestActivity(section.id, "quiz", {
      title: "Calendar Workshop",
    });
    await db.insert(workshops).values({
      activityId: workshopActivity.id,
      submissionDeadline: daysFromNow(10),
      assessmentDeadline: daysFromNow(20),
    });

    // Assignment due in 15 days.
    const assignmentActivity = await createTestActivity(
      section.id,
      "assignment",
      { title: "Calendar Assignment" },
    );
    await db.insert(assignments).values({
      activityId: assignmentActivity.id,
      dueDate: daysFromNow(15),
    });

    // Weekly session on the weekday 3 days out, running through day 12 —
    // so it recurs exactly twice inside the 30-day window (days 3 and 10).
    const sessionDay = daysFromNow(3);
    await db.insert(courseSessions).values({
      courseId: course.id,
      dayOfWeek: sessionDay.getDay(),
      startDate: ymd(daysFromNow(-14)),
      endDate: ymd(daysFromNow(12)),
      startTime: "09:00",
      endTime: "10:30",
      location: "Main Campus",
    });

    const { events } = await callerFor(student).dashboard.getCalendarEvents({
      from: daysFromNow(0),
      to: daysFromNow(30),
    });

    const quizEvents = events.filter((event) => event.type === "quiz");
    expect(quizEvents).toHaveLength(1);
    expect(quizEvents[0]?.title).toBe("Calendar Quiz");
    expect(quizEvents[0]?.date).toBe(ymd(daysFromNow(5)));
    expect(quizEvents[0]?.meta).toBe("Quiz closes");
    expect(quizEvents[0]?.href).toBe(
      `/courses/${course.slug}/learn/${quizActivity.id}`,
    );

    const workshopEvents = events.filter((event) => event.type === "workshop");
    expect(workshopEvents).toHaveLength(2);
    expect(workshopEvents.map((event) => event.meta).sort()).toEqual([
      "Assessment deadline",
      "Submission deadline",
    ]);
    expect(
      workshopEvents.every((event) => event.title === "Calendar Workshop"),
    ).toBe(true);

    const assignmentEvents = events.filter(
      (event) => event.type === "assignment",
    );
    expect(assignmentEvents).toHaveLength(1);
    expect(assignmentEvents[0]?.title).toBe("Calendar Assignment");
    expect(assignmentEvents[0]?.date).toBe(ymd(daysFromNow(15)));
    expect(assignmentEvents[0]?.meta).toBe("Assignment due");
    expect(assignmentEvents[0]?.href).toBe(
      `/courses/${course.slug}/learn/${assignmentActivity.id}`,
    );

    const sessionEvents = events.filter((event) => event.type === "session");
    expect(sessionEvents).toHaveLength(2);
    expect(sessionEvents.map((event) => event.date)).toEqual([
      ymd(sessionDay),
      ymd(daysFromNow(10)),
    ]);
    expect(sessionEvents.every((event) => event.time === "09:00")).toBe(true);
    expect(sessionEvents[0]?.meta).toBe("Main Campus");

    // Sorted by date ascending.
    const dates = events.map((event) => event.date);
    expect(dates).toEqual([...dates].sort());
  });

  it("excludes events outside the range and for unenrolled users", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    const outsider = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id, outsider.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    const section = await createTestSection(course.id);
    await createTestEnrollment(student.id, course.id);

    // Quiz deadline 45 days out — outside the 30-day window.
    const quizActivity = await createTestActivity(section.id, "quiz", {
      title: "Far Away Quiz",
    });
    await createTestQuizConfig(quizActivity.id, {
      availableUntil: daysFromNow(45),
    });

    const inRange = await callerFor(student).dashboard.getCalendarEvents({
      from: daysFromNow(0),
      to: daysFromNow(30),
    });
    expect(inRange.events).toHaveLength(0);

    const wider = await callerFor(student).dashboard.getCalendarEvents({
      from: daysFromNow(0),
      to: daysFromNow(60),
    });
    expect(wider.events).toHaveLength(1);
    expect(wider.events[0]?.title).toBe("Far Away Quiz");

    const outsiderEvents = await callerFor(
      outsider,
    ).dashboard.getCalendarEvents({
      from: daysFromNow(0),
      to: daysFromNow(60),
    });
    expect(outsiderEvents.events).toHaveLength(0);
  });

  it("rejects invalid ranges", async () => {
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(student.id);

    await expectTrpcError(
      callerFor(student).dashboard.getCalendarEvents({
        from: daysFromNow(10),
        to: daysFromNow(0),
      }),
      "BAD_REQUEST",
    );

    await expectTrpcError(
      callerFor(student).dashboard.getCalendarEvents({
        from: daysFromNow(0),
        to: daysFromNow(200),
      }),
      "BAD_REQUEST",
    );
  });
});
