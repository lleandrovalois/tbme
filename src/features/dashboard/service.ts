import { InboundEmailStatus, RequestStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { OPEN_STATUSES, STATUS_LABELS } from "@/features/requests/state-machine";

export async function getDashboardData(now = new Date()) {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const eightWeeksAgo = new Date(now.getTime() - 56 * 24 * 3600 * 1000);

  const [
    openCount,
    overdueCount,
    dueTodayCount,
    awaitingFactoryCount,
    pendingFactoryRepliesCount,
    unmatchedInboundCount,
    awaitingSellerCount,
    completedThisMonth,
    completedWithTimes,
    factoryResponseSamples,
    byStatusRaw,
    byFactoryRaw,
    bySellerRaw,
    recentRequests,
    oldestOverdue,
    pendingFactoryReplies,
  ] = await Promise.all([
    db.request.count({ where: { status: { in: OPEN_STATUSES } } }),
    db.request.count({ where: { status: { in: OPEN_STATUSES }, dueAt: { lt: now } } }),
    db.request.count({
      where: { status: { in: OPEN_STATUSES }, dueAt: { gte: now, lte: endOfToday } },
    }),
    db.request.count({
      where: {
        status: { in: [RequestStatus.FORMALIZADA_FABRICA, RequestStatus.AGUARDANDO_FABRICA] },
      },
    }),
    db.request.count({
      where: {
        OR: [
          { status: RequestStatus.RETORNO_FABRICA },
          { hasUnreadFactoryReply: true, status: { in: OPEN_STATUSES } },
        ],
      },
    }),
    db.inboundEmail.count({ where: { status: InboundEmailStatus.UNMATCHED } }),
    db.request.count({ where: { status: RequestStatus.AGUARDANDO_VENDEDOR } }),
    db.request.count({
      where: { status: RequestStatus.CONCLUIDA, completedAt: { gte: startOfMonth } },
    }),
    db.request.findMany({
      where: { status: RequestStatus.CONCLUIDA, completedAt: { not: null } },
      select: { createdAt: true, completedAt: true },
    }),
    db.request.findMany({
      where: {
        lastFormalizedAt: { not: null },
        lastFactoryReplyAt: { not: null },
      },
      select: {
        factoryId: true,
        lastFormalizedAt: true,
        lastFactoryReplyAt: true,
      },
    }),
    db.request.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
    db.request.groupBy({
      by: ["factoryId"],
      _count: { _all: true },
    }),
    db.request.groupBy({
      by: ["sellerId"],
      _count: { _all: true },
    }),
    db.request.findMany({
      where: { createdAt: { gte: eightWeeksAgo } },
      select: { createdAt: true, completedAt: true },
    }),
    db.request.findMany({
      where: { status: { in: OPEN_STATUSES }, dueAt: { lt: now } },
      orderBy: { dueAt: "asc" },
      take: 10,
      include: {
        factory: { select: { name: true } },
        seller: { select: { name: true } },
        assignee: { select: { name: true } },
      },
    }),
    db.request.findMany({
      where: {
        OR: [
          { status: RequestStatus.RETORNO_FABRICA },
          { hasUnreadFactoryReply: true, status: { in: OPEN_STATUSES } },
        ],
      },
      orderBy: { lastFactoryReplyAt: "desc" },
      take: 10,
      include: {
        factory: { select: { name: true } },
        seller: { select: { name: true } },
        assignee: { select: { name: true } },
      },
    }),
  ]);

  // Tempo médio de conclusão em horas
  let avgCompletionHours = 0;
  if (completedWithTimes.length > 0) {
    const totalHours = completedWithTimes.reduce((acc, r) => {
      if (!r.completedAt) return acc;
      return acc + Math.max(0, (r.completedAt.getTime() - r.createdAt.getTime()) / 3600000);
    }, 0);
    avgCompletionHours = Math.round((totalHours / completedWithTimes.length) * 10) / 10;
  }

  // Nomes de fábricas e vendedores
  const [factories, sellers, awaitingByFactoryRaw] = await Promise.all([
    db.factory.findMany({ select: { id: true, name: true } }),
    db.user.findMany({ select: { id: true, name: true } }),
    db.request.groupBy({
      by: ["factoryId"],
      where: {
        status: { in: [RequestStatus.FORMALIZADA_FABRICA, RequestStatus.AGUARDANDO_FABRICA] },
      },
      _count: { _all: true },
    }),
  ]);
  const factoryMap = new Map(factories.map((f) => [f.id, f.name]));
  const sellerMap = new Map(sellers.map((s) => [s.id, s.name]));
  const awaitingMap = new Map(awaitingByFactoryRaw.map((r) => [r.factoryId, r._count._all]));

  // Tempo médio de resposta por fábrica
  const factoryRespAgg = new Map<string, { sumHours: number; count: number }>();
  for (const sample of factoryResponseSamples) {
    if (!sample.lastFormalizedAt || !sample.lastFactoryReplyAt) continue;
    const diffHours =
      (sample.lastFactoryReplyAt.getTime() - sample.lastFormalizedAt.getTime()) / 3600000;
    if (diffHours < 0) continue;
    const cur = factoryRespAgg.get(sample.factoryId) ?? { sumHours: 0, count: 0 };
    cur.sumHours += diffHours;
    cur.count += 1;
    factoryRespAgg.set(sample.factoryId, cur);
  }

  const factoryResponseMetrics = factories
    .map((f) => {
      const agg = factoryRespAgg.get(f.id);
      const avgResponseHours =
        agg && agg.count > 0 ? Math.round((agg.sumHours / agg.count) * 10) / 10 : 0;
      return {
        factoryId: f.id,
        name: f.name,
        avgResponseHours,
        repliesCount: agg?.count ?? 0,
        awaitingNow: awaitingMap.get(f.id) ?? 0,
      };
    })
    .sort((a, b) => b.avgResponseHours - a.avgResponseHours);

  const byStatus = byStatusRaw.map((row) => ({
    status: row.status,
    label: STATUS_LABELS[row.status],
    count: row._count._all,
  }));

  const byFactory = byFactoryRaw
    .map((row) => ({
      name: factoryMap.get(row.factoryId) ?? "Desconhecida",
      count: row._count._all,
    }))
    .sort((a, b) => b.count - a.count);

  const bySeller = bySellerRaw
    .map((row) => ({
      name: sellerMap.get(row.sellerId) ?? "Desconhecido",
      count: row._count._all,
    }))
    .sort((a, b) => b.count - a.count);

  // Evolução semanal (8 semanas)
  const weeklyBuckets: { week: string; abertas: number; concluidas: number }[] = [];
  for (let w = 7; w >= 0; w--) {
    const end = new Date(now.getTime() - w * 7 * 24 * 3600 * 1000);
    const start = new Date(end.getTime() - 7 * 24 * 3600 * 1000);
    const label = `${String(end.getDate()).padStart(2, "0")}/${String(end.getMonth() + 1).padStart(2, "0")}`;
    let abertas = 0;
    let concluidas = 0;
    for (const r of recentRequests) {
      if (r.createdAt >= start && r.createdAt < end) abertas += 1;
      if (r.completedAt && r.completedAt >= start && r.completedAt < end) concluidas += 1;
    }
    weeklyBuckets.push({ week: label, abertas, concluidas });
  }

  return {
    kpis: {
      openCount,
      overdueCount,
      dueTodayCount,
      awaitingFactoryCount,
      pendingFactoryRepliesCount,
      unmatchedInboundCount,
      awaitingSellerCount,
      completedThisMonth,
      avgCompletionHours,
    },
    charts: {
      byStatus,
      byFactory,
      bySeller,
      weekly: weeklyBuckets,
      factoryResponseMetrics,
    },
    pendingFactoryReplies: pendingFactoryReplies.map((r) => ({
      id: r.id,
      protocol: r.protocol,
      title: r.title,
      clientName: r.clientName,
      status: r.status,
      lastFactoryReplyAt: r.lastFactoryReplyAt?.toISOString() ?? null,
      factoryName: r.factory.name,
      sellerName: r.seller.name,
      assigneeName: r.assignee?.name ?? "Sem responsável",
    })),
    oldestOverdue: oldestOverdue.map((r) => ({
      id: r.id,
      protocol: r.protocol,
      title: r.title,
      clientName: r.clientName,
      status: r.status,
      dueAt: r.dueAt.toISOString(),
      factoryName: r.factory.name,
      sellerName: r.seller.name,
      assigneeName: r.assignee?.name ?? "Sem responsável",
    })),
  };
}
