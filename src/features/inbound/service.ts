import crypto from "crypto";
import {
  EmailDirection,
  EmailStatus,
  FactoryReplyDisposition,
  InboundEmailStatus,
  Prisma,
  RequestEventType,
  RequestStatus,
  UserRole,
} from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { AppError } from "@/lib/http";
import { SessionUser, canOperateRequest } from "@/lib/rbac";
import { dispatchNotification } from "@/lib/notifications";
import { logAudit } from "@/lib/audit";
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  buildStorageKey,
  getMaxAttachmentBytes,
  getStorage,
} from "@/lib/storage";
import {
  DISPOSITION_LABELS,
  STATUS_LABELS,
  isTerminalStatus,
} from "@/features/requests/state-machine";
import { ManualFactoryReplyInput } from "@/features/requests/schemas";

const PROTOCOL_REGEX = /\b(TBME-\d{4}-\d{6})\b/i;
const REPLY_TO_PROTOCOL_REGEX = /\+(TBME-\d{4}-\d{6})@/i;

export const inboundAttachmentSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  contentType: z.string().trim().min(1).max(120),
  contentBase64: z.string().min(1),
});

export const inboundEmailPayloadSchema = z.object({
  messageId: z.string().trim().min(1).max(255).optional(),
  fromAddress: z.string().trim().email("E-mail do remetente inválido"),
  fromName: z.string().trim().max(160).optional().nullable(),
  toAddress: z.string().trim().min(3).max(320),
  subject: z.string().trim().min(1).max(300),
  bodyText: z.string().trim().min(1).max(20000),
  inReplyTo: z.string().trim().max(255).optional().nullable(),
  references: z.array(z.string().trim()).optional(),
  disposition: z.nativeEnum(FactoryReplyDisposition).optional().nullable(),
  attachments: z.array(inboundAttachmentSchema).max(5).optional(),
});

export type InboundEmailPayload = z.infer<typeof inboundEmailPayloadSchema>;

export const publicFactoryReplySchema = z.object({
  senderName: z.string().trim().min(2, "Informe seu nome").max(160),
  senderEmail: z.string().trim().email("Informe um e-mail válido").optional().or(z.literal("")),
  disposition: z.nativeEnum(FactoryReplyDisposition),
  message: z.string().trim().min(3, "Escreva a posição da fábrica").max(5000),
});

export type PublicFactoryReplyInput = z.infer<typeof publicFactoryReplySchema>;

/**
 * Remove histórico citado de respostas de e-mail mantendo a mensagem principal limpa.
 */
export function stripQuotedEmailText(raw: string): string {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  const splitMarkers = [
    /\nEm\s.+?escreveu:\s*\n/i,
    /\nOn\s.+?wrote:\s*\n/i,
    /\n-{2,}\s*Original Message\s*-{2,}/i,
    /\n-{2,}\s*Mensagem original\s*-{2,}/i,
    /\nDe:\s.+\nEnviada em:/i,
  ];

  let cut = normalized;
  for (const marker of splitMarkers) {
    const match = cut.match(marker);
    if (match && typeof match.index === "number" && match.index > 0) {
      cut = cut.slice(0, match.index).trim();
    }
  }

  // Remove linhas iniciadas por ">" no final
  const lines = cut.split("\n");
  while (lines.length > 0 && lines[lines.length - 1]!.trim().startsWith(">")) {
    lines.pop();
  }

  const cleaned = lines.join("\n").trim();
  return cleaned.length > 0 ? cleaned : normalized;
}

