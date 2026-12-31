"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  Database,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
  Wrench,
} from "lucide-react";
import type { AgentToolTraceItem } from "@/features/ai/tools";
import type { AnalystAgentResponse } from "@/features/ai/analyst-agent";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { FormattedAgentText } from "./formatted-agent-text";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  meta?: {
    mode: "gemini" | "local_demo";
    model: string;
    totalDurationMs: number;
    usage: AnalystAgentResponse["usage"];
    toolTrace: AgentToolTraceItem[];
  };
}

interface ExecutiveAnalystViewProps {
  geminiConfigured: boolean;
  configuredModel: string;
  toolSummaries: { name: string; description: string }[];
}

const SUGGESTED_QUESTIONS = [
  "Faça um diagnóstico geral dos gargalos da operação hoje.",
  "Quais fábricas demoram mais para responder e quais têm mais recusas?",
  "Como está a carga de trabalho da equipe administrativa?",
  "Quais solicitações vencidas são mais críticas agora?",
  "Qual vendedor gera mais pendências em Aguardando Vendedor?",
  "Resuma o histórico completo do protocolo TBME-2026-000001.",
];

function ToolTraceInspector({
  toolTrace,
  meta,
}: {
  toolTrace: AgentToolTraceItem[];
  meta: NonNullable<ChatMessage["meta"]>;
}) {
  const [open, setOpen] = useState(false);
  const [expandedToolIdx, setExpandedToolIdx] = useState<number | null>(null);

  return (
    <div className="mt-3 rounded-md border border-slate-200 bg-slate-50/80 text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-100/70 transition-colors"
      >
        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          <Wrench className="h-3.5 w-3.5 text-indigo-600" />
          Raio-X do Agente: {toolTrace.length} ferramenta(s) consultada(s)
        </span>
        <span className="inline-flex items-center gap-2 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Cpu className="h-3 w-3" />
            {meta.model}
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" />
            {meta.totalDurationMs}ms
          </span>
          {meta.usage?.totalTokens ? <span>{meta.usage.totalTokens} tokens</span> : null}
        </span>
      </button>

      {open && (
        <div className="border-t border-slate-200 p-2.5 space-y-2">
          {toolTrace.length === 0 ? (
            <p className="text-muted-foreground px-1">
              O modelo respondeu diretamente sem precisar acionar ferramentas nesta rodada.
            </p>
          ) : (
            toolTrace.map((t, idx) => {
              const isToolOpen = expandedToolIdx === idx;
              return (
                <div key={`${t.name}-${idx}`} className="rounded border bg-white overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setExpandedToolIdx(isToolOpen ? null : idx)}
                    className="w-full flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-slate-50"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-bold text-indigo-700">
                        {idx + 1}. {t.name}()
                      </span>
                      <span className="text-slate-600 truncate">{t.summary}</span>
                    </div>
                    <span className="text-[11px] text-muted-foreground shrink-0">
                      {t.durationMs}ms {isToolOpen ? "▲" : "▼"}
                    </span>
                  </button>
                  {isToolOpen && (
                    <div className="border-t bg-slate-950 text-slate-100 p-2.5 font-mono text-[11px] space-y-2 overflow-x-auto">
                      <div>
                        <span className="text-sky-400 font-semibold">Arguments:</span>
                        <pre className="mt-0.5 whitespace-pre-wrap">
                          {JSON.stringify(t.args, null, 2)}
                        </pre>
                      </div>
                      <div>
                        <span className="text-emerald-400 font-semibold">
                          Result (PostgreSQL via Prisma):
                        </span>
                        <pre className="mt-0.5 max-h-60 overflow-y-auto whitespace-pre-wrap">
                          {JSON.stringify(t.result, null, 2)}
                        </pre>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

export function ExecutiveAnalystView({
  geminiConfigured,
  configuredModel,
  toolSummaries,
}: ExecutiveAnalystViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [interactionId, setInteractionId] = useState<string | null>(null);
  const [showToolsCatalog, setShowToolsCatalog] = useState(false);

  async function sendQuestion(text: string) {
    const clean = text.trim();
    if (!clean || busy) return;

    setError(null);
    setBusy(true);
    setInput("");

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: clean,
    };
    setMessages((prev) => [...prev, userMsg]);

    try {
      const res = await fetch("/api/ai/analyst", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: clean,
          previousInteractionId: interactionId,
        }),
      });
      const data = (await res.json()) as AnalystAgentResponse & { error?: string };
      if (!res.ok) {
        setError(data.error || "Falha ao consultar o Agente Analista.");
        return;
      }

      if (data.interactionId) {
        setInteractionId(data.interactionId);
      }

      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: data.answer,
        meta: {
          mode: data.mode,
          model: data.model,
          totalDurationMs: data.totalDurationMs,
          usage: data.usage,
          toolTrace: data.toolTrace,
        },
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch {
      setError("Erro de comunicação com o servidor.");
    } finally {
      setBusy(false);
    }
  }

  function handleResetConversation() {
    setMessages([]);
    setInteractionId(null);
    setError(null);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
              <Sparkles className="h-6 w-6 text-indigo-600" />
              Agente Analista da Gestão (IA)
            </h1>
            <Badge variant={geminiConfigured ? "success" : "warning"}>
              {geminiConfigured
                ? `Gemini Ativo (${configuredModel})`
                : "Modo Estudo Local (sem GEMINI_API_KEY)"}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Faça perguntas em linguagem natural sobre a operação. O agente decide quais ferramentas
            somente-leitura chamar no PostgreSQL e exibe o <strong>Raio-X</strong> completo de cada
            consulta.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowToolsCatalog((v) => !v)}
          >
            <Database className="h-4 w-4" />
            Ferramentas ({toolSummaries.length})
          </Button>
          {messages.length > 0 && (
            <Button type="button" variant="outline" size="sm" onClick={handleResetConversation}>
              <RotateCcw className="h-4 w-4" />
              Nova conversa
            </Button>
          )}
        </div>
      </div>

      {!geminiConfigured && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 space-y-1">
          <p className="font-semibold">
            Modo Estudo Local ativo — as 6 ferramentas reais do PostgreSQL já estão funcionando!
          </p>
          <p>
            Para ativar o raciocínio livre multi-turno com o modelo{" "}
            <code className="font-mono bg-white px-1 rounded">{configuredModel}</code>, adicione{" "}
            <code className="font-mono bg-white px-1 rounded">GEMINI_API_KEY=&quot;sua-chave&quot;</code> no
            arquivo <code className="font-mono bg-white px-1 rounded">.env</code> local e reinicie o
            servidor.
          </p>
        </div>
      )}

      {showToolsCatalog && (
        <Card className="border-indigo-200 bg-indigo-50/30">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2 text-indigo-950">
              <Wrench className="h-4 w-4 text-indigo-600" />
              Catálogo de Ferramentas Somente-Leitura (Function Calling)
            </CardTitle>
            <CardDescription className="text-xs">
              Nenhuma ferramenta executa escrita nem SQL livre — todas usam queries Prisma auditadas.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
            {toolSummaries.map((tool) => (
              <div key={tool.name} className="rounded-md border bg-white p-2.5">
                <p className="font-mono font-bold text-indigo-700">{tool.name}()</p>
                <p className="text-slate-600 mt-0.5 leading-snug">{tool.description}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Perguntas sugeridas */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Perguntas sugeridas para estudar o comportamento</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={busy}
              onClick={() => void sendQuestion(q)}
              className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:border-indigo-400 hover:bg-indigo-50/60 hover:text-indigo-900 transition-colors text-left disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </CardContent>
      </Card>

      {/* Conversa */}
      <Card>
        <CardContent className="p-4 sm:p-6 space-y-4">
          {messages.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Bot className="h-10 w-10 text-indigo-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-800">
                Escolha uma sugestão acima ou faça uma pergunta sobre a carteira TBME
              </p>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Você poderá expandir o <strong>Raio-X do Agente</strong> em cada resposta para ver
                exatamente quais ferramentas foram escolhidas, os argumentos passados e o JSON
                retornado pelo PostgreSQL.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={cn(
                    "flex flex-col",
                    m.role === "user" ? "items-end" : "items-start"
                  )}
                >
                  <div
                    className={cn(
                      "max-w-3xl rounded-xl px-4 py-3",
                      m.role === "user"
                        ? "bg-primary text-primary-foreground text-sm"
                        : "w-full border border-slate-200 bg-white shadow-sm"
                    )}
                  >
                    {m.role === "user" ? (
                      <p className="whitespace-pre-wrap">{m.content}</p>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 mb-2 pb-1.5 border-b border-slate-100">
                          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-100 text-indigo-700">
                            <Bot className="h-3.5 w-3.5" />
                          </span>
                          <span className="text-xs font-bold text-slate-800">
                            Agente Analista TBME
                          </span>
                          {m.meta && (
                            <Badge variant={m.meta.mode === "gemini" ? "info" : "neutral"}>
                              {m.meta.mode === "gemini" ? "Gemini Live" : "Local Demo"}
                            </Badge>
                          )}
                        </div>
                        <FormattedAgentText text={m.content} />
                        {m.meta && (
                          <ToolTraceInspector toolTrace={m.meta.toolTrace} meta={m.meta} />
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}

              {busy && (
                <div className="flex items-center gap-2 text-xs text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-2.5 w-fit">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Consultando ferramentas no PostgreSQL e elaborando análise...
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion(input);
            }}
            className="flex flex-col sm:flex-row gap-2 pt-3 border-t"
          >
            <Textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendQuestion(input);
                }
              }}
              placeholder="Pergunte sobre fábricas, vendedores, gargalos, SLA ou digite um protocolo (ex.: TBME-2026-000001)..."
              className="flex-1 resize-none"
              disabled={busy}
            />
            <Button type="submit" disabled={busy || !input.trim()} className="sm:self-end">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Perguntar
            </Button>
          </form>

          <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1">
            <span>Todas as consultas são registradas na Trilha de Auditoria (`AI_ANALYST_QUERY`).</span>
            <Link href="/dashboard" className="text-primary hover:underline">
              ← Voltar ao Painel
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
