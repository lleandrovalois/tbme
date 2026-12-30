import { redirect } from "next/navigation";
import { InboundEmailStatus, RequestStatus } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { canOperateRequest } from "@/lib/rbac";
import { db } from "@/lib/db";
import { OPEN_STATUSES } from "@/features/requests/state-machine";
import { AppShell } from "@/components/layout/app-shell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const [unreadCount, pendingRepliesCount, unmatchedInboundCount] = await Promise.all([
    db.notification.count({
      where: { userId: user.id, readAt: null },
    }),
    canOperateRequest(user.role)
      ? db.request.count({
          where: {
            OR: [
              { status: RequestStatus.RETORNO_FABRICA },
              { hasUnreadFactoryReply: true, status: { in: OPEN_STATUSES } },
            ],
          },
        })
      : Promise.resolve(0),
    canOperateRequest(user.role)
      ? db.inboundEmail.count({ where: { status: InboundEmailStatus.UNMATCHED } })
      : Promise.resolve(0),
  ]);

  return (
    <AppShell
      user={user}
      initialUnreadCount={unreadCount}
      pendingFactoryReturnsCount={pendingRepliesCount + unmatchedInboundCount}
    >
      {children}
    </AppShell>
  );
}
