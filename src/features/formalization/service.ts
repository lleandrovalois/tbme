import crypto from "crypto";
import { RequestEventType, RequestStatus } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { AppError } from "@/lib/http";
import { SessionUser, canOperateRequest } from "@/lib/rbac";
import {
  EmailAttachmentPayload,
  buildInboundReplyAddress,
  buildOutboundMessageId,
  sendTransactionalEmail,
} from "@/lib/email";
import { getStorage } from "@/lib/storage";
import { dispatchNotification } from "@/lib/notifications";
import { logAudit } from "@/lib/audit";
import { STATUS_LABELS, isTerminalStatus } from "@/features/requests/state-machine";

export const formalizeRequestSchema = z.object({
  to: z.string().email("E-mail de destino inválido"),
  subject: z.string().trim().min(3, "Informe o assunto").max(300),
  body: z.string().trim().min(5, "Informe o conteúdo do e-mail").max(10000),
  attachmentIds: z.array(z.string()).default([]),
  nextStatus: z
    .enum([RequestStatus.FORMALIZADA_FABRICA, RequestStatus.AGUARDANDO_FABRICA])
    .default(RequestStatus.AGUARDANDO_FABRICA),
  isCharge: z.boolean().default(false),
  includeQuickReplyLink: z.boolean().default(true),
});

export type FormalizeRequestInput = z.input<typeof formalizeRequestSchema>;

export async function createFactoryReplyLink(requestId: string, factoryEmail: string) {
  const rawToken = crypto.randomBytes(24).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + 14 * 24 * 3600 * 1000); // 14 dias

  await db.factoryReplyToken.create({
    data: {
      requestId,
      tokenHash,
      factoryEmail,
      expiresAt,
    },
  });

  const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  return {
    token: rawToken,
    url: `${appUrl}/retorno/${rawToken}`,
    expiresAt,
  };
}

export async function formalizeRequestToFactory(
  user: SessionUser,
  requestId: string,
  rawInput: FormalizeRequestInput,
  ip?: string
) {
  const input = formalizeRequestSchema.parse(rawInput);
  if (!canOperateRequest(user.role)) {
    throw new AppError("Sem permissão para formalizar solicitações à fábrica", 403);
  }

  const request = await db.request.findUnique({
    where: { id: requestId },
    include: {
      factory: true,
      seller: { select: { id: true, name: true, email: true } },
      attachments: true,
    },
  });

  if (!request) throw new AppError("Solicitação não encontrada", 404);
  if (isTerminalStatus(request.status)) {
    throw new AppError("Não é possível formalizar uma solicitação já encerrada", 400);
  }

  const selectedAttachments = request.attachments.filter((a) =>
    input.attachmentIds.includes(a.id)
  );

  const emailAttachments: EmailAttachmentPayload[] = [];
  for (const att of selectedAttachments) {
    try {
      const content = await getStorage().getObject(att.storageKey);
      emailAttachments.push({
        filename: att.originalName,
        content,
        contentType: att.mimeType,
      });
    } catch {
      // Continua mesmo se um arquivo de demonstração estiver ausente
    }
  }

  const replyTo = buildInboundReplyAddress(request.protocol);
  const messageId = buildOutboundMessageId(request.protocol);

  let quickReplyUrl: string | null = null;
  let finalBody = input.body;

  if (input.includeQuickReplyLink !== false) {
    const link = await createFactoryReplyLink(request.id, input.to);
    quickReplyUrl = link.url;
    finalBody = [
      input.body,
      "",
      "---",
      `Protocolo de rastreamento: ${request.protocol}`,
      "Você pode responder diretamente a este e-mail (mantendo o protocolo no assunto) OU enviar sua posição formal e anexos pelo link rápido sem senha abaixo:",
      quickReplyUrl,
    ].join("\n");
  }

  const { log, result } = await sendTransactionalEmail({
    to: input.to,
    replyTo,
    messageId,
    headers: {
      "X-TBME-Protocol": request.protocol,
    },
    subject: input.subject,
    body: finalBody,
    requestId: request.id,
    attachments: emailAttachments,
  });

  const shouldUpdateStatus =
    request.status !== input.nextStatus &&
    (request.status === RequestStatus.NOVA ||
      request.status === RequestStatus.EM_TRIAGEM ||
      request.status === RequestStatus.AGUARDANDO_VENDEDOR ||
      request.status === RequestStatus.FORMALIZADA_FABRICA ||
      request.status === RequestStatus.RETORNO_FABRICA);

  const now = new Date();

  await db.$transaction(async (tx) => {
    await tx.requestEvent.create({
      data: {
        requestId: request.id,
        authorId: user.id,
        type: input.isCharge
          ? RequestEventType.COBRANCA_ENVIADA
          : RequestEventType.EMAIL_ENVIADO,
        afterData: {
          emailLogId: log.id,
          to: input.to,
          replyTo,
          subject: input.subject,
          status: result.status,
          attachmentsCount: emailAttachments.length,
          quickReplyUrl,
        },
        comment: input.isCharge
          ? `Cobrança enviada para ${input.to}: "${input.subject}"`
          : `Formalização enviada para ${input.to}: "${input.subject}"`,
        isInternal: false,
      },
    });

    await tx.request.update({
      where: { id: request.id },
      data: {
        lastFormalizedAt: now,
        hasUnreadFactoryReply: false,
        ...(shouldUpdateStatus ? { status: input.nextStatus } : {}),
      },
    });

    if (shouldUpdateStatus) {
      await tx.requestEvent.create({
        data: {
          requestId: request.id,
          authorId: user.id,
          type: RequestEventType.STATUS_ALTERADO,
          beforeData: { status: request.status },
          afterData: { status: input.nextStatus },
          comment: `Status atualizado automaticamente após envio à fábrica (${STATUS_LABELS[input.nextStatus]}).`,
          isInternal: false,
        },
      });
    }
  });

  if (shouldUpdateStatus) {
    await dispatchNotification({
      userId: request.seller.id,
      userEmail: request.seller.email,
      requestId: request.id,
      type: "FORMALIZADA_FABRICA",
      title: `${request.protocol}: ${STATUS_LABELS[input.nextStatus]}`,
      message: `Sua solicitação "${request.title}" foi formalizada à fábrica ${request.factory.name}.`,
      channels: ["INTERNAL"],
    });
  }

  await logAudit({
    userId: user.id,
    action: input.isCharge ? "REQUEST_FACTORY_CHARGED" : "REQUEST_FORMALIZED",
    entity: "Request",
    entityId: request.id,
    details: {
      protocol: request.protocol,
      to: input.to,
      replyTo,
      emailLogId: log.id,
      emailStatus: result.status,
      newStatus: shouldUpdateStatus ? input.nextStatus : request.status,
    },
    ip,
  });

  return {
    emailLog: log,
    replyTo,
    quickReplyUrl,
    statusUpdatedTo: shouldUpdateStatus ? input.nextStatus : request.status,
  };
}
