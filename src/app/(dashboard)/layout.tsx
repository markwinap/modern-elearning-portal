import { redirect } from "next/navigation";

import { getSession } from "~/server/better-auth/server";
import { api } from "~/trpc/server";

import { DashboardLayoutShell } from "./_components/dashboard-layout-shell";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session?.user) redirect("/login");

  const role =
    (session.user.role as "student" | "teacher" | "admin") ?? "student";
  const unreadNotifications = await api.notification.getUnreadCount();

  // Admin impersonation: the active session belongs to the target user, with
  // `impersonatedBy` pointing at the admin who started it.
  const impersonating = session.session.impersonatedBy
    ? { userName: session.user.name }
    : null;

  return (
    <DashboardLayoutShell
      role={role}
      userName={session.user.name}
      userImage={session.user.image}
      unreadNotifications={unreadNotifications}
      impersonating={impersonating}
    >
      {children}
    </DashboardLayoutShell>
  );
}
