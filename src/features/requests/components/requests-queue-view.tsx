"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RequestPriority, RequestStatus } from "@prisma/client";
import {
  Clock,
  Paperclip,
  PlusCircle,
  Search,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
} from "lucide-react";
import { SessionUser, canCreateRequest, isSeller } from "@/lib/rbac";
import { cn, formatCountdown, formatDateTimeBR } from "@/lib/utils";
import {
  PRIORITY_BADGE_VARIANT,
  PRIORITY_LABELS,
  SELLER_STATUS_LABELS,
  STATUS_BADGE_VARIANT,
  STATUS_LABELS,
  isTerminalStatus,
} from "@/features/requests/state-machine";
import { ListRequestsQuery } from "@/features/requests/schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface QueueItem {
  id: string;
  protocol: string;
  title: string;
  clientName: string;
  orderNumber: string | null;
  status: RequestStatus;
  priority: RequestPriority;
  dueAt: string;
  createdAt: string;
  hasUnreadFactoryReply: boolean;
  lastFactoryReplyAt: string | null;
  factory: { id: string; name: string };
  type: { id: string; name: string };
  seller: { id: string; name: string };
  assignee: { id: string; name: string } | null;
  _count: { attachments: number; events: number };
}

interface RequestsQueueViewProps {
  user: SessionUser;
  initialQuery: ListRequestsQuery;
  data: {
    items: QueueItem[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
  factories: { id: string; name: string }[];
  sellers: { id: string; name: string }[];
  assignees: { id: string; name: string }[];
}

export function RequestsQueueView({
  user,
  initialQuery,
  data,
  factories,
  sellers,
  assignees,
}: RequestsQueueViewProps) {
  const router = useRouter();
  const sellerView = isSeller(user.role);

  const [search, setSearch] = useState(initialQuery.q ?? "");

  function navigateWith(updates: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = {
      q: initialQuery.q,
      status: initialQuery.status,
      factoryId: initialQuery.factoryId,
      sellerId: initialQuery.sellerId,
      assigneeId: initialQuery.assigneeId,
      priority: initialQuery.priority,
      quickView: initialQuery.quickView,
      sortBy: initialQuery.sortBy,
      sortDir: initialQuery.sortDir,
      page: "1",
      ...updates,
    };

    for (const [k, v] of Object.entries(merged)) {
      if (v && v !== "" && !(k === "page" && v === "1")) {
        params.set(k, v);
      }
    }
    const qs = params.toString();
    router.push(qs ? `/solicitacoes?${qs}` : "/solicitacoes");
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    navigateWith({ q: search.trim() || undefined, page: "1" });
  }

  const quickViews: { key: ListRequestsQuery["quickView"]; label: string }[] = sellerView
    ? [
        { key: undefined, label: "Todas" },
        { key: "aguardando_vendedor", label: "Precisam da minha resposta" },
        { key: "aguardando_fabrica", label: "Aguardando fábrica" },
        { key: "vencidas", label: "Prazo vencido" },
      ]
    : [
        { key: undefined, label: "Todas" },
        { key: "minhas", label: "Minhas" },
        { key: "sem_responsavel", label: "Sem responsável" },
        { key: "vencidas", label: "Vencidas" },
        { key: "vencendo_hoje", label: "Vencendo hoje" },
        { key: "retorno_fabrica", label: "Retorno da fábrica" },
        { key: "aguardando_fabrica", label: "Aguardando fábrica" },
        { key: "aguardando_vendedor", label: "Aguardando vendedor" },
      ];

  function renderSlaPill(item: QueueItem) {
    if (isTerminalStatus(item.status)) {
      return <span className="text-xs text-muted-foreground">Encerrada</span>;
    }
    const cd = formatCountdown(item.dueAt);
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
          cd.urgency === "overdue" && "bg-red-100 text-red-800",
          cd.urgency === "warning" && "bg-amber-100 text-amber-800",
          cd.urgency === "ok" && "bg-emerald-100 text-emerald-800"
        )}
      >
        <Clock className="h-3 w-3" />
        {cd.label}
      </span>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {sellerView ? "Minhas Solicitações" : "Fila de Solicitações"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {data.total} {data.total === 1 ? "solicitação encontrada" : "solicitações encontradas"}
          </p>
        </div>
        {canCreateRequest(user.role) && (
          <Button asChild>
            <Link href="/solicitacoes/nova">
              <PlusCircle className="h-4 w-4" />
              Nova Solicitação
            </Link>
          </Button>
        )}
      </div>

      {/* Visões rápidas */}
      <div className="flex flex-wrap gap-2">
        {quickViews.map((qv) => {
          const active = (initialQuery.quickView ?? undefined) === qv.key;
          return (
            <button
              key={qv.label}
              type="button"
              onClick={() => navigateWith({ quickView: qv.key, status: undefined })}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              )}
            >
              {qv.label}
            </button>
          );
        })}
      </div>