export function extractProtocolFromEmailFields(input: {
  toAddress: string;
  subject: string;
  bodyText: string;
}): { protocol: string; matchedBy: "REPLY_TO_TOKEN" | "SUBJECT_PROTOCOL" } | null {
  const toMatch = input.toAddress.match(REPLY_TO_PROTOCOL_REGEX);
  if (toMatch?.[1]) {
    return { protocol: toMatch[1].toUpperCase(), matchedBy: "REPLY_TO_TOKEN" };
  }

  const subjectMatch = input.subject.match(PROTOCOL_REGEX);
  if (subjectMatch?.[1]) {
    return { protocol: subjectMatch[1].toUpperCase(), matchedBy: "SUBJECT_PROTOCOL" };
  }

  // Último fallback: protocolo mencionado nas primeiras linhas do corpo
  const bodyHead = input.bodyText.slice(0, 600);
  const bodyMatch = bodyHead.match(PROTOCOL_REGEX);
  if (bodyMatch?.[1]) {
    return { protocol: bodyMatch[1].toUpperCase(), matchedBy: "SUBJECT_PROTOCOL" };
  }

  return null;
}

async function resolveTargetRequest(input: InboundEmailPayload): Promise<{
  requestId: string;
  protocol: string;
  matchedBy: string;
} | null> {
  // 1. Reply-To token (respostas+TBME-AAAA-NNNNNN@...)
  const toMatch = input.toAddress.match(REPLY_TO_PROTOCOL_REGEX);
  if (toMatch?.[1]) {
    const req = await db.request.findUnique({
      where: { protocol: toMatch[1].toUpperCase() },
      select: { id: true, protocol: true },
    });
    if (req) return { requestId: req.id, protocol: req.protocol, matchedBy: "REPLY_TO_TOKEN" };
  }

  // 2. Cabeçalho In-Reply-To / References comparando com EmailLog.providerId
  const threadIds = [
    ...(input.inReplyTo ? [input.inReplyTo] : []),
    ...(input.references ?? []),
  ].filter(Boolean);

  if (threadIds.length > 0) {
    const matchedLog = await db.emailLog.findFirst({
      where: {
        providerId: { in: threadIds },
        requestId: { not: null },
      },
      include: { request: { select: { id: true, protocol: true } } },
    });
    if (matchedLog?.request) {
      return {
        requestId: matchedLog.request.id,
        protocol: matchedLog.request.protocol,
        matchedBy: "IN_REPLY_TO",
      };
    }
  }

  // 3. Protocolo no assunto ou início do corpo
  const extracted = extractProtocolFromEmailFields(input);
  if (extracted) {
    const req = await db.request.findUnique({
      where: { protocol: extracted.protocol },
      select: { id: true, protocol: true },
    });
    if (req) {
      return { requestId: req.id, protocol: req.protocol, matchedBy: extracted.matchedBy };
    }
  }

  return null;
}

async function notifyAdministrativeOnFactoryReply(params: {
  requestId: string;
  protocol: string;
  title: string;
  factoryName: string;
  clientName: string;
  assignee: { id: string; email: string; active: boolean } | null;
  senderLabel: string;
  snippet: string;
  dedupePrefix: string;
}) {
  const admins = await db.user.findMany({
    where: { role: UserRole.ADMINISTRATIVO, active: true },
    select: { id: true, email: true },
  });

  const recipients =
    params.assignee && params.assignee.active
      ? [{ id: params.assignee.id, email: params.assignee.email }]
      : admins;

  for (const recipient of recipients) {
    await dispatchNotification({
      userId: recipient.id,
      userEmail: recipient.email,
      requestId: params.requestId,
      type: "RETORNO_FABRICA",
      title: `Retorno da fábrica: ${params.protocol}`,
      message: `${params.factoryName} (${params.senderLabel}) respondeu sobre "${params.title}" (${params.clientName}): "${params.snippet.slice(0, 140)}"`,
      dedupeKey: `${params.dedupePrefix}:${recipient.id}`,
      channels: ["INTERNAL", "EMAIL"],
    });
  }
}

