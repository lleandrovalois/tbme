"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { RequestPriority, UserRole } from "@prisma/client";
import { CheckCircle2, Loader2, Paperclip, Upload, X } from "lucide-react";
import { SessionUser } from "@/lib/rbac";
import { formatDateTimeBR } from "@/lib/utils";
import { CreateRequestInput, createRequestSchema } from "@/features/requests/schemas";
import { PRIORITY_LABELS } from "@/features/requests/state-machine";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface NewRequestFormProps {
  user: SessionUser;
  factories: { id: string; name: string }[];
  types: { id: string; name: string; defaultSlaHours: number }[];
  sellers: { id: string; name: string }[];
}

export function NewRequestForm({ user, factories, types, sellers }: NewRequestFormProps) {
  const isBackoffice = user.role !== UserRole.VENDEDOR;
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{
    id: string;
    protocol: string;
    dueAt: string;
    uploadErrors: string[];
  } | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CreateRequestInput>({
    resolver: zodResolver(createRequestSchema),
    defaultValues: {
      priority: RequestPriority.NORMAL,
    },
  });

  async function onSubmit(values: CreateRequestInput) {
    setError(null);
    const res = await fetch("/api/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });

    const data = (await res.json()) as {
      id?: string;
      protocol?: string;
      dueAt?: string;
      error?: string;
    };

    if (!res.ok || !data.id || !data.protocol) {
      setError(data.error || "Não foi possível registrar a solicitação.");
      return;
    }

    const uploadErrors: string[] = [];
    for (const file of files) {
      const fd = new FormData();
      fd.append("file", file);
      const up = await fetch(`/api/requests/${data.id}/attachments`, {
        method: "POST",
        body: fd,
      });
      if (!up.ok) {
        const errBody = (await up.json()) as { error?: string };
        uploadErrors.push(`${file.name}: ${errBody.error || "falha no envio"}`);
      }
    }

    setCreated({
      id: data.id,
      protocol: data.protocol,
      dueAt: data.dueAt || "",
      uploadErrors,
    });
  }

  if (created) {
    return (
      <Card className="border-emerald-200 bg-emerald-50/40">
        <CardHeader>
          <div className="flex items-center gap-2 text-emerald-700">
            <CheckCircle2 className="h-6 w-6" />
            <CardTitle>Solicitação registrada com sucesso!</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg bg-white border p-4 space-y-1">
            <p className="text-xs uppercase text-muted-foreground font-semibold">Protocolo</p>
            <p className="text-2xl font-mono font-bold text-primary">{created.protocol}</p>
            <p className="text-xs text-muted-foreground">
              Prazo previsto (SLA): <strong>{formatDateTimeBR(created.dueAt)}</strong>
            </p>
          </div>

          {created.uploadErrors.length > 0 && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              <p className="font-semibold">Atenção com anexos:</p>
              <ul className="list-disc pl-4 mt-1">
                {created.uploadErrors.map((msg) => (
                  <li key={msg}>{msg}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2">
            <Button asChild className="flex-1">
              <Link href={`/solicitacoes/${created.id}`}>Acompanhar solicitação</Link>
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setCreated(null);
                setFiles([]);
              }}
            >
              Abrir outra
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="p-5">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {error}
            </div>
          )}

          {isBackoffice && (
            <div className="space-y-1.5">
              <Label htmlFor="sellerId">Vendedor (em nome de) *</Label>
              <Select id="sellerId" {...register("sellerId")}>
                <option value="">Selecione o vendedor...</option>
                {sellers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
              {errors.sellerId && <p className="text-xs text-red-600">{errors.sellerId.message}</p>}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="factoryId">Fábrica / Representada *</Label>
              <Select id="factoryId" {...register("factoryId")}>
                <option value="">Selecione a fábrica...</option>
                {factories.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </Select>
              {errors.factoryId && (
                <p className="text-xs text-red-600">{errors.factoryId.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="typeId">Tipo de Solicitação *</Label>
              <Select id="typeId" {...register("typeId")}>
                <option value="">Selecione o tipo...</option>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} (SLA padrão {t.defaultSlaHours}h)
                  </option>
                ))}
              </Select>
              {errors.typeId && <p className="text-xs text-red-600">{errors.typeId.message}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="clientName">Cliente *</Label>
              <Input
                id="clientName"
                placeholder="Ex.: Lojas Primavera Ltda"
                {...register("clientName")}
              />
              {errors.clientName && (
                <p className="text-xs text-red-600">{errors.clientName.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="orderNumber">Nº do Pedido (opcional)</Label>
              <Input id="orderNumber" placeholder="Ex.: PED-2026-4190" {...register("orderNumber")} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2 space-y-1.5">
              <Label htmlFor="title">Título resumido *</Label>
              <Input
                id="title"
                placeholder="Ex.: Alterar grade do item 1234 (M para G)"
                {...register("title")}
              />
              {errors.title && <p className="text-xs text-red-600">{errors.title.message}</p>}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="priority">Prioridade</Label>
              <Select id="priority" {...register("priority")}>
                {Object.values(RequestPriority).map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABELS[p]}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="description">Descrição detalhada *</Label>
            <Textarea
              id="description"
              rows={4}
              placeholder="Descreva exatamente o que precisa ser alterado, referências, quantidades, prazo desejado ou condição negociada..."
              {...register("description")}
            />
            {errors.description && (
              <p className="text-xs text-red-600">{errors.description.message}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="attachments">Anexos (fotos, PDF, planilhas — até 10 MB)</Label>
            <label
              htmlFor="attachments"
              className="flex items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-sm text-slate-600 cursor-pointer hover:bg-slate-100 transition-colors"
            >
              <Upload className="h-4 w-4" />
              <span>Toque para anexar comprovante ou foto</span>
              <input
                id="attachments"
                type="file"
                multiple
                accept=".pdf,image/*,.txt,.csv,.xls,.xlsx"
                className="sr-only"
                onChange={(e) => {
                  const list = Array.from(e.target.files ?? []);
                  if (list.length > 0) setFiles((prev) => [...prev, ...list]);
                  e.target.value = "";
                }}
              />
            </label>
            {files.length > 0 && (
              <ul className="space-y-1">
                {files.map((f, idx) => (
                  <li
                    key={`${f.name}-${idx}`}
                    className="flex items-center justify-between rounded bg-slate-100 px-3 py-1.5 text-xs"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <Paperclip className="h-3.5 w-3.5 shrink-0" />
                      {f.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-slate-500 hover:text-red-600"
                      aria-label={`Remover ${f.name}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <Button type="button" variant="outline" asChild>
              <Link href="/solicitacoes">Cancelar</Link>
            </Button>
            <Button type="submit" size="lg" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Registrar Solicitação
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