      {/* Filtros e Busca */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por protocolo, cliente, nº do pedido ou título..."
                className="pl-9"
              />
            </div>
            <Button type="submit" variant="secondary">
              Buscar
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setSearch("");
                router.push("/solicitacoes");
              }}
              title="Limpar filtros"
            >
              <RotateCcw className="h-4 w-4" />
              Limpar
            </Button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <Select
              aria-label="Filtrar por status"
              value={initialQuery.status ?? ""}
              onChange={(e) =>
                navigateWith({ status: e.target.value || undefined, quickView: undefined })
              }
            >
              <option value="">Todos os status</option>
              {Object.values(RequestStatus).map((st) => (
                <option key={st} value={st}>
                  {sellerView ? SELLER_STATUS_LABELS[st] : STATUS_LABELS[st]}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filtrar por fábrica"
              value={initialQuery.factoryId ?? ""}
              onChange={(e) => navigateWith({ factoryId: e.target.value || undefined })}
            >
              <option value="">Todas as fábricas</option>
              {factories.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filtrar por prioridade"
              value={initialQuery.priority ?? ""}
              onChange={(e) => navigateWith({ priority: e.target.value || undefined })}
            >
              <option value="">Todas as prioridades</option>
              {Object.values(RequestPriority).map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </option>
              ))}
            </Select>

            {!sellerView && (
              <>
                <Select
                  aria-label="Filtrar por vendedor"
                  value={initialQuery.sellerId ?? ""}
                  onChange={(e) => navigateWith({ sellerId: e.target.value || undefined })}
                >
                  <option value="">Todos os vendedores</option>
                  {sellers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>

                <Select
                  aria-label="Filtrar por responsável"
                  value={initialQuery.assigneeId ?? ""}
                  onChange={(e) => navigateWith({ assigneeId: e.target.value || undefined })}
                >
                  <option value="">Todos os responsáveis</option>
                  {assignees.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Lista responsiva */}
      {data.items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Nenhuma solicitação encontrada com os filtros atuais.
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="space-y-3 md:hidden">
            {data.items.map((item) => (
              <Link
                key={item.id}
                href={`/solicitacoes/${item.id}`}
                className="block rounded-lg border bg-white p-4 shadow-sm hover:border-primary/50 transition-colors space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-primary">{item.protocol}</span>
                  <div className="flex items-center gap-1.5">
                    {!sellerView && item.hasUnreadFactoryReply && (
                      <Badge variant="teal">Novo retorno</Badge>
                    )}
                    <Badge variant={STATUS_BADGE_VARIANT[item.status]}>
                      {sellerView ? SELLER_STATUS_LABELS[item.status] : STATUS_LABELS[item.status]}
                    </Badge>
                  </div>
                </div>
                <div>
                  <p className="font-semibold text-slate-900 text-sm">{item.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {item.factory.name} • {item.clientName}
                    {item.orderNumber ? ` • ${item.orderNumber}` : ""}
                  </p>
                </div>
                <div className="flex items-center justify-between pt-1">
                  {renderSlaPill(item)}
                  <Badge variant={PRIORITY_BADGE_VARIANT[item.priority]}>
                    {PRIORITY_LABELS[item.priority]}
                  </Badge>
                </div>
              </Link>
            ))}
          </div>

          {/* Desktop Table */}
          <Card className="hidden md:block overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Protocolo</TableHead>
                  <TableHead>Solicitação / Cliente</TableHead>
                  <TableHead>Fábrica</TableHead>
                  {!sellerView && <TableHead>Vendedor</TableHead>}
                  {!sellerView && <TableHead>Responsável</TableHead>}
                  <TableHead>Status</TableHead>
                  <TableHead>Prioridade</TableHead>
                  <TableHead>Prazo (SLA)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="whitespace-nowrap">
                      <Link
                        href={`/solicitacoes/${item.id}`}
                        className="font-mono text-xs font-bold text-primary hover:underline"
                      >
                        {item.protocol}
                      </Link>
                      {item._count.attachments > 0 && (
                        <span className="ml-1.5 inline-flex items-center text-xs text-muted-foreground">
                          <Paperclip className="h-3 w-3 mr-0.5" />
                          {item._count.attachments}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Link
                        href={`/solicitacoes/${item.id}`}
                        className="font-medium text-slate-900 hover:text-primary block max-w-xs truncate"
                      >
                        {item.title}
                      </Link>
                      <span className="text-xs text-muted-foreground block truncate max-w-xs">
                        {item.clientName}
                        {item.orderNumber ? ` • Pedido ${item.orderNumber}` : ""}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">{item.factory.name}</TableCell>
                    {!sellerView && (
                      <TableCell className="whitespace-nowrap text-sm">
                        {item.seller.name}
                      </TableCell>
                    )}
                    {!sellerView && (
                      <TableCell className="whitespace-nowrap text-sm">
                        {item.assignee?.name ?? (
                          <span className="text-xs italic text-amber-700">Sem responsável</span>
                        )}
                      </TableCell>
                    )}
                    <TableCell className="whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        <Badge variant={STATUS_BADGE_VARIANT[item.status]}>
                          {sellerView
                            ? SELLER_STATUS_LABELS[item.status]
                            : STATUS_LABELS[item.status]}
                        </Badge>
                        {!sellerView && item.hasUnreadFactoryReply && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700">
                            <span className="h-1.5 w-1.5 rounded-full bg-teal-600" />
                            Retorno não conferido
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Badge variant={PRIORITY_BADGE_VARIANT[item.priority]}>
                        {PRIORITY_LABELS[item.priority]}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="space-y-0.5">
                        {renderSlaPill(item)}
                        <p className="text-[11px] text-muted-foreground">
                          {formatDateTimeBR(item.dueAt)}
                        </p>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          {/* Paginação */}
          <div className="flex items-center justify-between">
            <p className="text-xs text-muted-foreground">
              Página {data.page} de {data.totalPages} ({data.total} registros)
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={data.page <= 1}
                onClick={() => navigateWith({ page: String(data.page - 1) })}
              >
                <ChevronLeft className="h-4 w-4" />
                Anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={data.page >= data.totalPages}
                onClick={() => navigateWith({ page: String(data.page + 1) })}
              >
                Próxima
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
