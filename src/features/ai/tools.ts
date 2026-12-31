import { Prisma, RequestPriority, RequestStatus, UserRole } from "@prisma/client";
import { db } from "@/lib/db";
import { getDashboardData } from "@/features/dashboard/service";
import {
  EVENT_TYPE_LABELS,
  OPEN_STATUSES,
  PRIORITY_LABELS,
  STATUS_LABELS,
} from "@/features/requests/state-machine";

export interface AgentToolTraceItem {
  name: string;
  args: Record<string, unknown>;
  durationMs: number;
  summary: string;
  result: unknown;
}

export interface AgentToolDeclaration {
  type: "function";
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/**
 * Declarações JSON Schema das ferramentas SOMENTE-LEITURA expostas ao Agente Analista.
 * Nenhuma ferramenta executa escrita nem SQL arbitrário — todas consultam o PostgreSQL via Prisma.
 */
export const ANALYST_TOOL_DECLARATIONS: AgentToolDeclaration[] = [
  {
    type: "function",
    name: "get_executive_overview",
    description:
      "Retorna o panorama executivo atual da Central TBME: KPIs gerais (abertas, vencidas, vencendo hoje, aguardando fábrica, retornos pendentes, triagem não identificada, aguardando vendedor, concluídas no mês, tempo médio de conclusão), volume por status e tempo médio de retorno por fábrica.",
    parameters: {
      type: "object",
      properties: {},
      required: [],
    },
  },
  {
    type: "function",
    name: "get_factory_performance",
    description:
      "Analisa o desempenho das fábricas representadas em um período: total de solicitações, concluídas, recusadas pela fábrica (taxa de recusa %), vencidas abertas, aguardando resposta agora, tempo médio de retorno em horas e principais tipos de solicitação.",
    parameters: {
      type: "object",
      properties: {
        days: {
          type: "integer",
          description: "Janela em dias retroativos para análise (padrão: 60, mínimo 1, máximo 365).",
        },
        factoryName: {
          type: "string",
          description: "Opcional. Filtra por nome parcial da fábrica (ex.: 'Malwee', 'Teka').",
        },
      },
      required: [],
    },
  },
  {
    type: "function",
    name: "get_seller_performance",
    description:
      "Analisa os vendedores em um período: volume de solicitações abertas, quantas tiveram evento de 'Aguardando vendedor' (indicador de solicitações incompletas), abertas vencidas, concluídas e recusadas pela fábrica.",
    parameters: {
      type: "object",
      properties: {
        days: {
          type: "integer",
          description: "Janela em dias retroativos (padrão: 60).",
        },
        sellerName: {
          type: "string",
          description: "Opcional. Filtra por nome parcial do vendedor.",
        },
      },
      required: [],
    },
  },
  {
    type: "function",
    name: "get_admin_workload",
    description:
      "Analisa a carga atual da equipe administrativa e gestão: solicitações abertas atribuídas por responsável, vencidas, retornos de fábrica aguardando conferência e quantidade sem responsável.",
    parameters: {
      type: "object",
      properties: {},
      required: [],
    },
  },
  {
    type: "function",
    name: "search_requests",
    description:
      "Lista e filtra solicitações da carteira (até 40 resultados) em uma única consulta. Use onlyOpen=true com dueWithinDays (ex.: 1 para hoje, 7 para esta semana) para prazos próximos, ou onlyOverdue=true para já vencidas, sem precisar chamar por status individual.",
    parameters: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: Object.values(RequestStatus),
          description: "Opcional. Filtra por status exato.",
        },
        onlyOpen: {
          type: "boolean",
          description: "Se true, filtra todos os status abertos de uma só vez.",
        },
        dueWithinDays: {
          type: "integer",
          description:
            "Opcional. Retorna solicitações abertas que vencem nos próximos N dias (ex.: 1 para próximas 24h, 7 para esta semana), ordenadas por dueAt ascendente.",
        },
        factoryName: {
          type: "string",
          description: "Opcional. Nome parcial da fábrica.",
        },
        sellerName: {
          type: "string",
          description: "Opcional. Nome parcial do vendedor.",
        },
        clientName: {
          type: "string",
          description: "Opcional. Nome parcial do cliente.",
        },
        priority: {
          type: "string",
          enum: Object.values(RequestPriority),
          description: "Opcional. Prioridade exata.",
        },
        onlyOverdue: {
          type: "boolean",
          description: "Se true, retorna apenas solicitações abertas com SLA já vencido.",
        },
        onlyUnreadFactoryReply: {
          type: "boolean",
          description: "Se true, retorna apenas solicitações com retorno de fábrica aguardando conferência.",
        },
        sortBy: {
          type: "string",
          enum: ["dueAt", "createdAt"],
          description: "Ordenação: 'dueAt' (prazo mais próximo primeiro) ou 'createdAt' (mais novas primeiro).",
        },
        limit: {
          type: "integer",
          description: "Quantidade máxima de registros (padrão: 20, máximo: 40).",
        },
      },
      required: [],
    },
  },
  {
    type: "function",
    name: "get_request_timeline",
    description:
      "Obtém os detalhes e a linha do tempo cronológica de uma solicitação específica pelo código de protocolo (ex.: TBME-2026-000001), incluindo eventos, formalizações e retornos da fábrica.",
    parameters: {
      type: "object",
      properties: {
        protocol: {
          type: "string",
          description: "Código do protocolo no formato TBME-AAAA-NNNNNN.",
        },
      },
      required: ["protocol"],
    },
  },
];

