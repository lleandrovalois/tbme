import { RequestStatus } from "@prisma/client";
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
    awaitingSellerCount,
    completedThisMonth,
    completedWithTimes,
    byStatusRaw,
    byFactoryRaw,
    bySellerRaw,
    recentRequests,
    oldestOverdue,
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
    db.request.count({ where: { status: RequestStatus.AGUARDANDO_VENDEDOR } }),
    db.request.count({
      where: { status: RequestStatus.CONCLUIDA, completedAt: { gte: startOfMonth } },
    }),
    db.request.findMany({
      where: { status: RequestStatus.CONCLUIDA, completedAt: { not: null } },
      select: { createdAt: true, completedAt: true },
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
  const [factories, sellers] = await Promise.all([
    db.factory.findMany({ select: { id: true, name: true } }),
    db.user.findMany({ select: { id: true, name: true } }),
  ]);
  const factoryMap = new Map(factories.map((f) => [f.id, f.name]));
  const sellerMap = new Map(sellers.map((s) => [s.id, s.name]));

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
      awaitingSellerCount,
      completedThisMonth,
      avgCompletionHours,
    },
    charts: {
      byStatus,
      byFactory,
      bySeller,
      weekly: weeklyBuckets,
    },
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
