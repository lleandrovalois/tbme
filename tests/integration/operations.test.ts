import { describe, it, expect, beforeAll } from "vitest";
import { RequestPriority, RequestStatus, UserRole } from "@prisma/client";
import { db } from "@/lib/db";
import { SessionUser } from "@/lib/rbac";
import { createRequest, getRequestDetail } from "@/features/requests/service";
import { formalizeRequestToFactory } from "@/features/formalization/service";
import { runDailySummaryJob, runSlaAlertsJob } from "@/features/jobs/service";
import { OPEN_STATUSES } from "@/features/requests/state-machine";

describe("Operations: Formalization, SLA Alerts & Daily Summary", () => {
  let natalia: SessionUser;
  let carlos: SessionUser;
  let thiagoId: string;
  let malweeId: string;
  let malweeEmail: string;
  let typeId: string;

  beforeAll(async () => {
    const [uNatalia, uCarlos, uThiago, malwee, reqType] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { email: "natalia@tbme.com.br" } }),
      db.user.findUniqueOrThrow({ where: { email: "carlos@tbme.com.br" } }),
      db.user.findUniqueOrThrow({ where: { email: "thiago@tbme.com.br" } }),
      db.factory.findUniqueOrThrow({ where: { name: "Malwee" } }),
      db.requestType.findUniqueOrThrow({ where: { name: "Alteração de grade/tamanho" } }),
    ]);

    natalia = {
      id: uNatalia.id,
      name: uNatalia.name,
      email: uNatalia.email,
      role: UserRole.ADMINISTRATIVO,
    };
    carlos = { id: uCarlos.id, name: uCarlos.name, email: uCarlos.email, role: UserRole.VENDEDOR };
    thiagoId = uThiago.id;
    malweeId = malwee.id;
    malweeEmail = malwee.formalizationEmail;
    typeId = reqType.id;
  });

  it("formalizes request to factory, logs email, adds timeline event, and updates status", async () => {
    const created = await createRequest(carlos, {
      typeId,
      factoryId: malweeId,
      clientName: "Cliente Formalização Teste",
      orderNumber: "PED-FORM-99",
      title: "Alterar grade P para M",
      description: "Trocar 5 peças P por M no item 998.",
      priority: RequestPriority.NORMAL,
    });

    const res = await formalizeRequestToFactory(natalia, created.id, {
      to: malweeEmail,
      subject: `[TBME] ${created.protocol} — Formalização teste`,
      body: "Favor efetuar a alteração conforme descrito.",
      attachmentIds: [],
      nextStatus: RequestStatus.AGUARDANDO_FABRICA,
      isCharge: false,
    });

    expect(res.statusUpdatedTo).toBe(RequestStatus.AGUARDANDO_FABRICA);
    expect(res.emailLog.to).toBe(malweeEmail);

    const detail = await getRequestDetail(natalia, created.id);
    expect(detail.status).toBe(RequestStatus.AGUARDANDO_FABRICA);
    expect(detail.events.some((e) => e.type === "EMAIL_ENVIADO")).toBe(true);
    expect(detail.emailLogs.some((l) => l.id === res.emailLog.id)).toBe(true);
  });

  it("runs SLA alerts job idempotently without duplicating notifications and escalates >24h overdue", async () => {
    // Cria solicitação com prazo vencido há 30 horas
    const created = await createRequest(carlos, {
      typeId,
      factoryId: malweeId,
      clientName: "Cliente Escalonamento SLA",
      orderNumber: "PED-ESC-01",
      title: "Teste escalonamento 30h",
      description: "Deve disparar alerta e escalonar para a gestão.",
      priority: RequestPriority.URGENTE,
    });

    const thirtyHoursAgo = new Date(Date.now() - 30 * 3600 * 1000);
    await db.request.update({
      where: { id: created.id },
      data: { dueAt: thirtyHoursAgo, assigneeId: natalia.id },
    });

    const run1 = await runSlaAlertsJob();
    expect(run1.overdueAlertsSent).toBeGreaterThanOrEqual(1);
    expect(run1.escalationsSent).toBeGreaterThanOrEqual(1);

    // Verifica que Thiago (gestão) recebeu notificação de escalonamento para essa solicitação
    const escalationNotif = await db.notification.findFirst({
      where: {
        userId: thiagoId,
        requestId: created.id,
        type: "SLA_ESCALONAMENTO",
      },
    });
    expect(escalationNotif).not.toBeNull();

    // Segunda execução imediata NÃO pode duplicar alertas para a mesma solicitação
    const run2 = await runSlaAlertsJob();
    expect(run2.warningsSent).toBe(0);
    expect(run2.overdueAlertsSent).toBe(0);
    expect(run2.escalationsSent).toBe(0);
  });

  it("generates daily summary with exact counts matching database", async () => {
    const now = new Date();
    const expectedOpen = await db.request.count({ where: { status: { in: OPEN_STATUSES } } });
    const expectedOverdue = await db.request.count({
      where: { status: { in: OPEN_STATUSES }, dueAt: { lt: now } },
    });

    const summary = await runDailySummaryJob(now);
    expect(summary.managementMetrics.openTotal).toBe(expectedOpen);
    expect(summary.managementMetrics.overdueTotal).toBe(expectedOverdue);
    expect(summary.emailsSent).toBeGreaterThanOrEqual(3); // Natália, Lúcia, Thiago
  });
});
