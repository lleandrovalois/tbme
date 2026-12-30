import {
  FactoryReplyDisposition,
  RequestEventType,
  RequestPriority,
  RequestStatus,
} from "@prisma/client";

export const ALLOWED_TRANSITIONS: Record<RequestStatus, RequestStatus[]> = {
  NOVA: [RequestStatus.EM_TRIAGEM, RequestStatus.CANCELADA],
  EM_TRIAGEM: [
    RequestStatus.AGUARDANDO_VENDEDOR,
    RequestStatus.FORMALIZADA_FABRICA,
    RequestStatus.CANCELADA,
  ],
  AGUARDANDO_VENDEDOR: [
    RequestStatus.EM_TRIAGEM,
    RequestStatus.FORMALIZADA_FABRICA,
    RequestStatus.CANCELADA,
  ],
  FORMALIZADA_FABRICA: [
    RequestStatus.AGUARDANDO_FABRICA,
    RequestStatus.RETORNO_FABRICA,
    RequestStatus.CONCLUIDA,
    RequestStatus.RECUSADA_FABRICA,
    RequestStatus.CANCELADA,
  ],
  AGUARDANDO_FABRICA: [
    RequestStatus.RETORNO_FABRICA,
    RequestStatus.EM_TRIAGEM,
    RequestStatus.CONCLUIDA,
    RequestStatus.RECUSADA_FABRICA,
    RequestStatus.CANCELADA,
  ],
  RETORNO_FABRICA: [
    RequestStatus.EM_TRIAGEM,
    RequestStatus.AGUARDANDO_VENDEDOR,
    RequestStatus.AGUARDANDO_FABRICA,
    RequestStatus.CONCLUIDA,
    RequestStatus.RECUSADA_FABRICA,
    RequestStatus.CANCELADA,
  ],
  CONCLUIDA: [],
  CANCELADA: [],
  RECUSADA_FABRICA: [],
};

export const TERMINAL_STATUSES: RequestStatus[] = [
  RequestStatus.CONCLUIDA,
  RequestStatus.CANCELADA,
  RequestStatus.RECUSADA_FABRICA,
];

export const OPEN_STATUSES: RequestStatus[] = [
  RequestStatus.NOVA,
  RequestStatus.EM_TRIAGEM,
  RequestStatus.AGUARDANDO_VENDEDOR,
  RequestStatus.FORMALIZADA_FABRICA,
  RequestStatus.AGUARDANDO_FABRICA,
  RequestStatus.RETORNO_FABRICA,
];

export function canTransitionStatus(from: RequestStatus, to: RequestStatus): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isTerminalStatus(status: RequestStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

export const STATUS_LABELS: Record<RequestStatus, string> = {
  NOVA: "Nova",
  EM_TRIAGEM: "Em triagem",
  AGUARDANDO_VENDEDOR: "Aguardando vendedor",
  FORMALIZADA_FABRICA: "Formalizada à fábrica",
  AGUARDANDO_FABRICA: "Aguardando fábrica",
  RETORNO_FABRICA: "Retorno da fábrica",
  CONCLUIDA: "Concluída",
  CANCELADA: "Cancelada",
  RECUSADA_FABRICA: "Recusada pela fábrica",
};

export const SELLER_STATUS_LABELS: Record<RequestStatus, string> = {
  NOVA: "Recebida pela equipe",
  EM_TRIAGEM: "Em análise pelo administrativo",
  AGUARDANDO_VENDEDOR: "Precisa da sua resposta",
  FORMALIZADA_FABRICA: "Enviada para a fábrica",
  AGUARDANDO_FABRICA: "Aguardando resposta da fábrica",
  RETORNO_FABRICA: "Fábrica respondeu (em conferência)",
  CONCLUIDA: "Concluída",
  CANCELADA: "Cancelada",
  RECUSADA_FABRICA: "Não aprovada pela fábrica",
};

export const STATUS_BADGE_VARIANT: Record<
  RequestStatus,
  "info" | "warning" | "purple" | "success" | "danger" | "neutral" | "teal"
> = {
  NOVA: "info",
  EM_TRIAGEM: "purple",
  AGUARDANDO_VENDEDOR: "warning",
  FORMALIZADA_FABRICA: "info",
  AGUARDANDO_FABRICA: "warning",
  RETORNO_FABRICA: "teal",
  CONCLUIDA: "success",
  CANCELADA: "neutral",
  RECUSADA_FABRICA: "danger",
};

export const PRIORITY_LABELS: Record<RequestPriority, string> = {
  BAIXA: "Baixa",
  NORMAL: "Normal",
  ALTA: "Alta",
  URGENTE: "Urgente",
};

export const PRIORITY_BADGE_VARIANT: Record<
  RequestPriority,
  "neutral" | "info" | "warning" | "danger"
> = {
  BAIXA: "neutral",
  NORMAL: "info",
  ALTA: "warning",
  URGENTE: "danger",
};

export const EVENT_TYPE_LABELS: Record<RequestEventType, string> = {
  CRIADA: "Solicitação aberta",
  STATUS_ALTERADO: "Status alterado",
  RESPONSAVEL_ALTERADO: "Responsável alterado",
  PRAZO_ALTERADO: "Prazo ajustado",
  COMENTARIO: "Comentário",
  ANEXO_ADICIONADO: "Anexo adicionado",
  EMAIL_ENVIADO: "E-mail enviado",
  ALERTA_DISPARADO: "Alerta de SLA",
  COBRANCA_ENVIADA: "Cobrança enviada",
  RETORNO_FABRICA: "Retorno da fábrica",
};

export const DISPOSITION_LABELS: Record<FactoryReplyDisposition, string> = {
  APROVADO: "Aprovado pela fábrica",
  APROVADO_COM_RESSALVA: "Aprovado com ressalva",
  PRECISA_AJUSTE: "Precisa de ajuste / informação",
  RECUSADO: "Recusado pela fábrica",
  INFORMATIVO: "Atualização informativa",
};
