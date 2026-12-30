import { redirect } from "next/navigation";
import { RequestStatus } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { canOperateRequest } from "@/lib/rbac";
import { db } from "@/lib/db";
import { OPEN_STATUSES } from "@/features/requests/state-machine";
import { FactoryReturnsView } from "@/features/inbound/components/factory-returns-view";

export default async function RetornosPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canOperateRequest(user.role)) redirect("/solicitacoes");

  const [pendingReplies, awaitingFactoryCount, inboundEmails, openRequests] = await Promise.all([
    db.request.findMany({
      where: {
        OR: [
          { status: RequestStatus.RETORNO_FABRICA },
          { hasUnreadFactoryReply: true, status: { in: OPEN_STATUSES } },
        ],
      },
      orderBy: [{ hasUnreadFactoryReply: "desc" }, { lastFactoryReplyAt: "desc" }],
      include: {
        factory: { select: { name: true } },
        assignee: { select: { name: true } },
      },
    }),
    db.request.count({
      where: {
        status: { in: [RequestStatus.FORMALIZADA_FABRICA, RequestStatus.AGUARDANDO_FABRICA] },
      },
    }),
    db.inboundEmail.findMany({
      orderBy: { receivedAt: "desc" },
      take: 60,
      include: {
        request: { select: { id: true, protocol: true, title: true, clientName: true } },
        assignedBy: { select: { id: true, name: true } },
      },
    }),
    db.request.findMany({
      where: { status: { in: OPEN_STATUSES } },
      orderBy: { updatedAt: "desc" },
      take: 50,
      include: {
        factory: { select: { name: true, formalizationEmail: true } },
      },
    }),
  ]);

  return (
    <FactoryReturnsView
      pendingReplies={pendingReplies.map((r) => ({
        id: r.id,
        protocol: r.protocol,
        title: r.title,
        clientName: r.clientName,
        status: r.status,
        lastFactoryReplyAt: r.lastFactoryReplyAt?.toISOString() ?? null,
        factoryName: r.factory.name,
        assigneeName: r.assignee?.name ?? "Sem responsável",
        hasUnreadFactoryReply: r.hasUnreadFactoryReply,
      }))}
      awaitingFactoryCount={awaitingFactoryCount}
      inboundEmails={inboundEmails.map((e) => ({
        ...e,
        receivedAt: e.receivedAt.toISOString(),
        processedAt: e.processedAt?.toISOString() ?? null,
      }))}
      openRequests={openRequests.map((r) => ({
        id: r.id,
        protocol: r.protocol,
        title: r.title,
        clientName: r.clientName,
        factoryName: r.factory.name,
        factoryEmail: r.factory.formalizationEmail,
      }))}
    />
  );
}
