import {
  Prisma,
  RequestEventType,
  RequestOrigin,
  RequestStatus,
  UserRole,
} from "@prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/http";
import {
  SessionUser,
  canAccessRequest,
  canCreateRequest,
  canOperateRequest,
  canViewInternalComments,
} from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { dispatchNotification } from "@/lib/notifications";
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  buildStorageKey,
  getMaxAttachmentBytes,
  getStorage,
} from "@/lib/storage";
import {
  CreateRequestInput,
  ListRequestsQuery,
  TransitionStatusInput,
} from "./schemas";
import {
  OPEN_STATUSES,
  STATUS_LABELS,
  canTransitionStatus,
  isTerminalStatus,
} from "./state-machine";

/**
 * Resolve o SLA em horas corridas.
 * Regra de precedência:
 * 1. SlaRule específica para (requestTypeId, factoryId)
 * 2. SlaRule genérica para (requestTypeId, factoryId = null)
 * 3. RequestType.defaultSlaHours
 *
 * Premissa MVP: cálculo em horas corridas (SystemSetting "sla_mode" = "CORRIDAS").
 * Horas úteis fica documentado como extensão futura.
 */
export async function resolveSlaHours(
  requestTypeId: string,
  factoryId: string,
  tx: Prisma.TransactionClient | typeof db = db
): Promise<number> {
  const specific = await tx.slaRule.findFirst({
    where: { requestTypeId, factoryId },
    select: { slaHours: true },
  });
  if (specific) return specific.slaHours;

  const typeOnly = await tx.slaRule.findFirst({
    where: { requestTypeId, factoryId: null },
    select: { slaHours: true },
  });
  if (typeOnly) return typeOnly.slaHours;

  const reqType = await tx.requestType.findUnique({
    where: { id: requestTypeId },
    select: { defaultSlaHours: true, active: true },
  });
  if (!reqType) {
    throw new AppError("Tipo de solicitação não encontrado", 404);
  }
  return reqType.defaultSlaHours;
}

export async function generateNextProtocol(
  tx: Prisma.TransactionClient,
  now = new Date()
): Promise<string> {
  const year = now.getFullYear();
  const seq = await tx.protocolSequence.upsert({
    where: { year },
    update: { lastNumber: { increment: 1 } },
    create: { year, lastNumber: 1 },
  });
  return `TBME-${year}-${String(seq.lastNumber).padStart(6, "0")}`;
}

async function pickLeastLoadedAdmin(
  tx: Prisma.TransactionClient
): Promise<{ id: string; name: string; email: string } | null> {
  const autoSetting = await tx.systemSetting.findUnique({
    where: { key: "auto_assign_least_loaded" },
  });
  if (autoSetting?.value === "false") {
    return null;
  }

  const admins = await tx.user.findMany({
    where: { role: UserRole.ADMINISTRATIVO, active: true },
    select: { id: true, name: true, email: true },
    orderBy: { name: "asc" },
  });
  if (admins.length === 0) return null;

  const counts = await tx.request.groupBy({
    by: ["assigneeId"],
    where: {
      assigneeId: { in: admins.map((a) => a.id) },
      status: { in: OPEN_STATUSES },
    },
    _count: { _all: true },
  });

  const countMap = new Map<string, number>();
  for (const row of counts) {
    if (row.assigneeId) countMap.set(row.assigneeId, row._count._all);
  }

  let best = admins[0]!;
  let bestCount = countMap.get(best.id) ?? 0;
  for (const admin of admins.slice(1)) {
    const c = countMap.get(admin.id) ?? 0;
    if (c < bestCount) {
      best = admin;
      bestCount = c;
    }
  }
  return best;
}

