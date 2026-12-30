import { RequestEventType, RequestStatus, UserRole } from "@prisma/client";
import { db } from "@/lib/db";
import { dispatchNotification } from "@/lib/notifications";
import { sendTransactionalEmail } from "@/lib/email";
import { OPEN_STATUSES } from "@/features/requests/state-machine";
import { formatDateTimeBR } from "@/lib/utils";

async function getNumericSetting(key: string, fallback: number): Promise<number> {
  const row = await db.systemSetting.findUnique({ where: { key } });
  const parsed = Number(row?.value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export interface SlaAlertsJobSummary {
  checkedOpen: number;
  warningsSent: number;
  overdueAlertsSent: number;
  escalationsSent: number;
  factorySilenceAlertsSent: number;
}

/**
 * Job idempotente de alertas de SLA e escalonamento à gestão.
 * Usa dedupeKey única por solicitação + prazo (dueAt) + destinatário,
 * garantindo que execuções repetidas nunca dupliquem o mesmo alerta.
 */
export async function runSlaAlertsJob(now = new Date()): Promise<SlaAlertsJobSummary> {
  const jobRun = await db.jobRun.create({
    data: {
      jobName: "sla-alerts",
      status: "RUNNING",
      startedAt: now,
    },
  });

  try {
    const [warningHours, escalationHours, factorySilenceHours, openRequests, admins, managers] =
      await Promise.all([
        getNumericSetting("warning_hours_before_due", 4),
        getNumericSetting("escalation_hours", 24),
        getNumericSetting("factory_silence_hours", 24),
        db.request.findMany({
          where: { status: { in: OPEN_STATUSES } },
          include: {
            factory: { select: { name: true } },
            assignee: { select: { id: true, name: true, email: true, active: true } },
          },
        }),
        db.user.findMany({
          where: { role: UserRole.ADMINISTRATIVO, active: true },
          select: { id: true, name: true, email: true },
        }),
        db.user.findMany({
          where: { role: UserRole.ADMIN_GESTAO, active: true },
          select: { id: true, name: true, email: true },
        }),
      ]);

    const warningWindowMs = warningHours * 3600 * 1000;
    const escalationWindowMs = escalationHours * 3600 * 1000;
    const factorySilenceWindowMs = factorySilenceHours * 3600 * 1000;

    let warningsSent = 0;
    let overdueAlertsSent = 0;
    let escalationsSent = 0;
    let factorySilenceAlertsSent = 0;

    for (const req of openRequests) {
      const diffMs = req.dueAt.getTime() - now.getTime();
      const dueKey = req.dueAt.toISOString();
      const recipients =
        req.assignee && req.assignee.active ? [req.assignee] : admins;

      // 1. Vencendo em breve (dentro da janela preventiva)
      if (diffMs > 0 && diffMs <= warningWindowMs) {
        for (const recipient of recipients) {
          const res = await dispatchNotification({
            userId: recipient.id,
            userEmail: recipient.email,
            requestId: req.id,
            type: "SLA_VENCENDO",
            title: `Prazo próximo: ${req.protocol}`,
            message: `A solicitação ${req.protocol} (${req.factory.name} — ${req.clientName}) vence em ${formatDateTimeBR(req.dueAt)}.`,
            dedupeKey: `sla-warning:${req.id}:${dueKey}:${recipient.id}`,
            channels: ["INTERNAL", "EMAIL"],
          });
          if (res.created) warningsSent += 1;
        }
      }

      // 2. Vencida (dueAt < now)
      if (diffMs < 0) {
        let anyOverdueCreated = false;
        for (const recipient of recipients) {
          const res = await dispatchNotification({
            userId: recipient.id,
            userEmail: recipient.email,
            requestId: req.id,
            type: "SLA_VENCIDA",
            title: `SLA vencido: ${req.protocol}`,
            message: `A solicitação ${req.protocol} (${req.factory.name} — ${req.clientName}) venceu em ${formatDateTimeBR(req.dueAt)} e requer ação imediata.`,
            dedupeKey: `sla-overdue:${req.id}:${dueKey}:${recipient.id}`,
            channels: ["INTERNAL", "EMAIL"],
          });
          if (res.created) {
            overdueAlertsSent += 1;
            anyOverdueCreated = true;
          }
        }

        if (anyOverdueCreated) {
          await db.requestEvent.create({
            data: {
              requestId: req.id,
              authorId: null,
              type: RequestEventType.ALERTA_DISPARADO,
              afterData: { kind: "SLA_VENCIDA", dueAt: dueKey },
              comment: "Alerta de SLA vencido disparado automaticamente para o responsável.",
              isInternal: true,
            },
          });
        }

        // 3. Escalonamento para a gestão após X horas de atraso
        const overdueMs = Math.abs(diffMs);
        if (overdueMs >= escalationWindowMs) {
          let anyEscalated = false;
          for (const manager of managers) {
            const res = await dispatchNotification({
              userId: manager.id,
              userEmail: manager.email,
              requestId: req.id,
              type: "SLA_ESCALONAMENTO",
              title: `Escalonamento gestão: ${req.protocol}`,
              message: `A solicitação ${req.protocol} (${req.factory.name} — ${req.clientName}) está vencida há mais de ${escalationHours}h (prazo: ${formatDateTimeBR(req.dueAt)}). Responsável: ${req.assignee?.name ?? "Sem responsável"}.`,
              dedupeKey: `sla-escalation:${req.id}:${dueKey}:${manager.id}`,
              channels: ["INTERNAL", "EMAIL"],
            });
            if (res.created) {
              escalationsSent += 1;
              anyEscalated = true;
            }
          }

          if (anyEscalated) {
            await db.requestEvent.create({
              data: {
                requestId: req.id,
                authorId: null,
                type: RequestEventType.ALERTA_DISPARADO,
                afterData: { kind: "SLA_ESCALONAMENTO", escalationHours, dueAt: dueKey },
                comment: `Solicitação escalonada automaticamente à gestão após ${escalationHours}h de atraso.`,
                isInternal: true,
              },
            });
          }
        }
      }
      // 4. Silêncio da fábrica: formalizada/aguardando sem retorno além da janela configurada
      if (
        req.status === RequestStatus.FORMALIZADA_FABRICA ||
        req.status === RequestStatus.AGUARDANDO_FABRICA
      ) {
        const referenceDate = req.lastFormalizedAt ?? req.updatedAt;
        const waitingMs = now.getTime() - referenceDate.getTime();
        const hasReplySinceFormalization =
          req.lastFactoryReplyAt !== null && req.lastFactoryReplyAt >= referenceDate;

        if (!hasReplySinceFormalization && waitingMs >= factorySilenceWindowMs) {
          const refKey = referenceDate.toISOString();
          let anySilenceSent = false;
          for (const recipient of recipients) {
            const res = await dispatchNotification({
              userId: recipient.id,
              userEmail: recipient.email,
              requestId: req.id,
              type: "FABRICA_SEM_RETORNO",
              title: `Cobrar fábrica: ${req.protocol} sem retorno`,
              message: `A fábrica ${req.factory.name} não respondeu à solicitação ${req.protocol} (${req.clientName}) há mais de ${factorySilenceHours}h (formalizada em ${formatDateTimeBR(referenceDate)}).`,
              dedupeKey: `factory-silence:${req.id}:${refKey}:${recipient.id}`,
              channels: ["INTERNAL", "EMAIL"],
            });
            if (res.created) {
              factorySilenceAlertsSent += 1;
              anySilenceSent = true;
            }
          }

          if (anySilenceSent) {
            await db.requestEvent.create({
              data: {
                requestId: req.id,
                authorId: null,
                type: RequestEventType.ALERTA_DISPARADO,
                afterData: {
                  kind: "FABRICA_SEM_RETORNO",
                  factorySilenceHours,
                  referenceDate: refKey,
                },
                comment: `Alerta de silêncio da fábrica disparado: sem retorno há mais de ${factorySilenceHours}h.`,
                isInternal: true,
              },
            });
          }
        }
      }
    }

    const summary: SlaAlertsJobSummary = {
      checkedOpen: openRequests.length,
      warningsSent,
      overdueAlertsSent,
      escalationsSent,
      factorySilenceAlertsSent,
    };

    await db.jobRun.update({
      where: { id: jobRun.id },
      data: {
        status: "SUCCESS",
        summary: summary as unknown as object,
        finishedAt: new Date(),
      },
    });

    return summary;
  } catch (err) {
    await db.jobRun.update({
      where: { id: jobRun.id },
      data: {
        status: "FAILED",
        error: err instanceof Error ? err.message : "Erro desconhecido",
        finishedAt: new Date(),
      },
    });
    throw err;
  }
}

export interface DailySummaryResult {
  date: string;
  managementMetrics: {
    openTotal: number;
    overdueTotal: number;
    awaitingFactory: number;
    pendingFactoryReplies: number;
    awaitingSeller: number;
    completedYesterday: number;
  };
  adminSummaries: {
    userId: string;
    name: string;
    email: string;
    assignedOpen: number;
    assignedOverdue: number;
  }[];
  emailsSent: number;
}

export async function runDailySummaryJob(now = new Date()): Promise<DailySummaryResult> {
  const jobRun = await db.jobRun.create({
    data: {
      jobName: "daily-summary",
      status: "RUNNING",
      startedAt: now,
    },
  });

  try {
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const startOfYesterday = new Date(startOfToday.getTime() - 24 * 3600 * 1000);

    const [
      openTotal,
      overdueTotal,
      awaitingFactory,
      pendingFactoryReplies,
      awaitingSeller,
      completedYesterday,
      admins,
      managers,
    ] = await Promise.all([
      db.request.count({ where: { status: { in: OPEN_STATUSES } } }),
      db.request.count({ where: { status: { in: OPEN_STATUSES }, dueAt: { lt: now } } }),
      db.request.count({
        where: {
          status: {
            in: [RequestStatus.FORMALIZADA_FABRICA, RequestStatus.AGUARDANDO_FABRICA],
          },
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
      db.request.count({ where: { status: RequestStatus.AGUARDANDO_VENDEDOR } }),
      db.request.count({
        where: {
          status: RequestStatus.CONCLUIDA,
          completedAt: { gte: startOfYesterday, lt: startOfToday },
        },
      }),
      db.user.findMany({
        where: { role: UserRole.ADMINISTRATIVO, active: true },
        select: { id: true, name: true, email: true },
      }),
      db.user.findMany({
        where: { role: UserRole.ADMIN_GESTAO, active: true },
        select: { id: true, name: true, email: true },
      }),
    ]);

    const managementMetrics = {
      openTotal,
      overdueTotal,
      awaitingFactory,
      pendingFactoryReplies,
      awaitingSeller,
      completedYesterday,
    };

    const adminSummaries: DailySummaryResult["adminSummaries"] = [];
    let emailsSent = 0;
    const dateStr = now.toISOString().slice(0, 10);

    for (const admin of admins) {
      const [assignedOpen, assignedOverdue] = await Promise.all([
        db.request.count({
          where: { assigneeId: admin.id, status: { in: OPEN_STATUSES } },
        }),
        db.request.count({
          where: {
            assigneeId: admin.id,
            status: { in: OPEN_STATUSES },
            dueAt: { lt: now },
          },
        }),
      ]);

      adminSummaries.push({
        userId: admin.id,
        name: admin.name,
        email: admin.email,
        assignedOpen,
        assignedOverdue,
      });

      await sendTransactionalEmail({
        to: admin.email,
        subject: `[Central TBME] Resumo Diário — ${dateStr}`,
        body: [
          `Olá, ${admin.name}.`,
          "",
          `Resumo da sua fila em ${dateStr}:`,
          `- Solicitações abertas atribuídas a você: ${assignedOpen}`,
          `- Solicitações vencidas atribuídas a você: ${assignedOverdue}`,
          "",
          `Panorama geral da fila compartilhada:`,
          `- Total abertas: ${openTotal}`,
          `- Total vencidas: ${overdueTotal}`,
          `- Aguardando fábrica: ${awaitingFactory}`,
          `- Retornos de fábrica aguardando conferência: ${pendingFactoryReplies}`,
          `- Aguardando vendedor: ${awaitingSeller}`,
        ].join("\n"),
      });
      emailsSent += 1;
    }

    for (const manager of managers) {
      await sendTransactionalEmail({
        to: manager.email,
        subject: `[Central TBME] Panorama Diário da Gestão — ${dateStr}`,
        body: [
          `Olá, ${manager.name}.`,
          "",
          `Panorama executivo da Central TBME (${dateStr}):`,
          `- Abertas no momento: ${openTotal}`,
          `- Vencidas (SLA estourado): ${overdueTotal}`,
          `- Aguardando fábrica: ${awaitingFactory}`,
          `- Retornos de fábrica aguardando conferência: ${pendingFactoryReplies}`,
          `- Aguardando vendedor: ${awaitingSeller}`,
          `- Concluídas ontem: ${completedYesterday}`,
          "",
          "Distribuição por administrativo:",
          ...adminSummaries.map(
            (a) => `- ${a.name}: ${a.assignedOpen} abertas (${a.assignedOverdue} vencidas)`
          ),
        ].join("\n"),
      });
      emailsSent += 1;
    }

    const result: DailySummaryResult = {
      date: dateStr,
      managementMetrics,
      adminSummaries,
      emailsSent,
    };

    await db.jobRun.update({
      where: { id: jobRun.id },
      data: {
        status: "SUCCESS",
        summary: result as unknown as object,
        finishedAt: new Date(),
      },
    });

    return result;
  } catch (err) {
    await db.jobRun.update({
      where: { id: jobRun.id },
      data: {
        status: "FAILED",
        error: err instanceof Error ? err.message : "Erro desconhecido",
        finishedAt: new Date(),
      },
    });
    throw err;
  }
}
