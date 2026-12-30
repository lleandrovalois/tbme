import { notFound, redirect } from "next/navigation";
import { UserRole } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { AppError } from "@/lib/http";
import { canOperateRequest } from "@/lib/rbac";
import { getRequestDetail } from "@/features/requests/service";
import { RequestDetailView } from "@/features/requests/components/request-detail-view";

export default async function SolicitacaoDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { id } = await params;

  let detail;
  try {
    detail = await getRequestDetail(user, id);
  } catch (err) {
    if (err instanceof AppError && err.statusCode === 404) {
      notFound();
    }
    throw err;
  }

  const [assignees, emailTemplates] = canOperateRequest(user.role)
    ? await Promise.all([
        db.user.findMany({
          where: {
            active: true,
            role: { in: [UserRole.ADMINISTRATIVO, UserRole.ADMIN_GESTAO] },
          },
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        }),
        db.emailTemplate.findMany({
          orderBy: { name: "asc" },
          select: { id: true, key: true, name: true, subject: true, body: true },
        }),
      ])
    : [[], []];

  return (
    <RequestDetailView
      user={user}
      assignees={assignees}
      emailTemplates={emailTemplates}
      request={{
        ...detail,
        dueAt: detail.dueAt.toISOString(),
        lastFormalizedAt: detail.lastFormalizedAt?.toISOString() ?? null,
        lastFactoryReplyAt: detail.lastFactoryReplyAt?.toISOString() ?? null,
        createdAt: detail.createdAt.toISOString(),
        updatedAt: detail.updatedAt.toISOString(),
        completedAt: detail.completedAt?.toISOString() ?? null,
        canceledAt: detail.canceledAt?.toISOString() ?? null,
        attachments: detail.attachments.map((a) => ({
          ...a,
          createdAt: a.createdAt.toISOString(),
        })),
        events: detail.events.map((e) => ({
          ...e,
          createdAt: e.createdAt.toISOString(),
        })),
        emailLogs: Array.isArray(detail.emailLogs)
          ? detail.emailLogs.map((l) => ({
              ...l,
              createdAt: l.createdAt.toISOString(),
            }))
          : [],
      }}
    />
  );
}
