"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FactoryReplyDisposition, InboundEmailStatus, RequestStatus } from "@prisma/client";
import {
  CheckCircle2,
  Inbox,
  Link2,
  Loader2,
  MailCheck,
  MailQuestion,
  RefreshCw,
  Send,
  Trash2,
} from "lucide-react";
import { cn, formatDateTimeBR } from "@/lib/utils";
import {
  DISPOSITION_LABELS,
  STATUS_BADGE_VARIANT,
  STATUS_LABELS,
} from "@/features/requests/state-machine";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface PendingRequestItem {
  id: string;
  protocol: string;
  title: string;
  clientName: string;
  status: RequestStatus;
  lastFactoryReplyAt: string | null;
  factoryName: string;
  assigneeName: string;
  hasUnreadFactoryReply: boolean;
}

interface InboundItem {
  id: string;
  messageId: string;
  fromAddress: string;
  fromName: string | null;
  toAddress: string;
  subject: string;
  bodyText: string;
  matchedBy: string | null;
  status: InboundEmailStatus;
  disposition: FactoryReplyDisposition | null;
  receivedAt: string;
  processedAt: string | null;
  request: { id: string; protocol: string; title: string; clientName: string } | null;
  assignedBy: { id: string; name: string } | null;
}

interface OpenRequestOption {
  id: string;
  protocol: string;
  title: string;
  clientName: string;
  factoryName: string;
  factoryEmail: string;
}

interface FactoryReturnsViewProps {
  imapConfigured: boolean;
  imapMailboxUser: string | null;
  lastImapSyncAt: string | null;
  lastImapSyncStatus: string | null;
  pendingReplies: PendingRequestItem[];
  awaitingFactoryCount: number;
  inboundEmails: InboundItem[];
  openRequests: OpenRequestOption[];
}

const MATCHED_BY_LABELS: Record<string, string> = {
  REPLY_TO_TOKEN: "Reply-To automático",
  IN_REPLY_TO: "Thread (In-Reply-To)",
  SUBJECT_PROTOCOL: "Protocolo no assunto",
  PORTAL_LINK: "Link Rápido (sem login)",
  MANUAL: "Vinculado na triagem",
};