async function saveExternalAttachments(
  requestId: string,
  senderLabel: string,
  files: { filename: string; contentType: string; buffer: Buffer }[]
) {
  const maxBytes = getMaxAttachmentBytes();
  const saved: { id: string; originalName: string; size: number }[] = [];

  for (const file of files) {
    if (file.buffer.length <= 0 || file.buffer.length > maxBytes) continue;
    if (!ALLOWED_ATTACHMENT_MIME_TYPES.has(file.contentType)) continue;

    const storageKey = buildStorageKey(requestId, file.filename);
    await getStorage().putObject({
      key: storageKey,
      body: file.buffer,
      contentType: file.contentType,
    });

    const att = await db.attachment.create({
      data: {
        requestId,
        originalName: file.filename,
        mimeType: file.contentType,
        size: file.buffer.length,
        storageKey,
        authorId: null,
        externalSender: senderLabel,
      },
    });
    saved.push({ id: att.id, originalName: att.originalName, size: att.size });
  }

  return saved;
}

/**
 * Pipeline central de aplicação de retorno da fábrica a uma solicitação existente.
 */
async function applyFactoryReplyToRequest(params: {
  requestId: string;
  senderLabel: string;
  fromAddress: string;
  toAddress: string;
  subject: string;
  cleanBody: string;
  matchedBy: string;
  messageId: string;
  inReplyTo?: string | null;
  disposition?: FactoryReplyDisposition | null;
  actorUserId?: string | null;
  attachmentFiles?: { filename: string; contentType: string; buffer: Buffer }[];
  ip?: string;
}) {
  const request = await db.request.findUnique({
    where: { id: params.requestId },
    include: {
      factory: { select: { id: true, name: true } },
      assignee: { select: { id: true, name: true, email: true, active: true } },
      seller: { select: { id: true, name: true, email: true } },
    },
  });

  if (!request) {
    throw new AppError("Solicitação não encontrada", 404);
  }

  const now = new Date();
  const savedAttachments =
    params.attachmentFiles && params.attachmentFiles.length > 0
      ? await saveExternalAttachments(request.id, params.senderLabel, params.attachmentFiles)
      : [];

  const canMoveToReplyStatus =
    !isTerminalStatus(request.status) && request.status !== RequestStatus.RETORNO_FABRICA;

  const dispositionPrefix = params.disposition
    ? `[${DISPOSITION_LABELS[params.disposition]}] `
    : "";

  const commentLines = [
    `${dispositionPrefix}Retorno recebido de ${params.senderLabel}:`,
    params.cleanBody,
  ];
  if (savedAttachments.length > 0) {
    commentLines.push(
      `Anexos recebidos: ${savedAttachments.map((a) => a.originalName).join(", ")}`
    );
  }

  await db.$transaction(async (tx) => {
    await tx.emailLog.create({
      data: {
        requestId: request.id,
        direction: EmailDirection.INBOUND,
        fromAddress: params.fromAddress,
        to: params.toAddress,
        inReplyTo: params.inReplyTo ?? null,
        subject: params.subject,
        body: params.cleanBody,
        status: EmailStatus.RECEBIDO,
        providerId: params.messageId,
        createdAt: now,
      },
    });

    await tx.requestEvent.create({
      data: {
        requestId: request.id,
        authorId: params.actorUserId ?? null,
        type: RequestEventType.RETORNO_FABRICA,
        afterData: {
          fromAddress: params.fromAddress,
          senderLabel: params.senderLabel,
          matchedBy: params.matchedBy,
          disposition: params.disposition ?? null,
          attachments: savedAttachments,
        } as Prisma.InputJsonValue,
        comment: commentLines.join("\n"),
        isInternal: false,
        createdAt: now,
      },
    });

    await tx.request.update({
      where: { id: request.id },
      data: {
        lastFactoryReplyAt: now,
        hasUnreadFactoryReply: true,
        factoryReplyCount: { increment: 1 },
        ...(canMoveToReplyStatus ? { status: RequestStatus.RETORNO_FABRICA } : {}),
      },
    });

    if (canMoveToReplyStatus) {
      await tx.requestEvent.create({
        data: {
          requestId: request.id,
          authorId: params.actorUserId ?? null,
          type: RequestEventType.STATUS_ALTERADO,
          beforeData: { status: request.status },
          afterData: { status: RequestStatus.RETORNO_FABRICA },
          comment: `Status atualizado automaticamente para "${STATUS_LABELS[RequestStatus.RETORNO_FABRICA]}" após recebimento de retorno da fábrica.`,
          isInternal: false,
          createdAt: now,
        },
      });
    }
  });

  await notifyAdministrativeOnFactoryReply({
    requestId: request.id,
    protocol: request.protocol,
    title: request.title,
    factoryName: request.factory.name,
    clientName: request.clientName,
    assignee: request.assignee,
    senderLabel: params.senderLabel,
    snippet: params.cleanBody,
    dedupePrefix: `factory-reply:${params.messageId}`,
  });

  await logAudit({
    userId: params.actorUserId ?? null,
    action: "FACTORY_REPLY_RECEIVED",
    entity: "Request",
    entityId: request.id,
    details: {
      protocol: request.protocol,
      fromAddress: params.fromAddress,
      matchedBy: params.matchedBy,
      disposition: params.disposition ?? null,
      attachmentsCount: savedAttachments.length,
    },
    ip: params.ip,
  });

  return {
    requestId: request.id,
    protocol: request.protocol,
    statusUpdatedTo: canMoveToReplyStatus ? RequestStatus.RETORNO_FABRICA : request.status,
    savedAttachments,
  };
}

