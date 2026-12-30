import { describe, it, expect, beforeAll } from "vitest";
import {
  FactoryReplyDisposition,
  InboundEmailStatus,
  RequestPriority,
  RequestStatus,
  UserRole,
} from "@prisma/client";
import { db } from "@/lib/db";
import { SessionUser } from "@/lib/rbac";
import { createRequest, getRequestDetail } from "@/features/requests/service";
import { formalizeRequestToFactory } from "@/features/formalization/service";
import {
  acknowledgeFactoryReply,
  assignInboundEmailToRequest,
  ingestInboundEmail,
  submitFactoryReplyByToken,
} from "@/features/inbound/service";
import { runSlaAlertsJob } from "@/features/jobs/service";

describe("Integration: Factory Reply Monitoring", () => {
  let natalia: SessionUser;
  let carlos: SessionUser;
  let malweeId: string;
  let malweeEmail: string;
  let typeId: string;

  beforeAll(async () => {
    const [uNatalia, uCarlos, malwee, reqType] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { email: "natalia@tbme.com.br" } }),
      db.user.findUniqueOrThrow({ where: { email: "carlos@tbme.com.br" } }),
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
    malweeId = malwee.id;
    malweeEmail = malwee.formalizationEmail;
    typeId = reqType.id;
  });

  it("captures inbound email reply via Reply-To token, deduplicates, updates status and notifies admin", async () => {
    const created = await createRequest(carlos, {
      typeId,
      factoryId: malweeId,
      clientName: "Cliente Retorno Inbound",
      orderNumber: "PED-INB-100",
      title: "Troca de grade M para G",
      description: "Solicito alteração de 15 peças M para G.",
      priority: RequestPriority.ALTA,
    });

    await db.request.update({ where: { id: created.id }, data: { assigneeId: natalia.id } });

    const formalized = await formalizeRequestToFactory(natalia, created.id, {
      to: malweeEmail,
      subject: `[TBME] ${created.protocol} — Formalização`,
      body: "Favor confirmar alteração.",
      attachmentIds: [],
      nextStatus: RequestStatus.AGUARDANDO_FABRICA,
      isCharge: false,
    });

    expect(formalized.replyTo).toContain(created.protocol);
    expect(formalized.quickReplyUrl).toContain("/retorno/");

    const msgId = `<reply-test-${Date.now()}@fabrica-demo.local>`;
    const ingest1 = await ingestInboundEmail({
      messageId: msgId,
      fromAddress: malweeEmail,
      fromName: "Mesa Malwee",
      toAddress: formalized.replyTo,
      subject: `Re: [TBME] ${created.protocol} — Formalização`,
      bodyText: "Confirmado! Alteramos a grade conforme pedido.\n\nEm 29/12/2026 escreveu:\n> antigo",
      inReplyTo: formalized.emailLog.providerId,
    });

    expect(ingest1.duplicate).toBe(false);
    expect(ingest1.status).toBe(InboundEmailStatus.MATCHED);
    expect(ingest1.requestId).toBe(created.id);

    // Idempotência
    const ingest2 = await ingestInboundEmail({
      messageId: msgId,
      fromAddress: malweeEmail,
      toAddress: formalized.replyTo,
      subject: `Re: [TBME] ${created.protocol}`,
      bodyText: "Duplicado",
    });
    expect(ingest2.duplicate).toBe(true);

    const detail = await getRequestDetail(natalia, created.id);
    expect(detail.status).toBe(RequestStatus.RETORNO_FABRICA);
    expect(detail.hasUnreadFactoryReply).toBe(true);
    expect(detail.factoryReplyCount).toBe(1);
    expect(detail.events.some((e) => e.type === "RETORNO_FABRICA")).toBe(true);

    // Confirma conferência
    const acked = await acknowledgeFactoryReply(natalia, created.id);
    expect(acked.hasUnreadFactoryReply).toBe(false);
  });

  it("handles unmatched inbound email triage and quick reply link submission with attachment", async () => {
    const created = await createRequest(carlos, {
      typeId,
      factoryId: malweeId,
      clientName: "Cliente Triagem e Link",
      orderNumber: "PED-LINK-200",
      title: "Prorrogação de faturamento",
      description: "Adiar faturamento em 5 dias.",
      priority: RequestPriority.NORMAL,
    });

    const formalized = await formalizeRequestToFactory(natalia, created.id, {
      to: malweeEmail,
      subject: `[TBME] ${created.protocol} — Prorrogação`,
      body: "Favor confirmar prorrogação.",
      attachmentIds: [],
      nextStatus: RequestStatus.AGUARDANDO_FABRICA,
      isCharge: false,
    });

    // 1. E-mail sem protocolo vai para triagem (UNMATCHED)
    const orphan = await ingestInboundEmail({
      fromAddress: malweeEmail,
      toAddress: "respostas@central.tbme.local",
      subject: "Sobre o pedido sem protocolo",
      bodyText: "Seguramos o faturamento por 5 dias conforme solicitado.",
    });
    expect(orphan.status).toBe(InboundEmailStatus.UNMATCHED);

    // Vincula manualmente na triagem
    const assigned = await assignInboundEmailToRequest(natalia, orphan.inboundEmail.id, created.protocol);
    expect(assigned.requestId).toBe(created.id);
    expect(assigned.inboundEmail.status).toBe(InboundEmailStatus.MATCHED);

    // 2. Envio via Link Rápido sem login com anexo
    const rawToken = formalized.quickReplyUrl!.split("/retorno/")[1]!;
    const portalRes = await submitFactoryReplyByToken(
      rawToken,
      {
        senderName: "Ana Paula — Malwee",
        senderEmail: malweeEmail,
        disposition: FactoryReplyDisposition.APROVADO_COM_RESSALVA,
        message: "Prorrogação aprovada para dia 10/01. Segue espelho atualizado.",
      },
      {
        filename: "espelho-pedido.txt",
        contentType: "text/plain",
        buffer: Buffer.from("Espelho atualizado do pedido PED-LINK-200"),
      }
    );

    expect(portalRes.savedAttachments.length).toBe(1);

    const detail = await getRequestDetail(natalia, created.id);
    expect(detail.factoryReplyCount).toBe(2);
    expect(detail.attachments.some((a) => a.originalName === "espelho-pedido.txt")).toBe(true);
  });

  it("alerts administrative when factory stays silent beyond configured threshold", async () => {
    const created = await createRequest(carlos, {
      typeId,
      factoryId: malweeId,
      clientName: "Cliente Silêncio Fábrica",
      orderNumber: "PED-SIL-300",
      title: "Sem retorno há 30h",
      description: "Testar alerta de silêncio da fábrica.",
      priority: RequestPriority.NORMAL,
    });

    const thirtyHoursAgo = new Date(Date.now() - 30 * 3600 * 1000);
    await db.request.update({
      where: { id: created.id },
      data: {
        status: RequestStatus.AGUARDANDO_FABRICA,
        assigneeId: natalia.id,
        lastFormalizedAt: thirtyHoursAgo,
        lastFactoryReplyAt: null,
      },
    });

    const run = await runSlaAlertsJob();
    expect(run.factorySilenceAlertsSent).toBeGreaterThanOrEqual(1);

    const silenceNotif = await db.notification.findFirst({
      where: {
        userId: natalia.id,
        requestId: created.id,
        type: "FABRICA_SEM_RETORNO",
      },
    });
    expect(silenceNotif).not.toBeNull();
  });
});
