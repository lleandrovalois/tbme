"use client";

import { useState } from "react";
import { FactoryReplyDisposition } from "@prisma/client";
import { CheckCircle2, Loader2, Paperclip, Send, ShieldCheck } from "lucide-react";
import { DISPOSITION_LABELS } from "@/features/requests/state-machine";
import { formatDateTimeBR } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

interface PublicFactoryReplyFormProps {
  token: string;
  factoryEmail: string;
  isTerminal: boolean;
  request: {
    protocol: string;
    title: string;
    description: string;
    clientName: string;
    orderNumber: string | null;
    statusLabel: string;
    factoryName: string;
    typeName: string;
    dueAt: string;
  };
}

export function PublicFactoryReplyForm({
  token,
  factoryEmail,
  isTerminal,
  request,
}: PublicFactoryReplyFormProps) {
  const [senderName, setSenderName] = useState("");
  const [senderEmail, setSenderEmail] = useState(factoryEmail);
  const [disposition, setDisposition] = useState<FactoryReplyDisposition>(
    FactoryReplyDisposition.APROVADO
  );
  const [message, setMessage] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("senderName", senderName.trim());
      fd.append("senderEmail", senderEmail.trim());
      fd.append("disposition", disposition);
      fd.append("message", message.trim());
      if (file) {
        fd.append("file", file);
      }

      const res = await fetch(`/api/factory-reply/${encodeURIComponent(token)}`, {
        method: "POST",
        body: fd,
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Não foi possível registrar seu retorno.");
        return;
      }
      setSubmitted(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4">
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <p className="font-bold text-slate-900">Central TBME — Portal de Retorno da Fábrica</p>
            <p className="text-xs text-muted-foreground">
              Envio direto e rastreado para o administrativo da TBME Representação Comercial
            </p>
          </div>
        </div>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-sm font-bold text-primary bg-primary/10 px-2.5 py-0.5 rounded">
                {request.protocol}
              </span>
              <Badge variant="info">{request.statusLabel}</Badge>
            </div>
            <CardTitle className="text-lg pt-1">{request.title}</CardTitle>
            <CardDescription>
              Fábrica: <strong>{request.factoryName}</strong> • Tipo: {request.typeName} • Cliente:{" "}
              <strong>{request.clientName}</strong>
              {request.orderNumber ? ` • Pedido ${request.orderNumber}` : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-md bg-slate-50 border p-3 text-sm text-slate-700 whitespace-pre-wrap">
              {request.description}
            </div>
            <p className="text-xs text-muted-foreground">
              Prazo solicitado pela TBME: <strong>{formatDateTimeBR(request.dueAt)}</strong>
            </p>
          </CardContent>
        </Card>

        {submitted ? (
          <Card className="border-emerald-200 bg-emerald-50/50">
            <CardContent className="p-6 text-center space-y-2">
              <CheckCircle2 className="h-10 w-10 text-emerald-600 mx-auto" />
              <h2 className="text-lg font-bold text-emerald-900">
                Retorno registrado com sucesso!
              </h2>
              <p className="text-sm text-emerald-800">
                A equipe administrativa da TBME já recebeu sua posição formal sobre o protocolo{" "}
                <strong className="font-mono">{request.protocol}</strong> e foi notificada
                automaticamente.
              </p>
            </CardContent>
          </Card>
        ) : isTerminal ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              Esta solicitação já se encontra encerrada ({request.statusLabel}) na Central TBME.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Enviar posição oficial da fábrica</CardTitle>
              <CardDescription>
                Sem necessidade de login. Sua resposta e eventuais anexos entram diretamente na
                linha do tempo da TBME.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-4">
                {error && (
                  <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                    {error}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="senderName">Seu nome / setor *</Label>
                    <Input
                      id="senderName"
                      placeholder="Ex.: Ana Paula — Mesa de Pedidos"
                      value={senderName}
                      onChange={(e) => setSenderName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="senderEmail">Seu e-mail</Label>
                    <Input
                      id="senderEmail"
                      type="email"
                      value={senderEmail}
                      onChange={(e) => setSenderEmail(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="disposition">Posição da fábrica *</Label>
                  <Select
                    id="disposition"
                    value={disposition}
                    onChange={(e) => setDisposition(e.target.value as FactoryReplyDisposition)}
                  >
                    {Object.values(FactoryReplyDisposition).map((disp) => (
                      <option key={disp} value={disp}>
                        {DISPOSITION_LABELS[disp]}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="message">Detalhes do retorno *</Label>
                  <Textarea
                    id="message"
                    rows={5}
                    placeholder="Informe confirmação de grade, nova data de faturamento, condições ou justificativa..."
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="replyFile" className="inline-flex items-center gap-1.5">
                    <Paperclip className="h-3.5 w-3.5" />
                    Anexo opcional (PDF, imagem, planilha ou TXT)
                  </Label>
                  <Input
                    id="replyFile"
                    type="file"
                    accept=".pdf,image/*,.txt,.csv,.xls,.xlsx"
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  />
                </div>

                <Button type="submit" className="w-full" disabled={busy}>
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  Enviar retorno formal à TBME
                </Button>
              </form>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
