"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  EmailDirection,
  EmailStatus,
  FactoryReplyDisposition,
  RequestEventType,
  RequestPriority,
  RequestStatus,
  UserRole,
} from "@prisma/client";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  Lock,
  Mail,
  MailCheck,
  MessageSquare,
  Paperclip,
  Reply,
  Send,
  Upload,
  UserCheck,
} from "lucide-react";
import {
  SessionUser,
  canOperateRequest,
  canViewInternalComments,
  isReadOnly,
  isSeller,
} from "@/lib/rbac";
import { cn, formatBytes, formatCountdown, formatDateTimeBR } from "@/lib/utils";
import {
  ALLOWED_TRANSITIONS,
  DISPOSITION_LABELS,
  EVENT_TYPE_LABELS,
  PRIORITY_BADGE_VARIANT,
  PRIORITY_LABELS,
  SELLER_STATUS_LABELS,
  STATUS_BADGE_VARIANT,
  STATUS_LABELS,
  isTerminalStatus,
} from "@/features/requests/state-machine";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

interface RequestDetailData {
  id: string;
  protocol: string;
  title: string;
  description: string;
  clientName: string;
  orderNumber: string | null;
  status: RequestStatus;
  priority: RequestPriority;
  origin: string;
  dueAt: string;
  lastFormalizedAt: string | null;
  lastFactoryReplyAt: string | null;
  hasUnreadFactoryReply: boolean;
  factoryReplyCount: number;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  canceledAt: string | null;
  cancelReason: string | null;
  refusalReason: string | null;
  factory: { id: string; name: string; formalizationEmail: string; contactName: string | null };
  type: { id: string; name: string; defaultSlaHours: number };
  seller: { id: string; name: string; email: string };
  createdBy: { id: string; name: string; email: string };
  assignee: { id: string; name: string; email: string } | null;
  attachments: {
    id: string;
    originalName: string;
    mimeType: string;
    size: number;
    externalSender: string | null;
    createdAt: string;
    author: { id: string; name: string } | null;
  }[];
  events: {
    id: string;
    type: RequestEventType;
    comment: string | null;
    isInternal: boolean;
    createdAt: string;
    author: { id: string; name: string; role: UserRole } | null;
  }[];
  emailLogs: {
    id: string;
    direction: EmailDirection;
    fromAddress: string | null;
    to: string;
    replyTo: string | null;
    subject: string;
    status: EmailStatus;
    createdAt: string;
  }[];
}

interface EmailTemplateOption {
  id: string;
  key: string;
  name: string;
  subject: string;
  body: string;
}

interface RequestDetailViewProps {
  user: SessionUser;
  request: RequestDetailData;
  assignees: { id: string; name: string }[];
  emailTemplates: EmailTemplateOption[];
}

function interpolateClient(template: string, req: RequestDetailData): string {
  const vars: Record<string, string> = {
    protocolo: req.protocol,
    fabrica: req.factory.name,
    vendedor: req.seller.name,
    cliente: req.clientName,
    pedido: req.orderNumber || "Não informado",
    tipo: req.type.name,
    titulo: req.title,
    descricao: req.description,
  };
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k: string) => vars[k] ?? "—");
}