/**
 * Ingestão idempotente de e-mail recebido (webhook inbound ou simulador).
 */
export async function ingestInboundEmail(payload: InboundEmailPayload, ip?: string) {
  const messageId =
    payload.messageId ||
    `<inbound-${Date.now()}-${crypto.randomBytes(6).toString("hex")}@inbound.tbme.local>`;

  const existing = await db.inboundEmail.findUnique({ where: { messageId } });
  if (existing) {
    return {
      duplicate: true,
      status: existing.status,
      inboundEmail: existing,
      requestId: existing.requestId,
    };
  }

  const cleanBody = stripQuotedEmailText(payload.bodyText);
  const resolved = await resolveTargetRequest(payload);
  const now = new Date();

  const decodedFiles = (payload.attachments ?? []).map((att) => ({
    filename: att.filename,
    contentType: att.contentType,
    buffer: Buffer.from(att.contentBase64, "base64"),
  }));

  if (resolved) {
    const senderLabel = payload.fromName
      ? `${payload.fromName} <${payload.fromAddress}>`
      : payload.fromAddress;

    const applied = await applyFactoryReplyToRequest({
      requestId: resolved.requestId,
      senderLabel,
      fromAddress: payload.fromAddress,
      toAddress: payload.toAddress,
      subject: payload.subject,
      cleanBody,
      matchedBy: resolved.matchedBy,
      messageId,
      inReplyTo: payload.inReplyTo,
      disposition: payload.disposition ?? null,
      attachmentFiles: decodedFiles,
      ip,
    });

    const inboundEmail = await db.inboundEmail.create({
      data: {
        messageId,
        fromAddress: payload.fromAddress,
        fromName: payload.fromName ?? null,
        toAddress: payload.toAddress,
        subject: payload.subject,
        bodyText: cleanBody,
        inReplyTo: payload.inReplyTo ?? null,
        matchedBy: resolved.matchedBy,
        status: InboundEmailStatus.MATCHED,
        disposition: payload.disposition ?? null,
        attachmentsMeta:
          applied.savedAttachments.length > 0
            ? (applied.savedAttachments as Prisma.InputJsonValue)
            : undefined,
        requestId: resolved.requestId,
        receivedAt: now,
        processedAt: now,
      },
    });

    return {
      duplicate: false,
      status: InboundEmailStatus.MATCHED,
      matchedBy: resolved.matchedBy,
      protocol: resolved.protocol,
      requestId: resolved.requestId,
      inboundEmail,
    };
  }

  // Não identificado -> fila de triagem manual para não perder nenhum retorno!
  const inboundEmail = await db.inboundEmail.create({
    data: {
      messageId,
      fromAddress: payload.fromAddress,
      fromName: payload.fromName ?? null,
      toAddress: payload.toAddress,
      subject: payload.subject,
      bodyText: cleanBody,
      inReplyTo: payload.inReplyTo ?? null,
      status: InboundEmailStatus.UNMATCHED,
      disposition: payload.disposition ?? null,
      attachmentsMeta:
        decodedFiles.length > 0
          ? (decodedFiles.map((f) => ({
              filename: f.filename,
              contentType: f.contentType,
              size: f.buffer.length,
            })) as Prisma.InputJsonValue)
          : undefined,
      receivedAt: now,
    },
  });

  const admins = await db.user.findMany({
    where: {
      role: { in: [UserRole.ADMINISTRATIVO, UserRole.ADMIN_GESTAO] },
      active: true,
    },
    select: { id: true, email: true },
  });

  for (const admin of admins) {
    await dispatchNotification({
      userId: admin.id,
      userEmail: admin.email,
      type: "INBOUND_NAO_IDENTIFICADO",
      title: "Retorno sem protocolo aguardando triagem",
      message: `E-mail recebido de ${payload.fromAddress} ("${payload.subject}") não tinha protocolo. Vincule na fila de triagem.`,
      dedupeKey: `unmatched-inbound:${inboundEmail.id}:${admin.id}`,
      channels: ["INTERNAL"],
    });
  }

  await logAudit({
    action: "INBOUND_EMAIL_UNMATCHED",
    entity: "InboundEmail",
    entityId: inboundEmail.id,
    details: { fromAddress: payload.fromAddress, subject: payload.subject },
    ip,
  });

  return {
    duplicate: false,
    status: InboundEmailStatus.UNMATCHED,
    matchedBy: null,
    protocol: null,
    requestId: null,
    inboundEmail,
  };
}

