// @vitest-environment node

import { and, eq, isNull } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "~/server/db";
import { notifications } from "~/server/db/schema";
import { createTestUser, deleteTestUsers } from "../factories";
import { callerFor } from "./caller";

async function insertNotification(
  userId: string,
  type: string,
  options: { readAt?: Date | null; createdAt?: Date } = {},
) {
  const [created] = await db
    .insert(notifications)
    .values({
      userId,
      type,
      payload: {},
      readAt: options.readAt ?? null,
      ...(options.createdAt ? { createdAt: options.createdAt } : {}),
    })
    .returning();
  if (!created) throw new Error("Failed to create test notification");
  return created;
}

describe("notificationRouter integration", () => {
  const resourceIds = {
    users: [] as string[],
  };

  afterAll(async () => {
    // deleteTestUsers clears the user's notifications and cascades
    // notificationPreferences.
    await deleteTestUsers(resourceIds.users);
  });

  it("lists notifications newest-first and filters unread", async () => {
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(student.id);

    await insertNotification(student.id, "grade_posted", {
      createdAt: new Date("2026-01-01T10:00:00Z"),
    });
    await insertNotification(student.id, "grade_posted", {
      createdAt: new Date("2026-01-02T10:00:00Z"),
    });
    await insertNotification(student.id, "grade_posted", {
      readAt: new Date("2026-01-03T10:00:00Z"),
      createdAt: new Date("2026-01-03T10:00:00Z"),
    });

    const studentCaller = callerFor(student);

    const all = await studentCaller.notification.getMyNotifications({
      unreadOnly: false,
    });
    expect(all).toHaveLength(3);
    // Newest first.
    expect(all[0]?.createdAt.getTime()).toBe(
      new Date("2026-01-03T10:00:00Z").getTime(),
    );

    const unread = await studentCaller.notification.getMyNotifications({
      unreadOnly: true,
    });
    expect(unread).toHaveLength(2);
    expect(unread.every((n) => n.readAt === null)).toBe(true);
  }, 30000);

  it("marks one and all notifications read, scoped to the owner", async () => {
    const owner = await createTestUser({ role: "student" });
    const other = await createTestUser({ role: "student" });
    resourceIds.users.push(owner.id, other.id);

    const mine = await insertNotification(owner.id, "grade_posted");
    const theirs = await insertNotification(other.id, "grade_posted");

    const ownerCaller = callerFor(owner);

    // Marking someone else's notification is a no-op.
    await ownerCaller.notification.markRead({ id: theirs.id });
    const [theirsAfter] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, theirs.id))
      .limit(1);
    expect(theirsAfter?.readAt).toBeNull();

    await ownerCaller.notification.markRead({ id: mine.id });
    const [mineAfter] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, mine.id))
      .limit(1);
    expect(mineAfter?.readAt).not.toBeNull();

    // markAllRead only touches the caller's unread rows.
    const secondMine = await insertNotification(owner.id, "grade_posted");
    await ownerCaller.notification.markAllRead();
    const [secondAfter] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, secondMine.id))
      .limit(1);
    expect(secondAfter?.readAt).not.toBeNull();
    expect(theirsAfter?.readAt).toBeNull();
  }, 30000);

  it("counts unread notifications", async () => {
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(student.id);

    await insertNotification(student.id, "grade_posted");
    await insertNotification(student.id, "grade_posted");
    await insertNotification(student.id, "grade_posted", {
      readAt: new Date(),
    });

    expect(await callerFor(student).notification.getUnreadCount()).toBe(2);
  }, 30000);

  it("deletes one and all-read notifications, scoped to the owner", async () => {
    const owner = await createTestUser({ role: "student" });
    const other = await createTestUser({ role: "student" });
    resourceIds.users.push(owner.id, other.id);

    const unreadMine = await insertNotification(owner.id, "grade_posted");
    const readMine = await insertNotification(owner.id, "grade_posted", {
      readAt: new Date(),
    });
    const theirs = await insertNotification(other.id, "grade_posted");

    const ownerCaller = callerFor(owner);

    // Deleting someone else's notification is a no-op.
    await ownerCaller.notification.delete({ id: theirs.id });
    const [theirsAfter] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, theirs.id))
      .limit(1);
    expect(theirsAfter).toBeDefined();

    await ownerCaller.notification.delete({ id: unreadMine.id });
    const [unreadAfter] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, unreadMine.id))
      .limit(1);
    expect(unreadAfter).toBeUndefined();

    // deleteAllRead keeps unread rows (mine and theirs).
    await ownerCaller.notification.deleteAllRead();
    const remaining = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(eq(notifications.userId, owner.id), isNull(notifications.readAt)),
      );
    expect(remaining).toHaveLength(0);

    const [readMineAfter] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, readMine.id))
      .limit(1);
    expect(readMineAfter).toBeUndefined();
    expect(theirsAfter).toBeDefined();
  }, 30000);

  it("returns default preferences and upserts updates", async () => {
    const student = await createTestUser({ role: "student" });
    resourceIds.users.push(student.id);

    const studentCaller = callerFor(student);

    // No preferences row yet: defaults are returned.
    const initial = await studentCaller.notification.getPreferences();
    expect(initial.emailEnabled).toBe(true);
    expect(initial.digestFrequency).toBe("daily");

    const created = await studentCaller.notification.updatePreferences({
      emailEnabled: false,
      digestFrequency: "weekly",
    });
    expect(created?.emailEnabled).toBe(false);
    expect(created?.digestFrequency).toBe("weekly");

    // A second update mutates the same row instead of creating another.
    // (The table is keyed by userId, so identity is the userId itself.)
    const updated = await studentCaller.notification.updatePreferences({
      emailEnabled: true,
      digestFrequency: "off",
    });
    expect(updated?.userId).toBe(student.id);

    const prefs = await studentCaller.notification.getPreferences();
    expect(prefs.emailEnabled).toBe(true);
    expect(prefs.digestFrequency).toBe("off");
  }, 30000);
});