export function RequestDetailView({
  user,
  request,
  assignees,
  emailTemplates,
}: RequestDetailViewProps) {
  const router = useRouter();
  const sellerView = isSeller(user.role);
  const canOperate = canOperateRequest(user.role);
  const canInternal = canViewInternalComments(user.role);
  const readOnly = isReadOnly(user.role);
  const terminal = isTerminalStatus(request.status);
  const nextStatuses = ALLOWED_TRANSITIONS[request.status] ?? [];

  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Status transition state
  const [targetStatus, setTargetStatus] = useState<RequestStatus | "">("");
  const [statusComment, setStatusComment] = useState("");
  const [reasonText, setReasonText] = useState("");

  // Assign state
  const [selectedAssignee, setSelectedAssignee] = useState(request.assignee?.id ?? "");

  // Due date state
  const [dueDialogOpen, setDueDialogOpen] = useState(false);
  const [newDueAt, setNewDueAt] = useState(
    new Date(request.dueAt).toISOString().slice(0, 16)
  );
  const [dueReason, setDueReason] = useState("");

  // Comment state
  const [commentText, setCommentText] = useState("");
  const [isInternalComment, setIsInternalComment] = useState(false);

  // Formalization dialog state
  const defaultTemplate =
    emailTemplates.find((t) => t.key === "FORMALIZACAO_FABRICA") ?? emailTemplates[0];
  const [formalizeOpen, setFormalizeOpen] = useState(false);
  const [lastQuickReplyUrl, setLastQuickReplyUrl] = useState<string | null>(null);
  const [lastReplyTo, setLastReplyTo] = useState<string | null>(null);

  // Manual factory reply dialog state
  const [factoryReplyOpen, setFactoryReplyOpen] = useState(false);
  const [replySender, setReplySender] = useState(
    request.factory.contactName || `Atendimento ${request.factory.name}`
  );
  const [replyChannel, setReplyChannel] = useState<
    "EMAIL_EXTERNO" | "TELEFONE" | "WHATSAPP" | "PORTAL_FABRICA"
  >("EMAIL_EXTERNO");
  const [replyDisposition, setReplyDisposition] = useState<FactoryReplyDisposition>(
    FactoryReplyDisposition.APROVADO
  );
  const [replyMessage, setReplyMessage] = useState("");
  const [selectedTemplateKey, setSelectedTemplateKey] = useState(defaultTemplate?.key ?? "");
  const [emailTo, setEmailTo] = useState(request.factory.formalizationEmail);
  const [emailSubject, setEmailSubject] = useState(
    defaultTemplate ? interpolateClient(defaultTemplate.subject, request) : `[TBME] ${request.protocol}`
  );
  const [emailBody, setEmailBody] = useState(
    defaultTemplate ? interpolateClient(defaultTemplate.body, request) : request.description
  );
  const [selectedAttachmentIds, setSelectedAttachmentIds] = useState<string[]>(
    request.attachments.map((a) => a.id)
  );
  const [formalizeNextStatus, setFormalizeNextStatus] = useState<
    "FORMALIZADA_FABRICA" | "AGUARDANDO_FABRICA"
  >("AGUARDANDO_FABRICA");

  function handleTemplateChange(key: string) {
    setSelectedTemplateKey(key);
    const tpl = emailTemplates.find((t) => t.key === key);
    if (tpl) {
      setEmailSubject(interpolateClient(tpl.subject, request));
      setEmailBody(interpolateClient(tpl.body, request));
    }
  }

  async function handleStatusSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!targetStatus) return;
    setBusy("status");
    setFeedback(null);
    try {
      const payload: Record<string, string | undefined> = {
        status: targetStatus,
        comment: statusComment.trim() || undefined,
      };
      if (targetStatus === RequestStatus.CANCELADA) payload.cancelReason = reasonText.trim();
      if (targetStatus === RequestStatus.RECUSADA_FABRICA) payload.refusalReason = reasonText.trim();

      const res = await fetch(`/api/requests/${request.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "Erro ao alterar status." });
        return;
      }
      setTargetStatus("");
      setStatusComment("");
      setReasonText("");
      setFeedback({ type: "ok", text: "Status atualizado com sucesso." });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleAssignSubmit() {
    setBusy("assign");
    setFeedback(null);
    try {
      const res = await fetch(`/api/requests/${request.id}/assign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assigneeId: selectedAssignee || null }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "Erro ao atribuir responsável." });
        return;
      }
      setFeedback({ type: "ok", text: "Responsável atualizado." });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleDueDateSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy("due");
    setFeedback(null);
    try {
      const res = await fetch(`/api/requests/${request.id}/due-date`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dueAt: new Date(newDueAt).toISOString(),
          reason: dueReason.trim(),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "Erro ao ajustar prazo." });
        return;
      }
      setDueDialogOpen(false);
      setDueReason("");
      setFeedback({ type: "ok", text: "Prazo ajustado com justificativa registrada." });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleCommentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!commentText.trim()) return;
    setBusy("comment");
    setFeedback(null);
    try {
      const res = await fetch(`/api/requests/${request.id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          comment: commentText.trim(),
          isInternal: canInternal ? isInternalComment : false,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "Erro ao registrar comentário." });
        return;
      }
      setCommentText("");
      setIsInternalComment(false);
      setFeedback({ type: "ok", text: "Comentário registrado na linha do tempo." });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy("upload");
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/requests/${request.id}/attachments`, {
        method: "POST",
        body: fd,
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "Falha ao enviar anexo." });
        return;
      }
      setFeedback({ type: "ok", text: `Anexo "${file.name}" enviado.` });
      router.refresh();
    } finally {
      e.target.value = "";
      setBusy(null);
    }
  }

  async function handleFormalizeSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy("formalize");
    setFeedback(null);
    try {
      const res = await fetch(`/api/requests/${request.id}/formalize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: emailTo.trim(),
          subject: emailSubject.trim(),
          body: emailBody.trim(),
          attachmentIds: selectedAttachmentIds,
          nextStatus: formalizeNextStatus,
          isCharge: selectedTemplateKey === "COBRANCA_FABRICA",
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        quickReplyUrl?: string | null;
        replyTo?: string | null;
      };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "Erro ao formalizar à fábrica." });
        return;
      }
      setFormalizeOpen(false);
      setLastQuickReplyUrl(data.quickReplyUrl ?? null);
      setLastReplyTo(data.replyTo ?? null);
      setFeedback({ type: "ok", text: "E-mail enviado à fábrica e registrado na linha do tempo." });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleManualFactoryReplySubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy("factory-reply");
    setFeedback(null);
    try {
      const res = await fetch(`/api/requests/${request.id}/factory-reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sender: replySender.trim(),
          channel: replyChannel,
          disposition: replyDisposition,
          message: replyMessage.trim(),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "Erro ao registrar retorno da fábrica." });
        return;
      }
      setFactoryReplyOpen(false);
      setReplyMessage("");
      setFeedback({
        type: "ok",
        text: "Retorno da fábrica registrado na linha do tempo e sinalizado para conferência.",
      });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleAckFactoryReply() {
    setBusy("ack-reply");
    setFeedback(null);
    try {
      const res = await fetch(`/api/requests/${request.id}/ack-factory-reply`, {
        method: "POST",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "Erro ao confirmar conferência." });
        return;
      }
      setFeedback({ type: "ok", text: "Retorno da fábrica marcado como conferido." });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  const cd = formatCountdown(request.dueAt);

  return (
    <div className="space-y-6">
      {/* Top breadcrumb & header */}
      <div className="space-y-3">
        <Link
          href="/solicitacoes"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar para a fila
        </Link>

        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-primary bg-primary/10 px-2.5 py-0.5 rounded">
                {request.protocol}
              </span>
              <Badge variant={STATUS_BADGE_VARIANT[request.status]}>
                {sellerView
                  ? SELLER_STATUS_LABELS[request.status]
                  : STATUS_LABELS[request.status]}
              </Badge>
              <Badge variant={PRIORITY_BADGE_VARIANT[request.priority]}>
                Prioridade {PRIORITY_LABELS[request.priority]}
              </Badge>
              {!terminal && (
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                    cd.urgency === "overdue" && "bg-red-100 text-red-800",
                    cd.urgency === "warning" && "bg-amber-100 text-amber-800",
                    cd.urgency === "ok" && "bg-emerald-100 text-emerald-800"
                  )}
                >
                  <Clock className="h-3.5 w-3.5" />
                  {cd.label}
                </span>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{request.title}</h1>
            <p className="text-sm text-muted-foreground">
              {request.factory.name} • {request.type.name} • Cliente:{" "}
              <strong className="text-slate-700">{request.clientName}</strong>
              {request.orderNumber ? ` • Pedido ${request.orderNumber}` : ""}
            </p>
          </div>

          {canOperate && !terminal && (
            <div className="flex flex-wrap gap-2">
              <Dialog open={formalizeOpen} onOpenChange={setFormalizeOpen}>
                <DialogTrigger asChild>
                  <Button>
                    <Mail className="h-4 w-4" />
                    Formalizar à fábrica
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-2xl">
                  <DialogHeader>
                    <DialogTitle>Formalizar / Cobrar fábrica por e-mail</DialogTitle>
                    <DialogDescription>
                      O e-mail será enviado pelo provedor configurado, gravado em Logs de E-mail e
                      registrado na linha do tempo.
                    </DialogDescription>
                  </DialogHeader>
                  <form onSubmit={handleFormalizeSubmit} className="space-y-3">
                    {emailTemplates.length > 0 && (
                      <div className="space-y-1">
                        <Label htmlFor="tpl">Modelo</Label>
                        <Select
                          id="tpl"
                          value={selectedTemplateKey}
                          onChange={(e) => handleTemplateChange(e.target.value)}
                        >
                          {emailTemplates.map((t) => (
                            <option key={t.id} value={t.key}>
                              {t.name}
                            </option>
                          ))}
                        </Select>
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label htmlFor="emailTo">Destinatário (fábrica)</Label>
                        <Input
                          id="emailTo"
                          type="email"
                          value={emailTo}
                          onChange={(e) => setEmailTo(e.target.value)}
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="nextSt">Mover status para</Label>
                        <Select
                          id="nextSt"
                          value={formalizeNextStatus}
                          onChange={(e) =>
                            setFormalizeNextStatus(
                              e.target.value as "FORMALIZADA_FABRICA" | "AGUARDANDO_FABRICA"
                            )
                          }
                        >
                          <option value="AGUARDANDO_FABRICA">Aguardando fábrica</option>
                          <option value="FORMALIZADA_FABRICA">Formalizada à fábrica</option>
                        </Select>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="emailSubject">Assunto</Label>
                      <Input
                        id="emailSubject"
                        value={emailSubject}
                        onChange={(e) => setEmailSubject(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="emailBody">Corpo do e-mail</Label>
                      <Textarea
                        id="emailBody"
                        rows={8}
                        value={emailBody}
                        onChange={(e) => setEmailBody(e.target.value)}
                        required
                      />
                    </div>
                    {request.attachments.length > 0 && (
                      <div className="space-y-1.5">
                        <Label>Anexos a incluir</Label>
                        <div className="space-y-1 max-h-28 overflow-y-auto rounded border p-2">
                          {request.attachments.map((att) => (
                            <label key={att.id} className="flex items-center gap-2 text-xs">
                              <input
                                type="checkbox"
                                checked={selectedAttachmentIds.includes(att.id)}
                                onChange={(e) =>
                                  setSelectedAttachmentIds((prev) =>
                                    e.target.checked
                                      ? [...prev, att.id]
                                      : prev.filter((id) => id !== att.id)
                                  )
                                }
                              />
                              <span>
                                {att.originalName} ({formatBytes(att.size)})
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                    <DialogFooter>
                      <Button type="button" variant="outline" onClick={() => setFormalizeOpen(false)}>
                        Cancelar
                      </Button>
                      <Button type="submit" disabled={busy === "formalize"}>
                        {busy === "formalize" && <Loader2 className="h-4 w-4 animate-spin" />}
                        Enviar e-mail à fábrica
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>

              <Dialog open={factoryReplyOpen} onOpenChange={setFactoryReplyOpen}>
                <DialogTrigger asChild>
                  <Button variant="secondary">
                    <Reply className="h-4 w-4" />
                    Registrar retorno da fábrica
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Registrar retorno manual da fábrica</DialogTitle>
                    <DialogDescription>
                      Use quando a fábrica retornou por telefone, WhatsApp ou e-mail externo para
                      manter o histórico centralizado e mensurar o tempo de resposta.
                    </DialogDescription>
                  </DialogHeader>
                  <form onSubmit={handleManualFactoryReplySubmit} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label htmlFor="replySender">Quem respondeu na fábrica *</Label>
                        <Input
                          id="replySender"
                          value={replySender}
                          onChange={(e) => setReplySender(e.target.value)}
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="replyChannel">Canal do retorno</Label>
                        <Select
                          id="replyChannel"
                          value={replyChannel}
                          onChange={(e) =>
                            setReplyChannel(
                              e.target.value as
                                | "EMAIL_EXTERNO"
                                | "TELEFONE"
                                | "WHATSAPP"
                                | "PORTAL_FABRICA"
                            )
                          }
                        >
                          <option value="EMAIL_EXTERNO">E-mail externo</option>
                          <option value="TELEFONE">Telefone</option>
                          <option value="WHATSAPP">WhatsApp</option>
                          <option value="PORTAL_FABRICA">Portal da fábrica</option>
                        </Select>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="replyDisposition">Posição da fábrica</Label>
                      <Select
                        id="replyDisposition"
                        value={replyDisposition}
                        onChange={(e) =>
                          setReplyDisposition(e.target.value as FactoryReplyDisposition)
                        }
                      >
                        {Object.values(FactoryReplyDisposition).map((disp) => (
                          <option key={disp} value={disp}>
                            {DISPOSITION_LABELS[disp]}
                          </option>
                        ))}
                      </Select>
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="replyMessage">Resumo do retorno *</Label>
                      <Textarea
                        id="replyMessage"
                        rows={4}
                        placeholder="Ex.: Fábrica confirmou troca de grade e manteve o faturamento para sexta-feira."
                        value={replyMessage}
                        onChange={(e) => setReplyMessage(e.target.value)}
                        required
                      />
                    </div>

                    <DialogFooter>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setFactoryReplyOpen(false)}
                      >
                        Cancelar
                      </Button>
                      <Button type="submit" disabled={busy === "factory-reply"}>
                        {busy === "factory-reply" && <Loader2 className="h-4 w-4 animate-spin" />}
                        Registrar retorno
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>

              <Dialog open={dueDialogOpen} onOpenChange={setDueDialogOpen}>
                <DialogTrigger asChild>
                  <Button variant="outline">
                    <CalendarClock className="h-4 w-4" />
                    Ajustar prazo
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Ajustar prazo da solicitação</DialogTitle>
                    <DialogDescription>
                      Toda alteração de prazo exige justificativa e fica auditada na linha do tempo.
                    </DialogDescription>
                  </DialogHeader>
                  <form onSubmit={handleDueDateSubmit} className="space-y-3">
                    <div className="space-y-1">
                      <Label htmlFor="newDueAt">Novo prazo</Label>
                      <Input
                        id="newDueAt"
                        type="datetime-local"
                        value={newDueAt}
                        onChange={(e) => setNewDueAt(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="dueReason">Justificativa *</Label>
                      <Textarea
                        id="dueReason"
                        rows={3}
                        placeholder="Ex.: Fábrica solicitou 24h extras para validação de estoque."
                        value={dueReason}
                        onChange={(e) => setDueReason(e.target.value)}
                        required
                      />
                    </div>
                    <DialogFooter>
                      <Button type="button" variant="outline" onClick={() => setDueDialogOpen(false)}>
                        Cancelar
                      </Button>
                      <Button type="submit" disabled={busy === "due"}>
                        {busy === "due" && <Loader2 className="h-4 w-4 animate-spin" />}
                        Salvar novo prazo
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            </div>
          )}
        </div>
      </div>

      {canOperate && request.hasUnreadFactoryReply && (
        <div className="rounded-lg border border-teal-300 bg-teal-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-teal-900">
            <MailCheck className="h-5 w-5 text-teal-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold">
                Retorno da fábrica recebido e aguardando conferência!
              </p>
              <p className="text-xs text-teal-800">
                Último retorno registrado em{" "}
                <strong>
                  {request.lastFactoryReplyAt ? formatDateTimeBR(request.lastFactoryReplyAt) : "agora"}
                </strong>
                . Confira na linha do tempo abaixo e avance o status ou marque como conferido.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="border-teal-400 bg-white text-teal-900 hover:bg-teal-100 shrink-0"
            disabled={busy === "ack-reply"}
            onClick={handleAckFactoryReply}
          >
            {busy === "ack-reply" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            Marcar como conferido
          </Button>
        </div>
      )}

      {lastQuickReplyUrl && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 space-y-1.5">
          <p className="font-semibold">
            Monitoramento de retorno ativado para {request.protocol}
          </p>
          {lastReplyTo && (
            <p className="text-xs">
              Endereço rastreável (<code>Reply-To</code>):{" "}
              <code className="font-mono bg-white px-1.5 py-0.5 rounded border">{lastReplyTo}</code>
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span>Link Rápido da Fábrica (sem login):</span>
            <a
              href={lastQuickReplyUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono font-semibold text-blue-700 underline break-all"
            >
              {lastQuickReplyUrl}
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            </a>
          </div>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={cn(
            "rounded-md border px-4 py-2.5 text-sm",
            feedback.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-700"
          )}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Coluna principal */}
        <div className="lg:col-span-2 space-y-6">
          {/* Detalhes */}
          <Card>
            <CardHeader>
              <CardTitle>Descrição da solicitação</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                {request.description}
              </p>

              {request.cancelReason && (
                <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
                  <p className="font-semibold text-slate-700">Motivo do cancelamento:</p>
                  <p className="text-slate-600">{request.cancelReason}</p>
                </div>
              )}

              {request.refusalReason && (
                <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm">
                  <p className="font-semibold text-red-800">Motivo da recusa pela fábrica:</p>
                  <p className="text-red-700">{request.refusalReason}</p>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t text-xs">
                <div>
                  <span className="text-muted-foreground block">Vendedor</span>
                  <span className="font-medium text-slate-900">{request.seller.name}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Aberta por</span>
                  <span className="font-medium text-slate-900">{request.createdBy.name}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Aberta em</span>
                  <span className="font-medium text-slate-900">
                    {formatDateTimeBR(request.createdAt)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Prazo (SLA)</span>
                  <span className="font-medium text-slate-900">
                    {formatDateTimeBR(request.dueAt)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Responsável</span>
                  <span className="font-medium text-slate-900">
                    {request.assignee?.name ?? "Não atribuído"}
                  </span>
                </div>
                {!sellerView && (
                  <div>
                    <span className="text-muted-foreground block">E-mail da fábrica</span>
                    <span className="font-medium text-slate-900 break-all">
                      {request.factory.formalizationEmail}
                    </span>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Anexos */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Paperclip className="h-4 w-4" />
                  Anexos ({request.attachments.length})
                </CardTitle>
                <CardDescription>Comprovantes, prints e PDFs preservados como evidência.</CardDescription>
              </div>
              {!readOnly && (
                <label className="inline-flex items-center gap-1.5 rounded-md border bg-white px-3 py-1.5 text-xs font-medium cursor-pointer hover:bg-slate-50">
                  {busy === "upload" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  Enviar anexo
                  <input
                    type="file"
                    accept=".pdf,image/*,.txt,.csv,.xls,.xlsx"
                    className="sr-only"
                    onChange={handleFileUpload}
                    disabled={busy === "upload"}
                  />
                </label>
              )}
            </CardHeader>
            <CardContent>
              {request.attachments.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum anexo enviado ainda.</p>
              ) : (
                <ul className="divide-y">
                  {request.attachments.map((att) => (
                    <li
                      key={att.id}
                      className="flex items-center justify-between py-2.5 gap-3 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate">{att.originalName}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatBytes(att.size)} • enviado por{" "}
                          {att.author?.name ?? att.externalSender ?? "Fábrica"} em{" "}
                          {formatDateTimeBR(att.createdAt)}
                        </p>
                      </div>
                      <Button asChild size="sm" variant="outline">
                        <a href={`/api/attachments/${att.id}`} download>
                          <Download className="h-3.5 w-3.5" />
                          Baixar
                        </a>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Linha do tempo */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4" />
                Linha do tempo auditável
              </CardTitle>
              <CardDescription>
                Histórico cronológico imutável de eventos, comentários e formalizações.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <ol className="relative border-l border-slate-200 ml-2 space-y-5">
                {request.events.map((ev) => (
                  <li key={ev.id} className="ml-5">
                    <span
                      className={cn(
                        "absolute -left-2 mt-1.5 h-3.5 w-3.5 rounded-full border-2 border-white",
                        ev.type === RequestEventType.RETORNO_FABRICA ? "bg-teal-600" : "bg-primary"
                      )}
                    />
                    <div
                      className={cn(
                        "rounded-lg border p-3 space-y-1",
                        ev.type === RequestEventType.RETORNO_FABRICA
                          ? "border-teal-300 bg-teal-50/60"
                          : ev.isInternal
                            ? "border-amber-200 bg-amber-50/50"
                            : "bg-white"
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">
                            {EVENT_TYPE_LABELS[ev.type]}
                          </span>
                          {ev.type === RequestEventType.RETORNO_FABRICA && (
                            <Badge variant="teal">Fábrica</Badge>
                          )}
                          {ev.isInternal && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                              <Lock className="h-3 w-3" />
                              Interno
                            </span>
                          )}
                        </div>
                        <span className="text-muted-foreground">
                          {ev.author?.name ??
                            (ev.type === RequestEventType.RETORNO_FABRICA ? "Fábrica" : "Sistema")}{" "}
                          • {formatDateTimeBR(ev.createdAt)}
                        </span>
                      </div>
                      {ev.comment && (
                        <p className="text-sm text-slate-700 whitespace-pre-wrap">{ev.comment}</p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>

              {!readOnly && (
                <form onSubmit={handleCommentSubmit} className="space-y-3 pt-4 border-t">
                  <Label htmlFor="comment">Adicionar comentário</Label>
                  <Textarea
                    id="comment"
                    rows={3}
                    placeholder="Escreva uma atualização ou resposta..."
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                  />
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    {canInternal ? (
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isInternalComment}
                          onChange={(e) => setIsInternalComment(e.target.checked)}
                        />
                        <Lock className="h-3.5 w-3.5 text-amber-700" />
                        Comentário interno (visível apenas à equipe administrativa/gestão)
                      </label>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        Seu comentário será visível para a equipe administrativa.
                      </span>
                    )}
                    <Button type="submit" disabled={busy === "comment" || !commentText.trim()}>
                      {busy === "comment" ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                      Publicar
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Coluna lateral de ações */}
        <div className="space-y-6">
          {canOperate && (
            <>
              {/* Mudar Status */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Avançar / Alterar Status</CardTitle>
                </CardHeader>
                <CardContent>
                  {terminal ? (
                    <p className="text-sm text-muted-foreground">
                      Solicitação encerrada ({STATUS_LABELS[request.status]}). Nenhuma transição
                      adicional permitida.
                    </p>
                  ) : (
                    <form onSubmit={handleStatusSubmit} className="space-y-3">
                      <div className="space-y-1">
                        <Label htmlFor="nextStatus">Próximo status</Label>
                        <Select
                          id="nextStatus"
                          value={targetStatus}
                          onChange={(e) => setTargetStatus(e.target.value as RequestStatus | "")}
                        >
                          <option value="">Selecione...</option>
                          {nextStatuses.map((st) => (
                            <option key={st} value={st}>
                              {STATUS_LABELS[st]}
                            </option>
                          ))}
                        </Select>
                      </div>

                      {(targetStatus === RequestStatus.CANCELADA ||
                        targetStatus === RequestStatus.RECUSADA_FABRICA) && (
                        <div className="space-y-1">
                          <Label htmlFor="reasonText">
                            {targetStatus === RequestStatus.CANCELADA
                              ? "Motivo do cancelamento *"
                              : "Motivo da recusa pela fábrica *"}
                          </Label>
                          <Textarea
                            id="reasonText"
                            rows={3}
                            value={reasonText}
                            onChange={(e) => setReasonText(e.target.value)}
                            required
                          />
                        </div>
                      )}

                      <div className="space-y-1">
                        <Label htmlFor="statusComment">Comentário (opcional)</Label>
                        <Textarea
                          id="statusComment"
                          rows={2}
                          placeholder="Observação para a linha do tempo..."
                          value={statusComment}
                          onChange={(e) => setStatusComment(e.target.value)}
                        />
                      </div>

                      <Button
                        type="submit"
                        className="w-full"
                        disabled={!targetStatus || busy === "status"}
                      >
                        {busy === "status" && <Loader2 className="h-4 w-4 animate-spin" />}
                        Confirmar mudança de status
                      </Button>
                    </form>
                  )}
                </CardContent>
              </Card>

              {/* Responsável */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2">
                    <UserCheck className="h-4 w-4" />
                    Responsável
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Select
                    aria-label="Selecionar responsável"
                    value={selectedAssignee}
                    onChange={(e) => setSelectedAssignee(e.target.value)}
                  >
                    <option value="">Sem responsável (triagem)</option>
                    {assignees.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </Select>
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full"
                    disabled={busy === "assign"}
                    onClick={handleAssignSubmit}
                  >
                    {busy === "assign" && <Loader2 className="h-4 w-4 animate-spin" />}
                    Salvar responsável
                  </Button>
                </CardContent>
              </Card>
            </>
          )}

          {/* E-mails enviados desta solicitação (visível para equipe) */}
          {canInternal && request.emailLogs.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <Mail className="h-4 w-4" />
                  E-mails registrados ({request.emailLogs.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {request.emailLogs.map((log) => (
                  <div key={log.id} className="rounded border p-2.5 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold truncate">
                        {log.direction === EmailDirection.INBOUND
                          ? `De: ${log.fromAddress ?? "Fábrica"}`
                          : `Para: ${log.to}`}
                      </span>
                      <Badge
                        variant={
                          log.status === "ERRO"
                            ? "danger"
                            : log.direction === EmailDirection.INBOUND
                              ? "teal"
                              : "success"
                        }
                      >
                        {log.direction === EmailDirection.INBOUND ? "RETORNO" : log.status}
                      </Badge>
                    </div>
                    <p className="text-slate-700 truncate">{log.subject}</p>
                    <p className="text-muted-foreground">{formatDateTimeBR(log.createdAt)}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