export function FactoryReturnsView({
  imapConfigured,
  imapMailboxUser,
  lastImapSyncAt,
  lastImapSyncStatus,
  pendingReplies,
  awaitingFactoryCount,
  inboundEmails,
  openRequests,
}: FactoryReturnsViewProps) {
  const router = useRouter();
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Estado para vincular e-mails não identificados
  const [selectedProtocolByInbound, setSelectedProtocolByInbound] = useState<Record<string, string>>(
    {}
  );

  // Simulador de e-mail inbound
  const firstOpen = openRequests[0];
  const [simMode, setSimMode] = useState<"matched" | "unmatched">("matched");
  const [simRequestId, setSimRequestId] = useState(firstOpen?.id ?? "");
  const [simFrom, setSimFrom] = useState(
    firstOpen?.factoryEmail ?? "pedidos.malwee@fabrica-demo.local"
  );
  const [simSubject, setSimSubject] = useState(
    firstOpen ? `Re: [TBME] ${firstOpen.protocol} — Posição da fábrica` : "Retorno de pedido"
  );
  const [simBody, setSimBody] = useState(
    "Olá equipe TBME, confirmamos o recebimento e aprovamos a alteração solicitada. O pedido atualizado segue para faturamento amanhã.\n\nEm 29/12/2026, Central TBME escreveu:\n> Formalização anterior..."
  );

  const unmatched = inboundEmails.filter((e) => e.status === InboundEmailStatus.UNMATCHED);
  const processed = inboundEmails.filter((e) => e.status !== InboundEmailStatus.UNMATCHED);

  function handleSimRequestChange(reqId: string) {
    setSimRequestId(reqId);
    const req = openRequests.find((r) => r.id === reqId);
    if (req) {
      setSimFrom(req.factoryEmail);
      if (simMode === "matched") {
        setSimSubject(`Re: [TBME] ${req.protocol} — Posição da fábrica (${req.clientName})`);
      }
    }
  }

  function handleSimModeChange(mode: "matched" | "unmatched") {
    setSimMode(mode);
    const req = openRequests.find((r) => r.id === simRequestId);
    if (mode === "matched" && req) {
      setSimSubject(`Re: [TBME] ${req.protocol} — Posição da fábrica (${req.clientName})`);
    } else {
      setSimSubject("Posição sobre pedido sem número de protocolo");
    }
  }

  async function handleAssign(inboundId: string) {
    const target = selectedProtocolByInbound[inboundId]?.trim();
    if (!target) {
      setFeedback({ type: "err", text: "Selecione ou informe o protocolo para vincular." });
      return;
    }
    setBusy(`assign-${inboundId}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/inbound/${inboundId}/assign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestIdOrProtocol: target }),
      });
      const data = (await res.json()) as { error?: string; protocol?: string };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "Erro ao vincular retorno." });
        return;
      }
      setFeedback({
        type: "ok",
        text: `Retorno vinculado com sucesso ao protocolo ${data.protocol}. O administrativo foi notificado.`,
      });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleIgnore(inboundId: string) {
    setBusy(`ignore-${inboundId}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/inbound/${inboundId}/ignore`, { method: "POST" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "Erro ao descartar e-mail." });
        return;
      }
      setFeedback({ type: "ok", text: "E-mail marcado como descartado na triagem." });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleAck(requestId: string, protocol: string) {
    setBusy(`ack-${requestId}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/requests/${requestId}/ack-factory-reply`, { method: "POST" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "Erro ao confirmar conferência." });
        return;
      }
      setFeedback({ type: "ok", text: `Retorno de ${protocol} marcado como conferido.` });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleImapSyncNow() {
    setBusy("imap-sync");
    setFeedback(null);
    try {
      const res = await fetch("/api/cron/sync-factory-replies", { method: "POST" });
      const data = (await res.json()) as {
        error?: string;
        summary?: {
          configured: boolean;
          scannedUnseen: number;
          matched: number;
          unmatched: number;
          skippedIrrelevant: number;
        };
      };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "Falha ao sincronizar caixa IMAP." });
        return;
      }
      const s = data.summary;
      if (!s?.configured) {
        setFeedback({
          type: "err",
          text: "IMAP ainda não configurado nas variáveis de ambiente do servidor.",
        });
        return;
      }
      setFeedback({
        type: "ok",
        text: `Sincronização IMAP concluída: ${s.scannedUnseen} não lidos verificados • ${s.matched} vinculado(s) automaticamente • ${s.unmatched} na triagem.`,
      });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleSimulateInbound(e: React.FormEvent) {
    e.preventDefault();
    setBusy("simulate");
    setFeedback(null);
    try {
      const targetReq = openRequests.find((r) => r.id === simRequestId);
      const toAddress =
        simMode === "matched" && targetReq
          ? `respostas+${targetReq.protocol}@central.tbme.local`
          : "respostas@central.tbme.local";

      const res = await fetch("/api/webhooks/email-inbound", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromAddress: simFrom.trim(),
          fromName: targetReq?.factoryName ?? "Fábrica Parceira",
          toAddress,
          subject: simSubject.trim(),
          bodyText: simBody.trim(),
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        status?: InboundEmailStatus;
        protocol?: string | null;
        matchedBy?: string | null;
      };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "Falha ao processar e-mail simulado." });
        return;
      }

      if (data.status === InboundEmailStatus.MATCHED) {
        setFeedback({
          type: "ok",
          text: `Retorno capturado automaticamente para ${data.protocol} (${MATCHED_BY_LABELS[data.matchedBy ?? ""] ?? data.matchedBy})! Status atualizado e notificação disparada.`,
        });
      } else {
        setFeedback({
          type: "ok",
          text: "E-mail sem protocolo capturado e enviado para a fila de Triagem de Retornos Não Identificados.",
        });
      }
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Monitoramento de Retorno das Fábricas
          </h1>
          <p className="text-sm text-muted-foreground">
            Acompanhe respostas capturadas automaticamente por e-mail ou link rápido, faça a triagem de
            e-mails sem protocolo e evite qualquer perda de retorno para o administrativo.
          </p>
        </div>

        <div className="flex flex-col items-start sm:items-end gap-1 shrink-0">
          <Button
            type="button"
            variant={imapConfigured ? "default" : "outline"}
            size="sm"
            disabled={busy === "imap-sync" || !imapConfigured}
            onClick={handleImapSyncNow}
          >
            {busy === "imap-sync" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            {imapConfigured ? "Sincronizar e-mails (IMAP)" : "IMAP não configurado"}
          </Button>
          {imapConfigured && (
            <span className="text-[11px] text-muted-foreground">
              Caixa: <strong className="font-mono">{imapMailboxUser}</strong>
              {lastImapSyncAt ? ` • Última leitura: ${formatDateTimeBR(lastImapSyncAt)}` : ""}
              {lastImapSyncStatus === "FAILED" ? " (erro na última execução)" : ""}
            </span>
          )}
        </div>
      </div>

      {/* KPIs rápidos */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="border-teal-200 bg-teal-50/40">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-teal-900">Retornos aguardando conferência</p>
              <p className="text-2xl font-bold text-teal-900 mt-1">{pendingReplies.length}</p>
            </div>
            <span className="rounded-lg bg-teal-100 p-2.5 text-teal-800">
              <MailCheck className="h-5 w-5" />
            </span>
          </CardContent>
        </Card>

        <Card className={cn(unmatched.length > 0 && "border-amber-300 bg-amber-50/40")}>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-amber-900">E-mails sem protocolo (triagem)</p>
              <p className="text-2xl font-bold text-amber-900 mt-1">{unmatched.length}</p>
            </div>
            <span className="rounded-lg bg-amber-100 p-2.5 text-amber-800">
              <MailQuestion className="h-5 w-5" />
            </span>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Aguardando fábrica agora</p>
              <p className="text-2xl font-bold text-slate-900 mt-1">{awaitingFactoryCount}</p>
            </div>
            <Link
              href="/solicitacoes?quickView=aguardando_fabrica"
              className="text-xs font-semibold text-primary hover:underline"
            >
              Ver fila →
            </Link>
          </CardContent>
        </Card>
      </div>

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

      {/* 1. Solicitações com retorno aguardando conferência */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2 text-teal-900">
            <MailCheck className="h-4 w-4 text-teal-700" />
            Solicitações com Retorno da Fábrica ({pendingReplies.length})
          </CardTitle>
          <CardDescription>
            Respostas recebidas automaticamente que aguardam conferência e encaminhamento pelo
            administrativo.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pendingReplies.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4">
              Nenhum retorno de fábrica pendente de conferência no momento.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Protocolo</TableHead>
                  <TableHead>Solicitação / Cliente</TableHead>
                  <TableHead>Fábrica</TableHead>
                  <TableHead>Responsável</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Recebido em</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pendingReplies.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap">
                      <Link
                        href={`/solicitacoes/${r.id}`}
                        className="font-mono text-xs font-bold text-primary hover:underline"
                      >
                        {r.protocol}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Link
                        href={`/solicitacoes/${r.id}`}
                        className="font-medium text-slate-900 hover:text-primary block max-w-xs truncate"
                      >
                        {r.title}
                      </Link>
                      <span className="text-xs text-muted-foreground">{r.clientName}</span>
                    </TableCell>
                    <TableCell className="text-sm">{r.factoryName}</TableCell>
                    <TableCell className="text-sm">{r.assigneeName}</TableCell>
                    <TableCell>
                      <Badge variant={STATUS_BADGE_VARIANT[r.status]}>
                        {STATUS_LABELS[r.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      {r.lastFactoryReplyAt ? formatDateTimeBR(r.lastFactoryReplyAt) : "—"}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap space-x-2">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/solicitacoes/${r.id}`}>Abrir</Link>
                      </Button>
                      {r.hasUnreadFactoryReply && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy === `ack-${r.id}`}
                          onClick={() => handleAck(r.id, r.protocol)}
                        >
                          {busy === `ack-${r.id}` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          Conferido
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* 2. Triagem de e-mails sem protocolo */}
      <Card className={cn(unmatched.length > 0 && "border-amber-200")}>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2 text-amber-900">
            <Inbox className="h-4 w-4 text-amber-700" />
            Triagem de E-mails Não Identificados ({unmatched.length})
          </CardTitle>
          <CardDescription>
            Quando uma fábrica responde sem o número de protocolo no assunto/Reply-To, a mensagem cai
            aqui para vínculo em 1 clique — nenhuma informação se perde.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {unmatched.length === 0 ? (
            <p className="text-sm text-muted-foreground py-3">
              Nenhum e-mail aguardando triagem manual.
            </p>
          ) : (
            unmatched.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-amber-200 bg-amber-50/30 p-4 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{item.subject}</p>
                    <p className="text-xs text-muted-foreground">
                      De: <strong>{item.fromName ? `${item.fromName} <${item.fromAddress}>` : item.fromAddress}</strong> • Recebido em{" "}
                      {formatDateTimeBR(item.receivedAt)}
                    </p>
                  </div>
                  <Badge variant="warning">Sem protocolo</Badge>
                </div>

                <p className="text-sm text-slate-700 whitespace-pre-wrap rounded bg-white border p-3">
                  {item.bodyText}
                </p>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <Select
                    aria-label="Selecionar solicitação para vincular"
                    className="flex-1"
                    value={selectedProtocolByInbound[item.id] ?? ""}
                    onChange={(e) =>
                      setSelectedProtocolByInbound((prev) => ({
                        ...prev,
                        [item.id]: e.target.value,
                      }))
                    }
                  >
                    <option value="">Selecione a solicitação correspondente...</option>
                    {openRequests.map((req) => (
                      <option key={req.id} value={req.protocol}>
                        {req.protocol} — {req.factoryName} — {req.clientName} ({req.title})
                      </option>
                    ))}
                  </Select>

                  <Button
                    size="sm"
                    disabled={busy === `assign-${item.id}`}
                    onClick={() => handleAssign(item.id)}
                  >
                    {busy === `assign-${item.id}` ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Link2 className="h-4 w-4" />
                    )}
                    Vincular ao protocolo
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === `ignore-${item.id}`}
                    onClick={() => handleIgnore(item.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                    Descartar
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* 3. Simulador de E-mail Inbound (para homologação e testes locais) */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Send className="h-4 w-4 text-primary" />
            Simulador de Retorno por E-mail (Webhook Inbound)
          </CardTitle>
          <CardDescription>
            Teste o pipeline real de captura automática (<code>POST /api/webhooks/email-inbound</code>
            ) simulando uma resposta enviada pela fábrica com ou sem protocolo.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSimulateInbound} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label htmlFor="simMode">Cenário de teste</Label>
                <Select
                  id="simMode"
                  value={simMode}
                  onChange={(e) => handleSimModeChange(e.target.value as "matched" | "unmatched")}
                >
                  <option value="matched">Resposta vinculada (Reply-To / Protocolo)</option>
                  <option value="unmatched">E-mail avulso sem protocolo (cai na Triagem)</option>
                </Select>
              </div>

              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="simReq">Solicitação de referência</Label>
                <Select
                  id="simReq"
                  value={simRequestId}
                  onChange={(e) => handleSimRequestChange(e.target.value)}
                  disabled={simMode === "unmatched"}
                >
                  {openRequests.map((req) => (
                    <option key={req.id} value={req.id}>
                      {req.protocol} — {req.factoryName} — {req.clientName}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="simFrom">E-mail remetente (fábrica)</Label>
                <Input
                  id="simFrom"
                  type="email"
                  value={simFrom}
                  onChange={(e) => setSimFrom(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="simSubject">Assunto do e-mail recebido</Label>
                <Input
                  id="simSubject"
                  value={simSubject}
                  onChange={(e) => setSimSubject(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="simBody">Mensagem da fábrica</Label>
              <Textarea
                id="simBody"
                rows={4}
                value={simBody}
                onChange={(e) => setSimBody(e.target.value)}
                required
              />
            </div>

            <Button type="submit" disabled={busy === "simulate"}>
              {busy === "simulate" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Simular recebimento de e-mail da fábrica
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* 4. Histórico recente de retornos processados */}
      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle className="text-base">Histórico de Retornos Capturados ({processed.length})</CardTitle>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Recebido em</TableHead>
              <TableHead>Remetente</TableHead>
              <TableHead>Protocolo</TableHead>
              <TableHead>Origem / Matching</TableHead>
              <TableHead>Posição / Resumo</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {processed.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground py-6">
                  Nenhum retorno processado ainda.
                </TableCell>
              </TableRow>
            ) : (
              processed.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="whitespace-nowrap text-xs">
                    {formatDateTimeBR(item.receivedAt)}
                  </TableCell>
                  <TableCell className="text-xs">
                    <span className="font-medium block">{item.fromName || item.fromAddress}</span>
                    <span className="text-muted-foreground">{item.fromAddress}</span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">
                    {item.request ? (
                      <Link
                        href={`/solicitacoes/${item.request.id}`}
                        className="font-mono font-bold text-primary hover:underline"
                      >
                        {item.request.protocol}
                      </Link>
                    ) : (
                      <Badge variant="neutral">Descartado</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-xs">
                    {item.matchedBy ? (
                      <Badge variant="info">
                        {MATCHED_BY_LABELS[item.matchedBy] ?? item.matchedBy}
                      </Badge>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="max-w-md">
                    {item.disposition && (
                      <Badge variant="teal" className="mb-1">
                        {DISPOSITION_LABELS[item.disposition]}
                      </Badge>
                    )}
                    <p className="text-xs text-slate-700 line-clamp-2">{item.bodyText}</p>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