/**
 * Vincula manualmente um e-mail não identificado a uma solicitação existente.
 */
export async function assignInboundEmailToRequest(
  user: SessionUser,
  inboundId: string,
  requestIdOrProtocol: string,
  ip?: string
) {
  if (!canOperateRequest(user.role)) {
    throw new AppError("Sem permissão para triar retornos de fábrica", 403);
  }

  const inbound = await db.inboundEmail.findUnique({ where: { id: inboundId } });
  if (!inbound) throw new AppError("E-mail inbound não encontrado", 404);
  if (inbound.status === InboundEmailStatus.MATCHED) {
    throw new AppError("Este e-mail já foi vinculado a uma solicitação", 400);
  }

  const request = await db.request.findFirst({
    where: {
      OR: [{ id: requestIdOrProtocol }, { protocol: requestIdOrProtocol.trim().toUpperCase() }],
    },
    select: { id: true, protocol: true },
  });

  if (!request) {
    throw new AppError("Protocolo ou solicitação não encontrada", 404);
  }

  const senderLabel = inbound.fromName
    ? `${inbound.fromName} <${inbound.fromAddress}>`
    : inbound.fromAddress;

  const applied = await applyFactoryReplyToRequest({
    requestId: request.id,
    senderLabel,
    fromAddress: inbound.fromAddress,
    toAddress: inbound.toAddress,
    subject: inbound.subject,
    cleanBody: inbound.bodyText,
    matchedBy: "MANUAL",
    messageId: inbound.messageId,
    inReplyTo: inbound.inReplyTo,
    disposition: inbound.disposition,
    actorUserId: user.id,
    ip,
  });

  const updated = await db.inboundEmail.update({
    where: { id: inbound.id },
    data: {
      status: InboundEmailStatus.MATCHED,
      matchedBy: "MANUAL",
      requestId: request.id,
      assignedById: user.id,
      processedAt: new Date(),
    },
  });

  return { inboundEmail: updated, ...applied };
}

