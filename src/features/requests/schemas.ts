import {
  FactoryReplyDisposition,
  RequestOrigin,
  RequestPriority,
  RequestStatus,
} from "@prisma/client";
import { z } from "zod";

export const createRequestSchema = z.object({
  typeId: z.string().min(1, "Selecione o tipo de solicitação"),
  factoryId: z.string().min(1, "Selecione a fábrica"),
  sellerId: z.string().optional(),
  clientName: z.string().trim().min(2, "Informe o nome do cliente").max(160),
  orderNumber: z.string().trim().max(60).optional().or(z.literal("")),
  title: z.string().trim().min(3, "Informe um título resumido").max(160),
  description: z.string().trim().min(5, "Descreva os detalhes da alteração").max(5000),
  priority: z.nativeEnum(RequestPriority).default(RequestPriority.NORMAL),
  origin: z.nativeEnum(RequestOrigin).optional(),
});

export type CreateRequestInput = z.infer<typeof createRequestSchema>;

export const transitionStatusSchema = z
  .object({
    status: z.nativeEnum(RequestStatus),
    comment: z.string().trim().max(2000).optional(),
    cancelReason: z.string().trim().max(1000).optional(),
    refusalReason: z.string().trim().max(1000).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.status === RequestStatus.CANCELADA && (!data.cancelReason || data.cancelReason.length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cancelReason"],
        message: "Informe o motivo do cancelamento (mínimo 3 caracteres)",
      });
    }
    if (
      data.status === RequestStatus.RECUSADA_FABRICA &&
      (!data.refusalReason || data.refusalReason.length < 3)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["refusalReason"],
        message: "Informe o motivo da recusa da fábrica (mínimo 3 caracteres)",
      });
    }
  });

export type TransitionStatusInput = z.infer<typeof transitionStatusSchema>;

export const assignRequestSchema = z.object({
  assigneeId: z.string().nullable(),
});

export const adjustDueDateSchema = z.object({
  dueAt: z.string().datetime({ message: "Data/hora inválida" }),
  reason: z.string().trim().min(5, "Informe a justificativa do ajuste de prazo").max(1000),
});

export const createCommentSchema = z.object({
  comment: z.string().trim().min(1, "Escreva um comentário").max(3000),
  isInternal: z.boolean().default(false),
});

export const listRequestsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().optional(),
  status: z.nativeEnum(RequestStatus).optional(),
  factoryId: z.string().optional(),
  sellerId: z.string().optional(),
  assigneeId: z.string().optional(),
  priority: z.nativeEnum(RequestPriority).optional(),
  quickView: z
    .enum([
      "todas",
      "minhas",
      "sem_responsavel",
      "vencidas",
      "vencendo_hoje",
      "aguardando_fabrica",
      "retorno_fabrica",
      "aguardando_vendedor",
    ])
    .optional(),
  sortBy: z.enum(["dueAt", "createdAt", "priority"]).default("createdAt"),
  sortDir: z.enum(["asc", "desc"]).default("desc"),
});

export type ListRequestsQuery = z.infer<typeof listRequestsQuerySchema>;

export const manualFactoryReplySchema = z.object({
  sender: z.string().trim().min(2, "Informe quem respondeu na fábrica").max(160),
  channel: z.enum(["EMAIL_EXTERNO", "TELEFONE", "WHATSAPP", "PORTAL_FABRICA"]).default("EMAIL_EXTERNO"),
  disposition: z.nativeEnum(FactoryReplyDisposition).default(FactoryReplyDisposition.INFORMATIVO),
  message: z.string().trim().min(3, "Descreva o retorno recebido da fábrica").max(5000),
});

export type ManualFactoryReplyInput = z.infer<typeof manualFactoryReplySchema>;