export async function createRequest(
  user: SessionUser,
  input: CreateRequestInput,
  ip?: string
) {
  if (!canCreateRequest(user.role)) {
    throw new AppError("Seu perfil não tem permissão para abrir solicitações", 403);
  }

  let sellerId = user.id;
  let origin: RequestOrigin = input.origin ?? RequestOrigin.PORTAL;

  if (user.role === UserRole.VENDEDOR) {
    sellerId = user.id;
    origin = RequestOrigin.PORTAL;
  } else {
    if (!input.sellerId) {
      throw new AppError("Selecione o vendedor responsável pela solicitação", 400);
    }
    const seller = await db.user.findFirst({
      where: { id: input.sellerId, role: UserRole.VENDEDOR, active: true },
      select: { id: true },
    });
    if (!seller) {
      throw new AppError("Vendedor informado não encontrado ou inativo", 400);
    }
    sellerId = seller.id;
    origin = input.origin ?? RequestOrigin.ADMINISTRATIVO;
  }

  const [factory, reqType] = await Promise.all([
    db.factory.findFirst({ where: { id: input.factoryId, active: true } }),
    db.requestType.findFirst({ where: { id: input.typeId, active: true } }),
  ]);

  if (!factory) throw new AppError("Fábrica não encontrada ou inativa", 400);
  if (!reqType) throw new AppError("Tipo de solicitação não encontrado ou inativo", 400);

  const now = new Date();

  const created = await db.$transaction(async (tx) => {
    const slaHours = await resolveSlaHours(reqType.id, factory.id, tx);
    const dueAt = new Date(now.getTime() + slaHours * 60 * 60 * 1000);
    const protocol = await generateNextProtocol(tx, now);
    const autoAssignee = await pickLeastLoadedAdmin(tx);

    const request = await tx.request.create({
      data: {
        protocol,
        typeId: reqType.id,
        factoryId: factory.id,
        sellerId,
        createdById: user.id,
        assigneeId: autoAssignee?.id ?? null,
        clientName: input.clientName,
        orderNumber: input.orderNumber || null,
        title: input.title,
        description: input.description,
        priority: input.priority,
        status: RequestStatus.NOVA,
        origin,
        dueAt,
      },
      include: {
        factory: { select: { id: true, name: true } },
        type: { select: { id: true, name: true } },
        seller: { select: { id: true, name: true, email: true } },
        assignee: { select: { id: true, name: true, email: true } },
      },
    });

    await tx.requestEvent.create({
      data: {
        requestId: request.id,
        authorId: user.id,
        type: RequestEventType.CRIADA,
        afterData: {
          protocol: request.protocol,
          status: request.status,
          slaHours,
          dueAt: request.dueAt.toISOString(),
        },
        comment:
          user.id !== sellerId
            ? `Solicitação aberta por ${user.name} em nome de ${request.seller.name}.`
            : "Solicitação aberta pelo vendedor.",
      },
    });

    if (autoAssignee) {
      await tx.requestEvent.create({
        data: {
          requestId: request.id,
          authorId: null,
          type: RequestEventType.RESPONSAVEL_ALTERADO,
          afterData: { assigneeId: autoAssignee.id, assigneeName: autoAssignee.name },
          comment: `Atribuição automática (menor fila ativa): ${autoAssignee.name}.`,
          isInternal: true,
        },
      });
    }

    return request;
  });

  // Notifica administrativos ativos
  const admins = await db.user.findMany({
    where: { role: UserRole.ADMINISTRATIVO, active: true },
    select: { id: true, email: true },
  });

  for (const admin of admins) {
    if (admin.id === user.id) continue;
    await dispatchNotification({
      userId: admin.id,
      userEmail: admin.email,
      requestId: created.id,
      type: "NOVA_SOLICITACAO",
      title: `Nova solicitação ${created.protocol}`,
      message: `${created.seller.name} abriu "${created.title}" para ${created.factory.name} (Cliente: ${created.clientName}).`,
      channels: ["INTERNAL"],
    });
  }

  await logAudit({
    userId: user.id,
    action: "REQUEST_CREATED",
    entity: "Request",
    entityId: created.id,
    details: {
      protocol: created.protocol,
      factoryId: created.factoryId,
      sellerId: created.sellerId,
      dueAt: created.dueAt.toISOString(),
    },
    ip,
  });

  return created;
}

