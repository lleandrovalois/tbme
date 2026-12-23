"use client";

import Link from "next/link";
import { RequestStatus } from "@prisma/client";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  FolderOpen,
  Timer,
  UserCheck,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatCountdown, formatDateTimeBR } from "@/lib/utils";
import { STATUS_BADGE_VARIANT, STATUS_LABELS } from "@/features/requests/state-machine";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface DashboardData {
  kpis: {
    openCount: number;
    overdueCount: number;
    dueTodayCount: number;
    awaitingFactoryCount: number;
    awaitingSellerCount: number;
    completedThisMonth: number;
    avgCompletionHours: number;
  };
  charts: {
    byStatus: { status: RequestStatus; label: string; count: number }[];
    byFactory: { name: string; count: number }[];
    bySeller: { name: string; count: number }[];
    weekly: { week: string; abertas: number; concluidas: number }[];
  };
  oldestOverdue: {
    id: string;
    protocol: string;
    title: string;
    clientName: string;
    status: RequestStatus;
    dueAt: string;
    factoryName: string;
    sellerName: string;
    assigneeName: string;
  }[];
}

export function DashboardView({ data }: { data: DashboardData }) {
  const { kpis, charts, oldestOverdue } = data;

  const cards = [
    {
      label: "Abertas",
      value: kpis.openCount,
      icon: FolderOpen,
      tone: "text-blue-700 bg-blue-50",
      href: "/solicitacoes",
    },
    {
      label: "Vencidas (SLA)",
      value: kpis.overdueCount,
      icon: AlertTriangle,
      tone: "text-red-700 bg-red-50",
      href: "/solicitacoes?quickView=vencidas",
    },
    {
      label: "Vencendo hoje",
      value: kpis.dueTodayCount,
      icon: Clock,
      tone: "text-amber-700 bg-amber-50",
      href: "/solicitacoes?quickView=vencendo_hoje",
    },
    {
      label: "Aguardando fábrica",
      value: kpis.awaitingFactoryCount,
      icon: Building2,
      tone: "text-indigo-700 bg-indigo-50",
      href: "/solicitacoes?quickView=aguardando_fabrica",
    },
    {
      label: "Aguardando vendedor",
      value: kpis.awaitingSellerCount,
      icon: UserCheck,
      tone: "text-purple-700 bg-purple-50",
      href: "/solicitacoes?quickView=aguardando_vendedor",
    },
    {
      label: "Concluídas no mês",
      value: kpis.completedThisMonth,
      icon: CheckCircle2,
      tone: "text-emerald-700 bg-emerald-50",
      href: "/solicitacoes?status=CONCLUIDA",
    },
    {
      label: "Tempo médio conclusão",
      value: `${kpis.avgCompletionHours}h`,
      icon: Timer,
      tone: "text-slate-700 bg-slate-100",
      href: "/relatorios",
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Painel da Gestão</h1>
        <p className="text-sm text-muted-foreground">
          Visão contínua de pendências, prazos vencidos e gargalos por fábrica e vendedor.
        </p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <Link key={c.label} href={c.href}>
              <Card className="hover:border-primary/40 transition-colors h-full">
                <CardContent className="p-4 flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground leading-tight">
                      {c.label}
                    </span>
                    <span className={`rounded-md p-1.5 ${c.tone}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                  </div>
                  <p className="text-2xl font-bold text-slate-900">{c.value}</p>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      {/* Gráficos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Solicitações por Fábrica</CardTitle>
            <CardDescription>Volume total acumulado por representada.</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.byFactory} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" name="Solicitações" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Solicitações por Vendedor</CardTitle>
            <CardDescription>Demandas registradas por representante comercial.</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.bySeller} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" name="Solicitações" fill="#0f766e" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Distribuição por Status</CardTitle>
            <CardDescription>Situação atual de toda a carteira.</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={charts.byStatus}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 20, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
                <YAxis dataKey="label" type="category" width={135} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" name="Quantidade" fill="#4f46e5" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Evolução Semanal (últimas 8 semanas)</CardTitle>
            <CardDescription>Comparativo de entradas vs. conclusões.</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={charts.weekly} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="week" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="abertas"
                  name="Abertas"
                  stroke="#1d4ed8"
                  strokeWidth={2}
                />
                <Line
                  type="monotone"
                  dataKey="concluidas"
                  name="Concluídas"
                  stroke="#059669"
                  strokeWidth={2}
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Gargalos: vencidas mais antigas */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2 text-red-700">
            <AlertTriangle className="h-4 w-4" />
            Gargalos — Solicitações Vencidas Mais Antigas
          </CardTitle>
          <CardDescription>
            Priorize a cobrança às fábricas ou o destravamento das pendências abaixo.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {oldestOverdue.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4">
              Nenhuma solicitação vencida no momento.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Protocolo</TableHead>
                  <TableHead>Solicitação / Cliente</TableHead>
                  <TableHead>Fábrica</TableHead>
                  <TableHead>Vendedor</TableHead>
                  <TableHead>Responsável</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Atraso</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {oldestOverdue.map((r) => {
                  const cd = formatCountdown(r.dueAt);
                  return (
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
                      <TableCell>{r.factoryName}</TableCell>
                      <TableCell>{r.sellerName}</TableCell>
                      <TableCell>{r.assigneeName}</TableCell>
                      <TableCell>
                        <Badge variant={STATUS_BADGE_VARIANT[r.status]}>
                          {STATUS_LABELS[r.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <span className="rounded-full bg-red-100 text-red-800 px-2 py-0.5 text-xs font-semibold">
                          {cd.label}
                        </span>
                        <span className="block text-[11px] text-muted-foreground mt-0.5">
                          {formatDateTimeBR(r.dueAt)}
                        </span>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
