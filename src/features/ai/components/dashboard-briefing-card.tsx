"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, ChevronRight, Loader2, Sparkles, Wrench } from "lucide-react";
import type { AnalystAgentResponse } from "@/features/ai/analyst-agent";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormattedAgentText } from "./formatted-agent-text";

export function DashboardBriefingCard() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalystAgentResponse | null>(null);
  const [showTrace, setShowTrace] = useState(false);

  async function handleGenerate() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/briefing", { method: "POST" });
      const data = (await res.json()) as AnalystAgentResponse & { error?: string };
      if (!res.ok) {
        setError(data.error || "Não foi possível gerar o briefing.");
        return;
      }
      setResult(data);
    } catch {
      setError("Erro de rede ao consultar o Agente Analista.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="border-indigo-200 bg-gradient-to-br from-indigo-50/50 via-white to-sky-50/40">
      <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3">
        <div>
          <CardTitle className="text-base flex items-center gap-2 text-indigo-950">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            Briefing Executivo IA (Agente Analista)
          </CardTitle>
          <CardDescription>
            Analisa KPIs, tempo de resposta das fábricas, carga da equipe e gargalos vencidos em
            tempo real.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button size="sm" onClick={() => void handleGenerate()} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {result ? "Atualizar Briefing" : "Gerar Briefing Executivo"}
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/analista">
              Perguntar aos Dados
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </CardHeader>

      {(error || result) && (
        <CardContent className="pt-0 space-y-3">
          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          {result && (
            <div className="rounded-lg border bg-white p-4 space-y-3 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b">
                <div className="flex items-center gap-2">
                  <Badge variant={result.mode === "gemini" ? "info" : "warning"}>
                    {result.mode === "gemini"
                      ? `Gemini (${result.model})`
                      : "Modo Estudo Local (sem GEMINI_API_KEY)"}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {result.toolTrace.length} ferramentas consultadas em {result.totalDurationMs}ms
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTrace((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-indigo-700 hover:underline"
                >
                  {showTrace ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  <Wrench className="h-3 w-3" />
                  Ver ferramentas
                </button>
              </div>

              <FormattedAgentText text={result.answer} />

              {showTrace && (
                <div className="rounded border bg-slate-50 p-2.5 space-y-1.5 text-xs">
                  {result.toolTrace.map((t, i) => (
                    <div key={`${t.name}-${i}`} className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-indigo-700">
                        {i + 1}. {t.name}()
                      </span>
                      <span className="text-slate-600 truncate flex-1">{t.summary}</span>
                      <span className="text-muted-foreground shrink-0">{t.durationMs}ms</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}
