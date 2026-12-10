import "dotenv/config";

import { writeFileSync } from "node:fs";

import { and, eq, inArray } from "drizzle-orm";

import { auth } from "~/server/better-auth";
import { db } from "~/server/db";
import {
  activities,
  assignments,
  categories,
  courseSections,
  courses,
  enrollments,
  quizzes,
  quizQuestions,
  twoFactor,
  user,
} from "~/server/db/schema";

async function getOrCreateUser({
  name,
  email,
  password,
}: {
  name: string;
  email: string;
  password: string;
}) {
  const existing = await db.select().from(user).where(eq(user.email, email));
  if (existing[0]) {
    return existing[0];
  }

  // signUpEmail may or may not return the user depending on better-auth version,
  // so we ignore the result and query afterwards.
  try {
    await auth.api.signUpEmail({
      body: { name, email, password },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.toLowerCase().includes("user already exists")) {
      // noop — fall through and fetch the existing row
    } else {
      throw error;
    }
  }

  const after = await db.select().from(user).where(eq(user.email, email));
  if (!after[0]) {
    throw new Error(`User ${email} not found after sign-up`);
  }
  return after[0];
}

async function main() {
  const teacherEmail = process.env.E2E_TEACHER_EMAIL;
  const teacherPassword = process.env.E2E_TEACHER_PASSWORD;
  const studentEmail = process.env.E2E_STUDENT_EMAIL;
  const studentPassword = process.env.E2E_STUDENT_PASSWORD;
  const adminEmail = process.env.E2E_ADMIN_EMAIL;
  const adminPassword = process.env.E2E_ADMIN_PASSWORD;

  if (
    !teacherEmail ||
    !teacherPassword ||
    !studentEmail ||
    !studentPassword ||
    !adminEmail ||
    !adminPassword
  ) {
    throw new Error(
      "E2E_TEACHER_EMAIL, E2E_TEACHER_PASSWORD, E2E_STUDENT_EMAIL, E2E_STUDENT_PASSWORD, E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD must be set in .env",
    );
  }

  console.log("Creating E2E users...");
  const teacher = await getOrCreateUser({
    name: "E2E Teacher",
    email: teacherEmail,
    password: teacherPassword,
  });
  const student = await getOrCreateUser({
    name: "E2E Student",
    email: studentEmail,
    password: studentPassword,
  });
  const admin = await getOrCreateUser({
    name: "E2E Admin",
    email: adminEmail,
    password: adminPassword,
  });

  await db
    .update(user)
    .set({ role: "teacher", emailVerified: true })
    .where(eq(user.id, teacher.id));
  await db
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.id, student.id));
  await db
    .update(user)
    .set({ role: "admin", emailVerified: true })
    .where(eq(user.id, admin.id));

  // Defensive: if 2FA was ever enabled on a shared E2E user (e.g. by manual
  // testing), auth.setup.ts sign-in would hit the two-factor challenge and
  // every downstream spec would fail. Reset it on every seed.
  const e2eUserIds = [teacher.id, student.id, admin.id];
  await db
    .update(user)
    .set({ twoFactorEnabled: false })
    .where(inArray(user.id, e2eUserIds));
  await db.delete(twoFactor).where(inArray(twoFactor.userId, e2eUserIds));

  console.log("Creating E2E course, section, quiz and questions...");

  const [category] = await db
    .insert(categories)
    .values({
      name: "E2E Category",
      slug: "e2e-category",
      description: "Seeded for E2E tests",
    })
    .onConflictDoNothing({ target: categories.slug })
    .returning();
  const categoryRow =
    category ??
    (
      await db
        .select()
        .from(categories)
        .where(eq(categories.slug, "e2e-category"))
    )[0];
  if (!categoryRow) {
    throw new Error("Failed to seed category");
  }

  const [course] = await db
    .insert(courses)
    .values({
      title: "E2E Quiz Course",
      slug: "e2e-quiz-course",
      description: "Seeded for E2E tests",
      categoryId: categoryRow.id,
      teacherId: teacher.id,
      status: "published",
      locationType: "online",
    })
    .onConflictDoNothing({ target: courses.slug })
    .returning();
  const courseRow =
    course ??
    (
      await db.select().from(courses).where(eq(courses.slug, "e2e-quiz-course"))
    )[0];
  if (!courseRow) {
    throw new Error("Failed to seed course");
  }

  const existingSection = await db
    .select()
    .from(courseSections)
    .where(
      and(
        eq(courseSections.courseId, courseRow.id),
        eq(courseSections.title, "Section 1"),
      ),
    );
  const sectionRow =
    existingSection[0] ??
    (
      await db
        .insert(courseSections)
        .values({
          courseId: courseRow.id,
          title: "Section 1",
          order: 1,
          visible: true,
          gradable: true,
          durationMins: 0,
          durationMode: "manual",
        })
        .returning()
    )[0];
  if (!sectionRow) {
    throw new Error("Failed to seed section");
  }

  const existingActivity = await db
    .select()
    .from(activities)
    .where(
      and(
        eq(activities.sectionId, sectionRow.id),
        eq(activities.title, "E2E Quiz"),
      ),
    );
  const activityRow =
    existingActivity[0] ??
    (
      await db
        .insert(activities)
        .values({
          sectionId: sectionRow.id,
          type: "quiz",
          title: "E2E Quiz",
          order: 1,
          visible: true,
          gradable: true,
          completionType: "submit",
        })
        .returning()
    )[0];
  if (!activityRow) {
    throw new Error("Failed to seed activity");
  }

  await db
    .insert(quizzes)
    .values({
      activityId: activityRow.id,
      maxAttempts: 3,
      questionsPerAttempt: 2,
      oneQuestionAtATime: true,
      shuffleQuestions: false,
      shuffleAnswers: false,
      showFeedback: true,
      feedbackMode: "immediate",
    })
    .onConflictDoNothing({ target: quizzes.activityId });

  const existingQuestions = await db
    .select()
    .from(quizQuestions)
    .where(eq(quizQuestions.quizActivityId, activityRow.id));

  if (existingQuestions.length === 0) {
    await db.insert(quizQuestions).values([
      {
        quizActivityId: activityRow.id,
        type: "true_false",
        prompt: "The sky is blue.",
        correctAnswer: "true",
        points: 1,
        order: 1,
      },
      {
        quizActivityId: activityRow.id,
        type: "multiple_choice",
        prompt: "What is 2 + 2?",
        options: ["2", "3", "4", "5"],
        correctAnswer: "4",
        points: 1,
        order: 2,
      },
      {
        quizActivityId: activityRow.id,
        type: "multiple_choice",
        prompt: "What is the capital of France?",
        options: ["Berlin", "Madrid", "Paris", "Rome"],
        correctAnswer: "Paris",
        points: 1,
        order: 3,
      },
    ]);
  }

  console.log("Creating E2E assignment activity...");
  const existingAssignmentActivity = await db
    .select()
    .from(activities)
    .where(
      and(
        eq(activities.sectionId, sectionRow.id),
        eq(activities.title, "E2E Assignment"),
      ),
    );
  const assignmentActivityRow =
    existingAssignmentActivity[0] ??
    (
      await db
        .insert(activities)
        .values({
          sectionId: sectionRow.id,
          type: "assignment",
          title: "E2E Assignment",
          order: 2,
          visible: true,
          gradable: true,
          completionType: "submit",
        })
        .returning()
    )[0];
  if (!assignmentActivityRow) {
    throw new Error("Failed to seed assignment activity");
  }

  await db
    .insert(assignments)
    .values({
      activityId: assignmentActivityRow.id,
      instructions: "Write a short reflection on the course material.",
      // A week out so seeded runs are comfortably on time.
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      latePolicy: "accept_late",
    })
    .onConflictDoNothing({ target: assignments.activityId });

  const existingEnrollment = await db
    .select()
    .from(enrollments)
    .where(
      and(
        eq(enrollments.courseId, courseRow.id),
        eq(enrollments.userId, student.id),
      ),
    );
  if (existingEnrollment.length === 0) {
    await db.insert(enrollments).values({
      courseId: courseRow.id,
      userId: student.id,
      role: "student",
      status: "active",
    });
  }

  console.log("Creating E2E access-key course...");
  const accessKey = "e2e-access-key";
  const [accessCourse] = await db
    .insert(courses)
    .values({
      title: "E2E Access Course",
      slug: "e2e-access-course",
      description: "Seeded for E2E enrollment access-key tests",
      categoryId: categoryRow.id,
      teacherId: teacher.id,
      status: "published",
      locationType: "online",
      accessKey,
      // One seat only — lets the enrollment spec prove the capacity limit.
      maxEnrollments: 1,
    })
    .onConflictDoNothing({ target: courses.slug })
    .returning();
  const accessCourseRow =
    accessCourse ??
    (
      await db
        .select()
        .from(courses)
        .where(eq(courses.slug, "e2e-access-course"))
    )[0];
  if (!accessCourseRow) {
    throw new Error("Failed to seed access-key course");
  }

  const fixture = {
    courseId: courseRow.id,
    courseSlug: courseRow.slug,
    activityId: activityRow.id,
    assignmentActivityId: assignmentActivityRow.id,
    accessCourseId: accessCourseRow.id,
    accessKey,
    studentId: student.id,
  };
  writeFileSync("e2e/e2e-fixtures.json", JSON.stringify(fixture, null, 2));

  console.log("E2E seed complete.");
  console.log(`  Course id: ${courseRow.id}`);
  console.log(`  Activity id: ${activityRow.id}`);
  console.log(`  Assignment activity id: ${assignmentActivityRow.id}`);
  console.log(`  Access-key course id: ${accessCourseRow.id}`);
  console.log(`  Student id: ${student.id}`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