export async function ignoreInboundEmail(user: SessionUser, inboundId: string, ip?: string) {
  if (!canOperateRequest(user.role)) {
    throw new AppError("Sem permissão para descartar e-mails na triagem", 403);
  }

  const inbound = await db.inboundEmail.findUnique({ where: { id: inboundId } });
  if (!inbound) throw new AppError("E-mail inbound não encontrado", 404);
  if (inbound.status === InboundEmailStatus.MATCHED) {
    throw new AppError("Não é possível descartar um e-mail já vinculado", 400);
  }

  const updated = await db.inboundEmail.update({
    where: { id: inbound.id },
    data: {
      status: InboundEmailStatus.IGNORED,
      assignedById: user.id,
      processedAt: new Date(),
    },
  });

  await logAudit({
    userId: user.id,
    action: "INBOUND_EMAIL_IGNORED",
    entity: "InboundEmail",
    entityId: inbound.id,
    details: { fromAddress: inbound.fromAddress, subject: inbound.subject },
    ip,
  });

  return updated;
}

/**
 * Registro manual de retorno da fábrica (quando chega via telefone/WhatsApp/e-mail externo).
 */
export async function registerManualFactoryReply(
  user: SessionUser,
  requestId: string,
  input: ManualFactoryReplyInput,
  ip?: string
) {
  if (!canOperateRequest(user.role)) {
    throw new AppError("Sem permissão para registrar retorno da fábrica", 403);
  }

  const request = await db.request.findUnique({
    where: { id: requestId },
    include: { factory: true },
  });
  if (!request) throw new AppError("Solicitação não encontrada", 404);
  if (isTerminalStatus(request.status)) {
    throw new AppError("Não é possível registrar retorno em uma solicitação encerrada", 400);
  }

  const channelLabel: Record<ManualFactoryReplyInput["channel"], string> = {
    EMAIL_EXTERNO: "E-mail externo",
    TELEFONE: "Telefone",
    WHATSAPP: "WhatsApp",
    PORTAL_FABRICA: "Portal da fábrica",
  };

  const messageId = `<manual-reply-${request.id}-${Date.now()}@central.tbme.local>`;
  const senderLabel = `${input.sender} (${channelLabel[input.channel]})`;

  const applied = await applyFactoryReplyToRequest({
    requestId: request.id,
    senderLabel,
    fromAddress: request.factory.formalizationEmail,
    toAddress: user.email,
    subject: `Retorno manual (${channelLabel[input.channel]}) — ${request.protocol}`,
    cleanBody: input.message,
    matchedBy: `MANUAL_${input.channel}`,
    messageId,
    disposition: input.disposition,
    actorUserId: user.id,
    ip,
  });

  return applied;
}

/**
 * Marca retorno da fábrica como conferido pelo administrativo (limpa o badge de alerta).
 */
export async function acknowledgeFactoryReply(
  user: SessionUser,
  requestId: string,
  ip?: string
) {
  if (!canOperateRequest(user.role)) {
    throw new AppError("Sem permissão para confirmar conferência do retorno", 403);
  }

  const request = await db.request.findUnique({ where: { id: requestId } });
  if (!request) throw new AppError("Solicitação não encontrada", 404);

  const updated = await db.request.update({
    where: { id: requestId },
    data: { hasUnreadFactoryReply: false },
  });

  await logAudit({
    userId: user.id,
    action: "FACTORY_REPLY_ACKNOWLEDGED",
    entity: "Request",
    entityId: request.id,
    details: { protocol: request.protocol },
    ip,
  });

  return updated;
}

/**
 * Consulta segura de dados para a página pública /retorno/[token] (sem vazar dados internos).
 */