export async function listRequests(user: SessionUser, query: ListRequestsQuery) {
  const where: Prisma.RequestWhereInput = {};
  const now = new Date();
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  // Isolamento estrito de vendedor
  if (user.role === UserRole.VENDEDOR) {
    where.sellerId = user.id;
  } else if (query.sellerId) {
    where.sellerId = query.sellerId;
  }

  if (query.status) where.status = query.status;
  if (query.factoryId) where.factoryId = query.factoryId;
  if (query.assigneeId) where.assigneeId = query.assigneeId;
  if (query.priority) where.priority = query.priority;

  if (query.quickView) {
    switch (query.quickView) {
      case "minhas":
        if (user.role === UserRole.VENDEDOR) {
          where.sellerId = user.id;
        } else {
          where.assigneeId = user.id;
          where.status = { in: OPEN_STATUSES };
        }
        break;
      case "sem_responsavel":
        where.assigneeId = null;
        where.status = { in: OPEN_STATUSES };
        break;
      case "vencidas":
        where.status = { in: OPEN_STATUSES };
        where.dueAt = { lt: now };
        break;
      case "vencendo_hoje":
        where.status = { in: OPEN_STATUSES };
        where.dueAt = { gte: now, lte: endOfToday };
        break;
      case "aguardando_fabrica":
        where.status = { in: [RequestStatus.FORMALIZADA_FABRICA, RequestStatus.AGUARDANDO_FABRICA] };
        break;
      case "retorno_fabrica":
        where.OR = [
          { status: RequestStatus.RETORNO_FABRICA },
          { hasUnreadFactoryReply: true, status: { in: OPEN_STATUSES } },
        ];
        break;
      case "aguardando_vendedor":
        where.status = RequestStatus.AGUARDANDO_VENDEDOR;
        break;
      default:
        break;
    }
  }

  if (query.q && query.q.length > 0) {
    const searchOr: Prisma.RequestWhereInput[] = [
      { protocol: { contains: query.q, mode: "insensitive" } },
      { clientName: { contains: query.q, mode: "insensitive" } },
      { orderNumber: { contains: query.q, mode: "insensitive" } },
      { title: { contains: query.q, mode: "insensitive" } },
    ];
    if (where.OR) {
      where.AND = [{ OR: where.OR }, { OR: searchOr }];
      delete where.OR;
    } else {
      where.OR = searchOr;
    }
  }

  const orderBy: Prisma.RequestOrderByWithRelationInput[] =
    query.sortBy === "dueAt"
      ? [{ dueAt: query.sortDir }, { createdAt: "desc" }]
      : query.sortBy === "priority"
        ? [{ priority: query.sortDir }, { createdAt: "desc" }]
        : [{ createdAt: query.sortDir }, { protocol: query.sortDir }];

  const skip = (query.page - 1) * query.pageSize;

  const [items, total] = await Promise.all([
    db.request.findMany({
      where,
      orderBy,
      skip,
      take: query.pageSize,
      include: {
        factory: { select: { id: true, name: true } },
        type: { select: { id: true, name: true } },
        seller: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true } },
        _count: { select: { attachments: true, events: true } },
      },
    }),
    db.request.count({ where }),
  ]);

  return {
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export async function getRequestDetail(user: SessionUser, idOrProtocol: string) {
  const request = await db.request.findFirst({
    where: {
      OR: [{ id: idOrProtocol }, { protocol: idOrProtocol }],
    },
    include: {
      factory: true,
      type: true,
      seller: { select: { id: true, name: true, email: true } },
      createdBy: { select: { id: true, name: true, email: true } },
      assignee: { select: { id: true, name: true, email: true } },
      attachments: {
        orderBy: { createdAt: "desc" },
        include: { author: { select: { id: true, name: true } } },
      },
      events: {
        where: canViewInternalComments(user.role) ? undefined : { isInternal: false },
        orderBy: { createdAt: "asc" },
        include: { author: { select: { id: true, name: true, role: true } } },
      },
      emailLogs: canViewInternalComments(user.role)
        ? { orderBy: { createdAt: "desc" }, take: 20 }
        : false,
    },
  });

  if (!request) {
    throw new AppError("Solicitação não encontrada", 404);
  }

  if (!canAccessRequest(user, request)) {
    throw new AppError("Solicitação não encontrada", 404);
  }

  return request;
}

export async function transitionRequestStatus(
  user: SessionUser,
  requestId: string,
  input: TransitionStatusInput,
  ip?: string
) {
  if (!canOperateRequest(user.role)) {
    throw new AppError("Apenas o administrativo ou a gestão podem alterar o status", 403);
  }

  const existing = await db.request.findUnique({
    where: { id: requestId },
    include: { seller: { select: { id: true, email: true, name: true } } },
  });
  if (!existing) throw new AppError("Solicitação não encontrada", 404);

  if (!canTransitionStatus(existing.status, input.status)) {
    throw new AppError(
      `Transição inválida de "${STATUS_LABELS[existing.status]}" para "${STATUS_LABELS[input.status]}"`,
      400,
      "INVALID_STATUS_TRANSITION"
    );
  }

  const now = new Date();
  const updateData: Prisma.RequestUpdateInput = {
    status: input.status,
  };

  if (existing.status === RequestStatus.RETORNO_FABRICA && input.status !== RequestStatus.RETORNO_FABRICA) {
    updateData.hasUnreadFactoryReply = false;
  }

  if (input.status === RequestStatus.CONCLUIDA) {
    updateData.completedAt = now;
    updateData.hasUnreadFactoryReply = false;
  } else if (input.status === RequestStatus.CANCELADA) {
    updateData.canceledAt = now;
    updateData.cancelReason = input.cancelReason;
    updateData.hasUnreadFactoryReply = false;
  } else if (input.status === RequestStatus.RECUSADA_FABRICA) {
    updateData.refusalReason = input.refusalReason;
    updateData.hasUnreadFactoryReply = false;
  }

  const updated = await db.$transaction(async (tx) => {
    const req = await tx.request.update({
      where: { id: requestId },
      data: updateData,
    });

    await tx.requestEvent.create({
      data: {
        requestId,
        authorId: user.id,
        type: RequestEventType.STATUS_ALTERADO,
        beforeData: { status: existing.status },
        afterData: {
          status: input.status,
          ...(input.cancelReason ? { cancelReason: input.cancelReason } : {}),
          ...(input.refusalReason ? { refusalReason: input.refusalReason } : {}),
        },
        comment:
          input.comment ||
          input.cancelReason ||
          input.refusalReason ||
          `Status alterado para ${STATUS_LABELS[input.status]}.`,
        isInternal: false,
      },
    });

    return req;
  });

  // Notifica o vendedor
  await dispatchNotification({
    userId: existing.seller.id,
    userEmail: existing.seller.email,
    requestId: existing.id,
    type: "STATUS_ALTERADO",
    title: `${existing.protocol}: ${STATUS_LABELS[input.status]}`,
    message: `Sua solicitação "${existing.title}" mudou para "${STATUS_LABELS[input.status]}".`,
    channels: ["INTERNAL"],
  });

  await logAudit({
    userId: user.id,
    action: "REQUEST_STATUS_CHANGED",
    entity: "Request",
    entityId: existing.id,
    details: {
      protocol: existing.protocol,
      from: existing.status,
      to: input.status,
      cancelReason: input.cancelReason,
      refusalReason: input.refusalReason,
    },
    ip,
  });

  return updated;
}

export async function assignRequest(
  user: SessionUser,
  requestId: string,
  assigneeId: string | null,
  ip?: string
) {
  if (!canOperateRequest(user.role)) {
    throw new AppError("Sem permissão para atribuir responsável", 403);
  }

  const existing = await db.request.findUnique({
    where: { id: requestId },
    include: { assignee: { select: { id: true, name: true } } },
  });
  if (!existing) throw new AppError("Solicitação não encontrada", 404);

  let targetAssignee: { id: string; name: string; email: string } | null = null;
  if (assigneeId) {
    targetAssignee = await db.user.findFirst({
      where: {
        id: assigneeId,
        active: true,
        role: { in: [UserRole.ADMINISTRATIVO, UserRole.ADMIN_GESTAO] },
      },
      select: { id: true, name: true, email: true },
    });
    if (!targetAssignee) {
      throw new AppError("Responsável inválido ou inativo", 400);
    }
  }

  const updated = await db.$transaction(async (tx) => {
    const req = await tx.request.update({
      where: { id: requestId },
      data: { assigneeId: targetAssignee?.id ?? null },
    });

    await tx.requestEvent.create({
      data: {
        requestId,
        authorId: user.id,
        type: RequestEventType.RESPONSAVEL_ALTERADO,
        beforeData: {
          assigneeId: existing.assigneeId,
          assigneeName: existing.assignee?.name ?? null,
        },
        afterData: {
          assigneeId: targetAssignee?.id ?? null,
          assigneeName: targetAssignee?.name ?? null,
        },
        comment: targetAssignee
          ? `Responsável alterado para ${targetAssignee.name}.`
          : "Responsável removido (retornou para triagem).",
        isInternal: true,
      },
    });

    return req;
  });

  if (targetAssignee && targetAssignee.id !== user.id) {
    await dispatchNotification({
      userId: targetAssignee.id,
      userEmail: targetAssignee.email,
      requestId: existing.id,
      type: "RESPONSAVEL_ATRIBUIDO",
      title: `Solicitação atribuída: ${existing.protocol}`,
      message: `${user.name} atribuiu a solicitação "${existing.title}" a você.`,
      channels: ["INTERNAL"],
    });
  }

  await logAudit({
    userId: user.id,
    action: "REQUEST_ASSIGNED",
    entity: "Request",
    entityId: existing.id,
    details: {
      protocol: existing.protocol,
      fromAssigneeId: existing.assigneeId,
      toAssigneeId: targetAssignee?.id ?? null,
    },
    ip,
  });

  return updated;
}

export async function adjustRequestDueDate(
  user: SessionUser,
  requestId: string,
  dueAtIso: string,
  reason: string,
  ip?: string
) {
  if (!canOperateRequest(user.role)) {
    throw new AppError("Sem permissão para alterar prazo", 403);
  }

  const existing = await db.request.findUnique({ where: { id: requestId } });
  if (!existing) throw new AppError("Solicitação não encontrada", 404);
  if (isTerminalStatus(existing.status)) {
    throw new AppError("Não é possível ajustar o prazo de uma solicitação encerrada", 400);
  }

  const newDueAt = new Date(dueAtIso);
  if (Number.isNaN(newDueAt.getTime())) {
    throw new AppError("Data de prazo inválida", 400);
  }

  const updated = await db.$transaction(async (tx) => {
    const req = await tx.request.update({
      where: { id: requestId },
      data: { dueAt: newDueAt },
    });

    await tx.requestEvent.create({
      data: {
        requestId,
        authorId: user.id,
        type: RequestEventType.PRAZO_ALTERADO,
        beforeData: { dueAt: existing.dueAt.toISOString() },
        afterData: { dueAt: newDueAt.toISOString() },
        comment: reason,
        isInternal: false,
      },
    });

    return req;
  });

  await logAudit({
    userId: user.id,
    action: "REQUEST_DUE_DATE_ADJUSTED",
    entity: "Request",
    entityId: existing.id,
    details: {
      protocol: existing.protocol,
      fromDueAt: existing.dueAt.toISOString(),
      toDueAt: newDueAt.toISOString(),
      reason,
    },
    ip,
  });

  return updated;
}

export async function addRequestComment(
  user: SessionUser,
  requestId: string,
  comment: string,
  requestedInternal: boolean,
  ip?: string
) {
  if (user.role === UserRole.LEITURA) {
    throw new AppError("Perfil de leitura não pode adicionar comentários", 403);
  }

  const existing = await db.request.findUnique({
    where: { id: requestId },
    include: {
      seller: { select: { id: true, email: true } },
      assignee: { select: { id: true, email: true } },
    },
  });
  if (!existing) throw new AppError("Solicitação não encontrada", 404);
  if (!canAccessRequest(user, existing)) {
    throw new AppError("Solicitação não encontrada", 404);
  }

  const isInternal = canViewInternalComments(user.role) ? requestedInternal : false;

  const event = await db.requestEvent.create({
    data: {
      requestId,
      authorId: user.id,
      type: RequestEventType.COMENTARIO,
      comment,
      isInternal,
    },
    include: { author: { select: { id: true, name: true, role: true } } },
  });

  // Notifica contraparte se comentário não for interno
  if (!isInternal) {
    if (user.role === UserRole.VENDEDOR) {
      const recipients = existing.assignee
        ? [existing.assignee]
        : await db.user.findMany({
            where: { role: UserRole.ADMINISTRATIVO, active: true },
            select: { id: true, email: true },
          });

      for (const recipient of recipients) {
        await dispatchNotification({
          userId: recipient.id,
          userEmail: recipient.email,
          requestId: existing.id,
          type: "COMENTARIO_VENDEDOR",
          title: `Novo comentário em ${existing.protocol}`,
          message: `${user.name} comentou: "${comment.slice(0, 140)}"`,
          channels: ["INTERNAL"],
        });
      }
    } else {
      await dispatchNotification({
        userId: existing.seller.id,
        userEmail: existing.seller.email,
        requestId: existing.id,
        type: "COMENTARIO_EQUIPE",
        title: `Atualização em ${existing.protocol}`,
        message: `${user.name} comentou: "${comment.slice(0, 140)}"`,
        channels: ["INTERNAL"],
      });
    }
  }

  await logAudit({
    userId: user.id,
    action: "REQUEST_COMMENT_ADDED",
    entity: "Request",
    entityId: existing.id,
    details: { protocol: existing.protocol, isInternal },
    ip,
  });

  return event;
}

export async function addRequestAttachment(
  user: SessionUser,
  requestId: string,
  file: { name: string; type: string; size: number; buffer: Buffer },
  ip?: string
) {
  if (user.role === UserRole.LEITURA) {
    throw new AppError("Perfil de leitura não pode enviar anexos", 403);
  }

  const existing = await db.request.findUnique({ where: { id: requestId } });
  if (!existing) throw new AppError("Solicitação não encontrada", 404);
  if (!canAccessRequest(user, existing)) {
    throw new AppError("Solicitação não encontrada", 404);
  }

  const maxBytes = getMaxAttachmentBytes();
  if (file.size <= 0 || file.size > maxBytes) {
    throw new AppError(
      `Arquivo inválido ou acima do limite permitido (${Math.round(maxBytes / (1024 * 1024))} MB)`,
      400
    );
  }

  if (!ALLOWED_ATTACHMENT_MIME_TYPES.has(file.type)) {
    throw new AppError(
      "Tipo de arquivo não permitido. Envie PDF, imagem (JPG/PNG/WEBP), TXT, CSV ou Excel.",
      400
    );
  }

  const storageKey = buildStorageKey(existing.id, file.name);
  await getStorage().putObject({
    key: storageKey,
    body: file.buffer,
    contentType: file.type,
  });

  const attachment = await db.$transaction(async (tx) => {
    const att = await tx.attachment.create({
      data: {
        requestId: existing.id,
        originalName: file.name,
        mimeType: file.type,
        size: file.size,
        storageKey,
        authorId: user.id,
      },
      include: { author: { select: { id: true, name: true } } },
    });

    await tx.requestEvent.create({
      data: {
        requestId: existing.id,
        authorId: user.id,
        type: RequestEventType.ANEXO_ADICIONADO,
        afterData: { attachmentId: att.id, originalName: att.originalName, size: att.size },
        comment: `Anexo adicionado: ${att.originalName}`,
        isInternal: false,
      },
    });

    return att;
  });

  await logAudit({
    userId: user.id,
    action: "REQUEST_ATTACHMENT_UPLOADED",
    entity: "Attachment",
    entityId: attachment.id,
    details: { requestId: existing.id, protocol: existing.protocol, originalName: file.name },
    ip,
  });

  return attachment;
}