function clampDays(raw: unknown, fallback = 60): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(365, Math.floor(n));
}

export async function executeAnalystTool(
  name: string,
  rawArgs: Record<string, unknown> = {}
): Promise<{ result: unknown; summary: string }> {
  const now = new Date();

  switch (name) {
    case "get_executive_overview": {
      const dash = await getDashboardData(now);
      return {
        result: {
          generatedAt: now.toISOString(),
          kpis: dash.kpis,
          byStatus: dash.charts.byStatus,
          factoryResponseMetrics: dash.charts.factoryResponseMetrics,
          topOverdueProtocols: dash.oldestOverdue.slice(0, 5),
          pendingFactoryReplies: dash.pendingFactoryReplies.slice(0, 5),
        },
        summary: `KPIs: ${dash.kpis.openCount} abertas, ${dash.kpis.overdueCount} vencidas, ${dash.kpis.pendingFactoryRepliesCount} retornos pendentes`,
      };
    }

    case "get_factory_performance": {
      const days = clampDays(rawArgs.days, 60);
      const factoryName =
        typeof rawArgs.factoryName === "string" ? rawArgs.factoryName.trim() : "";
      const since = new Date(now.getTime() - days * 24 * 3600 * 1000);

      const factories = await db.factory.findMany({
        where: factoryName
          ? { name: { contains: factoryName, mode: "insensitive" } }
          : undefined,
        orderBy: { name: "asc" },
      });

      const requests = await db.request.findMany({
        where: {
          createdAt: { gte: since },
          ...(factories.length > 0 ? { factoryId: { in: factories.map((f) => f.id) } } : {}),
        },
        include: {
          type: { select: { name: true } },
        },
      });

      const rows = factories.map((f) => {
        const list = requests.filter((r) => r.factoryId === f.id);
        const total = list.length;
        const open = list.filter((r) => OPEN_STATUSES.includes(r.status)).length;
        const overdue = list.filter((r) => OPEN_STATUSES.includes(r.status) && r.dueAt < now).length;
        const awaitingNow = list.filter(
          (r) =>
            r.status === RequestStatus.FORMALIZADA_FABRICA ||
            r.status === RequestStatus.AGUARDANDO_FABRICA
        ).length;
        const completed = list.filter((r) => r.status === RequestStatus.CONCLUIDA).length;
        const refused = list.filter((r) => r.status === RequestStatus.RECUSADA_FABRICA).length;
        const canceled = list.filter((r) => r.status === RequestStatus.CANCELADA).length;

        const respTimes: number[] = [];
        for (const r of list) {
          if (r.lastFormalizedAt && r.lastFactoryReplyAt) {
            const h = (r.lastFactoryReplyAt.getTime() - r.lastFormalizedAt.getTime()) / 3600000;
            if (h >= 0) respTimes.push(h);
          }
        }
        const avgFactoryResponseHours =
          respTimes.length > 0
            ? Math.round((respTimes.reduce((a, b) => a + b, 0) / respTimes.length) * 10) / 10
            : null;

        const typeCounts = new Map<string, number>();
        for (const r of list) {
          typeCounts.set(r.type.name, (typeCounts.get(r.type.name) ?? 0) + 1);
        }
        const topTypes = [...typeCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([type, count]) => ({ type, count }));

        return {
          factory: f.name,
          active: f.active,
          totalInPeriod: total,
          open,
          overdueOpen: overdue,
          awaitingFactoryNow: awaitingNow,
          completed,
          refusedByFactory: refused,
          refusalRatePct: total > 0 ? Math.round((refused / total) * 1000) / 10 : 0,
          canceled,
          avgFactoryResponseHours,
          factoryRepliesSampleSize: respTimes.length,
          topRequestTypes: topTypes,
        };
      });

      return {
        result: { periodDays: days, factories: rows },
        summary: `Analisadas ${rows.length} fábrica(s) nos últimos ${days} dias (${requests.length} solicitações)`,
      };
    }

    case "get_seller_performance": {
      const days = clampDays(rawArgs.days, 60);
      const sellerName =
        typeof rawArgs.sellerName === "string" ? rawArgs.sellerName.trim() : "";
      const since = new Date(now.getTime() - days * 24 * 3600 * 1000);

      const sellers = await db.user.findMany({
        where: {
          role: UserRole.VENDEDOR,
          ...(sellerName ? { name: { contains: sellerName, mode: "insensitive" } } : {}),
        },
        include: { sellerProfile: true },
        orderBy: { name: "asc" },
      });

      const requests = await db.request.findMany({
        where: {
          createdAt: { gte: since },
          ...(sellers.length > 0 ? { sellerId: { in: sellers.map((s) => s.id) } } : {}),
        },
        include: {
          events: {
            where: { type: "STATUS_ALTERADO" },
            select: { afterData: true },
          },
        },
      });

      const rows = sellers.map((s) => {
        const list = requests.filter((r) => r.sellerId === s.id);
        const total = list.length;
        const open = list.filter((r) => OPEN_STATUSES.includes(r.status)).length;
        const overdueOpen = list.filter(
          (r) => OPEN_STATUSES.includes(r.status) && r.dueAt < now
        ).length;
        const currentlyAwaitingSeller = list.filter(
          (r) => r.status === RequestStatus.AGUARDANDO_VENDEDOR
        ).length;
        const everAwaitingSeller = list.filter(
          (r) =>
            r.status === RequestStatus.AGUARDANDO_VENDEDOR ||
            r.events.some((e) => {
              const data = e.afterData as { status?: string } | null;
              return data?.status === RequestStatus.AGUARDANDO_VENDEDOR;
            })
        ).length;
        const completed = list.filter((r) => r.status === RequestStatus.CONCLUIDA).length;
        const refused = list.filter((r) => r.status === RequestStatus.RECUSADA_FABRICA).length;

        return {
          seller: s.name,
          region: s.sellerProfile?.region ?? null,
          totalInPeriod: total,
          open,
          overdueOpen,
          currentlyAwaitingSeller,
          everReturnedToSeller: everAwaitingSeller,
          incompleteRatePct: total > 0 ? Math.round((everAwaitingSeller / total) * 1000) / 10 : 0,
          completed,
          refusedByFactory: refused,
        };
      });

      return {
        result: { periodDays: days, sellers: rows },
        summary: `Analisados ${rows.length} vendedor(es) nos últimos ${days} dias`,
      };
    }

    case "get_admin_workload": {
      const [staff, openRequests] = await Promise.all([
        db.user.findMany({
          where: {
            role: { in: [UserRole.ADMINISTRATIVO, UserRole.ADMIN_GESTAO] },
            active: true,
          },
          select: { id: true, name: true, role: true },
          orderBy: { name: "asc" },
        }),
        db.request.findMany({
          where: { status: { in: OPEN_STATUSES } },
          select: {
            assigneeId: true,
            status: true,
            dueAt: true,
            hasUnreadFactoryReply: true,
          },
        }),
      ]);

      const byAdmin = staff.map((u) => {
        const mine = openRequests.filter((r) => r.assigneeId === u.id);
        return {
          name: u.name,
          role: u.role,
          openAssigned: mine.length,
          overdueAssigned: mine.filter((r) => r.dueAt < now).length,
          pendingFactoryReplies: mine.filter(
            (r) => r.hasUnreadFactoryReply || r.status === RequestStatus.RETORNO_FABRICA
          ).length,
          awaitingFactory: mine.filter(
            (r) =>
              r.status === RequestStatus.FORMALIZADA_FABRICA ||
              r.status === RequestStatus.AGUARDANDO_FABRICA
          ).length,
        };
      });

      const unassignedOpen = openRequests.filter((r) => !r.assigneeId).length;

      return {
        result: {
          totalOpen: openRequests.length,
          unassignedOpen,
          team: byAdmin,
        },
        summary: `${openRequests.length} abertas distribuídas entre ${byAdmin.length} analistas (${unassignedOpen} sem responsável)`,
      };
    }

    case "search_requests": {
      const limit = Math.min(40, Math.max(1, Number(rawArgs.limit) || 20));
      const where: Prisma.RequestWhereInput = {};

      if (rawArgs.onlyOpen === true) {
        where.status = { in: OPEN_STATUSES };
      }
      if (
        typeof rawArgs.status === "string" &&
        Object.values(RequestStatus).includes(rawArgs.status as RequestStatus)
      ) {
        where.status = rawArgs.status as RequestStatus;
      }
      if (
        typeof rawArgs.priority === "string" &&
        Object.values(RequestPriority).includes(rawArgs.priority as RequestPriority)
      ) {
        where.priority = rawArgs.priority as RequestPriority;
      }
      if (typeof rawArgs.factoryName === "string" && rawArgs.factoryName.trim()) {
        where.factory = { name: { contains: rawArgs.factoryName.trim(), mode: "insensitive" } };
      }
      if (typeof rawArgs.sellerName === "string" && rawArgs.sellerName.trim()) {
        where.seller = { name: { contains: rawArgs.sellerName.trim(), mode: "insensitive" } };
      }
      if (typeof rawArgs.clientName === "string" && rawArgs.clientName.trim()) {
        where.clientName = { contains: rawArgs.clientName.trim(), mode: "insensitive" };
      }
      if (rawArgs.onlyOverdue === true) {
        where.status = { in: OPEN_STATUSES };
        where.dueAt = { lt: now };
      } else if (
        typeof rawArgs.dueWithinDays === "number" &&
        Number.isFinite(rawArgs.dueWithinDays) &&
        rawArgs.dueWithinDays > 0
      ) {
        const until = new Date(now.getTime() + Math.min(90, rawArgs.dueWithinDays) * 24 * 3600 * 1000);
        if (!where.status) where.status = { in: OPEN_STATUSES };
        where.dueAt = { gte: now, lte: until };
      }
      if (rawArgs.onlyUnreadFactoryReply === true) {
        where.OR = [
          { status: RequestStatus.RETORNO_FABRICA },
          { hasUnreadFactoryReply: true, status: { in: OPEN_STATUSES } },
        ];
      }

      const sortByDue =
        rawArgs.sortBy === "dueAt" ||
        rawArgs.onlyOverdue === true ||
        typeof rawArgs.dueWithinDays === "number";

      const items = await db.request.findMany({
        where,
        orderBy: sortByDue ? { dueAt: "asc" } : { createdAt: "desc" },
        take: limit,
        include: {
          factory: { select: { name: true } },
          type: { select: { name: true } },
          seller: { select: { name: true } },
          assignee: { select: { name: true } },
        },
      });

      const formatted = items.map((r) => {
        const diffHours = Math.round(((r.dueAt.getTime() - now.getTime()) / 3600000) * 10) / 10;
        return {
          protocol: r.protocol,
          title: r.title,
          clientName: r.clientName,
          orderNumber: r.orderNumber,
          factory: r.factory.name,
          type: r.type.name,
          seller: r.seller.name,
          assignee: r.assignee?.name ?? "Sem responsável",
          status: STATUS_LABELS[r.status],
          priority: PRIORITY_LABELS[r.priority],
          dueAt: r.dueAt.toISOString(),
          hoursToDue: diffHours,
          isOverdue: OPEN_STATUSES.includes(r.status) && r.dueAt < now,
          hasUnreadFactoryReply: r.hasUnreadFactoryReply,
          refusalReason: r.refusalReason,
        };
      });

      return {
        result: { count: formatted.length, requests: formatted },
        summary: `Encontradas ${formatted.length} solicitação(ões) para os filtros aplicados`,
      };
    }

    case "get_request_timeline": {
      const protocol =
        typeof rawArgs.protocol === "string" ? rawArgs.protocol.trim().toUpperCase() : "";
      if (!protocol) {
        return {
          result: { error: "Protocolo não informado." },
          summary: "Protocolo não informado",
        };
      }

      const req = await db.request.findUnique({
        where: { protocol },
        include: {
          factory: { select: { name: true } },
          type: { select: { name: true } },
          seller: { select: { name: true } },
          assignee: { select: { name: true } },
          events: {
            orderBy: { createdAt: "asc" },
            take: 30,
            include: { author: { select: { name: true } } },
          },
          attachments: { select: { originalName: true, externalSender: true, createdAt: true } },
        },
      });

      if (!req) {
        return {
          result: { error: `Protocolo ${protocol} não encontrado.` },
          summary: `Protocolo ${protocol} não encontrado`,
        };
      }

      return {
        result: {
          protocol: req.protocol,
          title: req.title,
          description: req.description,
          clientName: req.clientName,
          orderNumber: req.orderNumber,
          factory: req.factory.name,
          type: req.type.name,
          seller: req.seller.name,
          assignee: req.assignee?.name ?? "Sem responsável",
          status: STATUS_LABELS[req.status],
          priority: PRIORITY_LABELS[req.priority],
          createdAt: req.createdAt.toISOString(),
          dueAt: req.dueAt.toISOString(),
          lastFormalizedAt: req.lastFormalizedAt?.toISOString() ?? null,
          lastFactoryReplyAt: req.lastFactoryReplyAt?.toISOString() ?? null,
          hasUnreadFactoryReply: req.hasUnreadFactoryReply,
          refusalReason: req.refusalReason,
          cancelReason: req.cancelReason,
          attachmentsCount: req.attachments.length,
          events: req.events.map((e) => ({
            at: e.createdAt.toISOString(),
            type: EVENT_TYPE_LABELS[e.type],
            author: e.author?.name ?? "Sistema/Fábrica",
            isInternal: e.isInternal,
            comment: e.comment,
          })),
        },
        summary: `Timeline de ${req.protocol} (${req.events.length} eventos, status ${STATUS_LABELS[req.status]})`,
      };
    }

    default:
      return {
        result: { error: `Ferramenta desconhecida: ${name}` },
        summary: `Ferramenta desconhecida: ${name}`,
      };
  }
}