export async function getFactoryReplyTokenInfo(rawToken: string) {
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const tokenRecord = await db.factoryReplyToken.findUnique({
    where: { tokenHash },
    include: {
      request: {
        select: {
          id: true,
          protocol: true,
          title: true,
          description: true,
          clientName: true,
          orderNumber: true,
          status: true,
          dueAt: true,
          factory: { select: { name: true, formalizationEmail: true } },
          type: { select: { name: true } },
        },
      },
    },
  });

  if (!tokenRecord) {
    throw new AppError("Link de resposta inválido ou inexistente", 404);
  }

  if (tokenRecord.expiresAt < new Date()) {
    throw new AppError("Este link de resposta expirou. Responda diretamente ao e-mail da TBME.", 410);
  }

  return {
    tokenId: tokenRecord.id,
    factoryEmail: tokenRecord.factoryEmail,
    expiresAt: tokenRecord.expiresAt.toISOString(),
    usedAt: tokenRecord.usedAt?.toISOString() ?? null,
    isTerminal: isTerminalStatus(tokenRecord.request.status),
    request: {
      protocol: tokenRecord.request.protocol,
      title: tokenRecord.request.title,
      description: tokenRecord.request.description,
      clientName: tokenRecord.request.clientName,
      orderNumber: tokenRecord.request.orderNumber,
      status: tokenRecord.request.status,
      statusLabel: STATUS_LABELS[tokenRecord.request.status],
      factoryName: tokenRecord.request.factory.name,
      typeName: tokenRecord.request.type.name,
      dueAt: tokenRecord.request.dueAt.toISOString(),
    },
  };
}

/**
 * Processa envio do formulário público da fábrica via Link Rápido (/retorno/[token]).
 */
export async function submitFactoryReplyByToken(
  rawToken: string,
  input: PublicFactoryReplyInput,
  file?: { filename: string; contentType: string; buffer: Buffer } | null,
  ip?: string
) {
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const tokenRecord = await db.factoryReplyToken.findUnique({
    where: { tokenHash },
    include: {
      request: {
        include: {
          factory: { select: { name: true, formalizationEmail: true } },
        },
      },
    },
  });

  if (!tokenRecord) {
    throw new AppError("Link de resposta inválido", 404);
  }
  if (tokenRecord.expiresAt < new Date()) {
    throw new AppError("Este link de resposta expirou", 410);
  }
  if (isTerminalStatus(tokenRecord.request.status)) {
    throw new AppError("Esta solicitação já foi encerrada pela TBME", 400);
  }

  const fromAddress = input.senderEmail || tokenRecord.factoryEmail;
  const senderLabel = `${input.senderName} (${tokenRecord.request.factory.name} — Link Rápido)`;
  const messageId = `<portal-reply-${tokenRecord.request.protocol.toLowerCase()}-${Date.now()}@central.tbme.local>`;
  const now = new Date();

  const applied = await applyFactoryReplyToRequest({
    requestId: tokenRecord.requestId,
    senderLabel,
    fromAddress,
    toAddress: `respostas+${tokenRecord.request.protocol}@central.tbme.local`,
    subject: `Retorno via Link Rápido [${DISPOSITION_LABELS[input.disposition]}] — ${tokenRecord.request.protocol}`,
    cleanBody: input.message,
    matchedBy: "PORTAL_LINK",
    messageId,
    disposition: input.disposition,
    attachmentFiles: file ? [file] : [],
    ip,
  });

  await db.inboundEmail.create({
    data: {
      messageId,
      fromAddress,
      fromName: input.senderName,
      toAddress: `respostas+${tokenRecord.request.protocol}@central.tbme.local`,
      subject: `Retorno via Link Rápido — ${tokenRecord.request.protocol}`,
      bodyText: input.message,
      matchedBy: "PORTAL_LINK",
      status: InboundEmailStatus.MATCHED,
      disposition: input.disposition,
      attachmentsMeta:
        applied.savedAttachments.length > 0
          ? (applied.savedAttachments as Prisma.InputJsonValue)
          : undefined,
      requestId: tokenRecord.requestId,
      receivedAt: now,
      processedAt: now,
    },
  });

  await db.factoryReplyToken.update({
    where: { id: tokenRecord.id },
    data: { usedAt: now },
  });

  return applied;
}
