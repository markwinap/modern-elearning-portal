// @vitest-environment node

import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "~/server/db";
import { badgeAssertions, certificates } from "~/server/db/schema";
import {
  createTestCourse,
  createTestEnrollment,
  createTestUser,
  deleteTestCourses,
  deleteTestUsers,
} from "../factories";
import { anonymousCaller, callerFor, expectTrpcError } from "./caller";

describe("certificateRouter integration", () => {
  const resourceIds = {
    users: [] as string[],
    courses: [] as number[],
  };

  afterAll(async () => {
    await deleteTestCourses(resourceIds.courses);
    await deleteTestUsers(resourceIds.users);
  });

  it("issues a certificate manually and lists it for the learner", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);
    await createTestEnrollment(student.id, course.id);

    const issued = await callerFor(teacher).certificate.issueManual({
      courseId: course.id,
      userId: student.id,
    });
    expect(issued).toBeTruthy();

    const studentCertificates =
      await callerFor(student).certificate.myCertificates();
    expect(
      studentCertificates.some((c) => c.courseTitle === course.title),
    ).toBe(true);

    const studentBadges = await callerFor(student).certificate.myBadges();
    expect(studentBadges.length).toBeGreaterThan(0);
  }, 30000);

  it("rejects manual issuance by a teacher who does not own the course", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(owner.id, intruder.id, student.id);

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);

    await expectTrpcError(
      callerFor(intruder).certificate.issueManual({
        courseId: course.id,
        userId: student.id,
      }),
      "FORBIDDEN",
    );
  }, 30000);

  it("verifies an active certificate as valid (public)", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);

    await callerFor(teacher).certificate.issueManual({
      courseId: course.id,
      userId: student.id,
    });
    const [issued] = await callerFor(student).certificate.myCertificates();
    if (!issued) throw new Error("Expected an issued certificate");

    const result = await anonymousCaller().certificate.verify({
      serial: issued.serial,
    });
    expect(result.valid).toBe(true);
    expect(result.certificate?.courseTitle).toBe(course.title);
  }, 30000);

  it("reports revoked and expired certificates, and not_found (public)", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const revokedStudent = await createTestUser({ role: "student" });
    const expiredStudent = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, revokedStudent.id, expiredStudent.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);

    // Revoked: issue then revoke.
    await callerFor(teacher).certificate.issueManual({
      courseId: course.id,
      userId: revokedStudent.id,
    });
    const [issued] =
      await callerFor(revokedStudent).certificate.myCertificates();
    if (!issued) throw new Error("Expected an issued certificate");
    await callerFor(teacher).certificate.revoke({ serial: issued.serial });

    const revokedResult = await anonymousCaller().certificate.verify({
      serial: issued.serial,
    });
    expect(revokedResult.valid).toBe(false);
    expect(revokedResult.reason).toBe("revoked");

    // Expired: insert a certificate that already lapsed (separate learner so the
    // unique (courseId, userId) constraint does not clash with the issued one).
    const [expired] = await db
      .insert(certificates)
      .values({
        serial: `CERT-EXPIRED-${crypto.randomUUID()}`,
        userId: expiredStudent.id,
        courseId: course.id,
        issuedAt: new Date(Date.now() - 400 * 86_400_000),
        expiresAt: new Date(Date.now() - 35 * 86_400_000),
        svg: "<svg xmlns='http://www.w3.org/2000/svg'></svg>",
      })
      .returning();
    if (!expired) throw new Error("Failed to insert expired certificate");
    const expiredResult = await anonymousCaller().certificate.verify({
      serial: expired.serial,
    });
    expect(expiredResult.valid).toBe(false);
    expect(expiredResult.reason).toBe("expired");

    // Not found.
    const missingResult = await anonymousCaller().certificate.verify({
      serial: "CERT-DOES-NOT-EXIST",
    });
    expect(missingResult.valid).toBe(false);
    expect(missingResult.reason).toBe("not_found");
  }, 30000);

  it("serves the Open Badges assertion JSON (public)", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, student.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);

    await callerFor(teacher).certificate.issueManual({
      courseId: course.id,
      userId: student.id,
    });
    const [badge] = await callerFor(student).certificate.myBadges();
    if (!badge) throw new Error("Expected a badge assertion");

    // baseUrl is resolved server-side from NEXT_PUBLIC_APP_URL — callers
    // cannot pass one (assertion origin must stay trusted).
    const assertion = await anonymousCaller().certificate.badgeJson({
      uid: badge.uid,
    });
    expect(assertion["@context"]).toBe("https://w3id.org/openbadges/v2");
    expect(assertion.uid).toBe(badge.uid);
    expect(assertion.badge.name).toContain(course.title);
  }, 30000);

  it("restricts downloadSvg to the certificate owner", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const owner = await createTestUser({ role: "student" });
    const other = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, owner.id, other.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);

    await callerFor(teacher).certificate.issueManual({
      courseId: course.id,
      userId: owner.id,
    });
    const [issued] = await callerFor(owner).certificate.myCertificates();
    if (!issued) throw new Error("Expected an issued certificate");

    const svg = await callerFor(owner).certificate.downloadSvg({
      serial: issued.serial,
    });
    expect(svg).toContain("<svg");

    await expectTrpcError(
      callerFor(other).certificate.downloadSvg({ serial: issued.serial }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      callerFor(owner).certificate.downloadSvg({ serial: "CERT-MISSING" }),
      "NOT_FOUND",
    );
  }, 30000);

  it("upserts and reads a certificate template only for the course owner", async () => {
    const owner = await createTestUser({ role: "teacher" });
    const intruder = await createTestUser({ role: "teacher" });
    resourceIds.users.push(owner.id, intruder.id);

    const course = await createTestCourse(owner.id);
    resourceIds.courses.push(course.id);

    const ownerCaller = callerFor(owner);
    const created = await ownerCaller.certificate.upsertTemplate({
      courseId: course.id,
      name: "Default template",
      title: "Certificate of Completion",
      issuer: "Modern E-Learning Portal",
      validityDays: 365,
    });
    if (!created) throw new Error("Failed to upsert template");
    expect(created.name).toBe("Default template");

    const fetched = await ownerCaller.certificate.getTemplate({
      courseId: course.id,
    });
    expect(fetched?.name).toBe("Default template");

    // Upserting again updates the existing template (one row per course).
    const updated = await ownerCaller.certificate.upsertTemplate({
      courseId: course.id,
      name: "Renamed template",
      title: "Certificate of Completion",
      issuer: "Modern E-Learning Portal",
    });
    if (!updated) throw new Error("Failed to upsert template");
    expect(updated.id).toBe(created.id);

    await expectTrpcError(
      callerFor(intruder).certificate.getTemplate({ courseId: course.id }),
      "FORBIDDEN",
    );
    await expectTrpcError(
      callerFor(intruder).certificate.upsertTemplate({
        courseId: course.id,
        name: "Intruder template",
        title: "Nope",
        issuer: "Nope",
      }),
      "FORBIDDEN",
    );
  }, 30000);

  it("revokes a certificate and its badge, restricted to the course teacher", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const student = await createTestUser({ role: "student" });
    const intruder = await createTestUser({ role: "teacher" });
    resourceIds.users.push(teacher.id, student.id, intruder.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);

    await callerFor(teacher).certificate.issueManual({
      courseId: course.id,
      userId: student.id,
    });
    const [issued] = await callerFor(student).certificate.myCertificates();
    if (!issued) throw new Error("Expected an issued certificate");

    // A non-owner teacher cannot revoke.
    await expectTrpcError(
      callerFor(intruder).certificate.revoke({ serial: issued.serial }),
      "FORBIDDEN",
    );

    await callerFor(teacher).certificate.revoke({ serial: issued.serial });
    const [cert] = await db
      .select()
      .from(certificates)
      .where(
        and(
          eq(certificates.courseId, course.id),
          eq(certificates.userId, student.id),
        ),
      );
    expect(cert?.revokedAt).not.toBeNull();

    const [badge] = await db
      .select()
      .from(badgeAssertions)
      .where(eq(badgeAssertions.certificateId, cert?.id ?? -1));
    expect(badge?.revokedAt).not.toBeNull();
  }, 30000);

  it("renews an expired certificate for its owner only", async () => {
    const teacher = await createTestUser({ role: "teacher" });
    const owner = await createTestUser({ role: "student" });
    const other = await createTestUser({ role: "student" });
    resourceIds.users.push(teacher.id, owner.id, other.id);

    const course = await createTestCourse(teacher.id);
    resourceIds.courses.push(course.id);

    // Insert an already-expired certificate owned by `owner`.
    const [expired] = await db
      .insert(certificates)
      .values({
        serial: `CERT-RENEW-${crypto.randomUUID()}`,
        userId: owner.id,
        courseId: course.id,
        issuedAt: new Date(Date.now() - 400 * 86_400_000),
        expiresAt: new Date(Date.now() - 35 * 86_400_000),
        svg: "<svg xmlns='http://www.w3.org/2000/svg'></svg>",
      })
      .returning();
    if (!expired) throw new Error("Failed to insert expired certificate");

    // Someone else cannot renew it.
    await expectTrpcError(
      callerFor(other).certificate.renew({ serial: expired.serial }),
      "FORBIDDEN",
    );

    // The owner renews it into the future.
    const renewed = await callerFor(owner).certificate.renew({
      serial: expired.serial,
    });
    expect(renewed.expiresAt.getTime()).toBeGreaterThan(Date.now());

    // Renewing a non-expired certificate is a BAD_REQUEST.
    await expectTrpcError(
      callerFor(owner).certificate.renew({ serial: expired.serial }),
      "BAD_REQUEST",
    );
  }, 30000);
});
