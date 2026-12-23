"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RequestStatus } from "@prisma/client";
import { Database, Download, FileSpreadsheet, Filter } from "lucide-react";
import { ReportFilter, ReportRow } from "@/features/reports/service";
import { STATUS_BADGE_VARIANT, STATUS_LABELS } from "@/features/requests/state-machine";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface ReportsViewProps {
  filters: ReportFilter;
  rows: ReportRow[];
  factories: { id: string; name: string }[];
  sellers: { id: string; name: string }[];
  types: { id: string; name: string }[];
  canExportBackup: boolean;
}

export function ReportsView({
  filters,
  rows,
  factories,
  sellers,
  types,
  canExportBackup,
}: ReportsViewProps) {
  const router = useRouter();
  const [startDate, setStartDate] = useState(filters.startDate ?? "");
  const [endDate, setEndDate] = useState(filters.endDate ?? "");
  const [factoryId, setFactoryId] = useState(filters.factoryId ?? "");
  const [sellerId, setSellerId] = useState(filters.sellerId ?? "");
  const [typeId, setTypeId] = useState(filters.typeId ?? "");
  const [status, setStatus] = useState(filters.status ?? "");

  function buildQueryString(extra?: Record<string, string>) {
    const params = new URLSearchParams();
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
    if (factoryId) params.set("factoryId", factoryId);
    if (sellerId) params.set("sellerId", sellerId);
    if (typeId) params.set("typeId", typeId);
    if (status) params.set("status", status);
    if (extra) {
      for (const [k, v] of Object.entries(extra)) params.set(k, v);
    }
    return params.toString();
  }

  function applyFilters(e: React.FormEvent) {
    e.preventDefault();
    const qs = buildQueryString();
    router.push(qs ? `/relatorios?${qs}` : "/relatorios");
  }

  const csvUrl = `/api/reports/export?${buildQueryString({ format: "csv" })}`;
  const xlsxUrl = `/api/reports/export?${buildQueryString({ format: "xlsx" })}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Relatórios e Exportação
          </h1>
          <p className="text-sm text-muted-foreground">
            {rows.length} {rows.length === 1 ? "registro" : "registros"} correspondem aos filtros
            selecionados.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <a href={csvUrl} download>
              <Download className="h-4 w-4" />
              Exportar CSV
            </a>
          </Button>
          <Button asChild size="sm">
            <a href={xlsxUrl} download>
              <FileSpreadsheet className="h-4 w-4" />
              Exportar XLSX
            </a>
          </Button>
          {canExportBackup && (
            <Button asChild variant="secondary" size="sm">
              <a href="/api/admin/backup" download>
                <Database className="h-4 w-4" />
                Backup Lógico (JSON)
              </a>
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Filter className="h-4 w-4" />
            Filtros do relatório
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={applyFilters}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
          >
            <div className="space-y-1">
              <Label htmlFor="startDate">Data inicial</Label>
              <Input
                id="startDate"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="endDate">Data final</Label>
              <Input
                id="endDate"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="factoryId">Fábrica</Label>
              <Select
                id="factoryId"
                value={factoryId}
                onChange={(e) => setFactoryId(e.target.value)}
              >
                <option value="">Todas</option>
                {factories.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="sellerId">Vendedor</Label>
              <Select id="sellerId" value={sellerId} onChange={(e) => setSellerId(e.target.value)}>
                <option value="">Todos</option>
                {sellers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="typeId">Tipo</Label>
              <Select id="typeId" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
                <option value="">Todos</option>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="status">Status</Label>
              <Select id="status" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Todos</option>
                {Object.values(RequestStatus).map((st) => (
                  <option key={st} value={st}>
                    {STATUS_LABELS[st]}
                  </option>
                ))}
              </Select>
            </div>
            <div className="sm:col-span-2 lg:col-span-6 flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setStartDate("");
                  setEndDate("");
                  setFactoryId("");
                  setSellerId("");
                  setTypeId("");
                  setStatus("");
                  router.push("/relatorios");
                }}
              >
                Limpar
              </Button>
              <Button type="submit">Aplicar filtros</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Protocolo</TableHead>
              <TableHead>Abertura</TableHead>
              <TableHead>Fábrica</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Vendedor</TableHead>
              <TableHead>Cliente / Pedido</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Prazo SLA</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                  Nenhum registro encontrado para os filtros informados.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap">
                    <Link
                      href={`/solicitacoes/${r.id}`}
                      className="font-mono text-xs font-bold text-primary hover:underline"
                    >
                      {r.protocol}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{r.createdAt}</TableCell>
                  <TableCell className="whitespace-nowrap text-sm">{r.factory}</TableCell>
                  <TableCell className="text-sm">{r.type}</TableCell>
                  <TableCell className="whitespace-nowrap text-sm">{r.seller}</TableCell>
                  <TableCell>
                    <span className="block text-sm font-medium">{r.clientName}</span>
                    {r.orderNumber && (
                      <span className="text-xs text-muted-foreground">{r.orderNumber}</span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Badge variant={STATUS_BADGE_VARIANT[r.statusRaw]}>{r.status}</Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{r.dueAt}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
