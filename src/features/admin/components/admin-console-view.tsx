"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EmailStatus, UserRole } from "@prisma/client";
import {
  Building2,
  Database,
  FileText,
  History,
  Loader2,
  Mail,
  Play,
  Plus,
  Save,
  Settings,
  Trash2,
  Users,
} from "lucide-react";
import { ROLE_LABELS } from "@/lib/rbac";
import { cn, formatDateTimeBR } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type TabId = "factories" | "types" | "users" | "templates" | "settings" | "emails" | "audit";

interface AdminConsoleProps {
  factories: {
    id: string;
    name: string;
    formalizationEmail: string;
    contactName: string | null;
    contactPhone: string | null;
    active: boolean;
  }[];
  types: {
    id: string;
    name: string;
    description: string | null;
    defaultSlaHours: number;
    active: boolean;
  }[];
  slaRules: {
    id: string;
    slaHours: number;
    requestType: { id: string; name: string };
    factory: { id: string; name: string } | null;
  }[];
  users: {
    id: string;
    name: string;
    email: string;
    role: UserRole;
    active: boolean;
    createdAt: string;
  }[];
  templates: {
    id: string;
    key: string;
    name: string;
    subject: string;
    body: string;
  }[];
  settings: {
    key: string;
    value: string;
    description: string | null;
  }[];
  emailLogs: {
    id: string;
    to: string;
    subject: string;
    body: string;
    status: EmailStatus;
    error: string | null;
    createdAt: string;
    request: { id: string; protocol: string } | null;
  }[];
  auditLogs: {
    id: string;
    action: string;
    entity: string;
    entityId: string | null;
    details: string | null;
    ip: string | null;
    createdAt: string;
    user: { name: string; email: string } | null;
  }[];
  jobRuns: {
    id: string;
    jobName: string;
    status: string;
    summary: string | null;
    error: string | null;
    startedAt: string;
    finishedAt: string | null;
  }[];
}

export function AdminConsoleView(props: AdminConsoleProps) {
  const router = useRouter();
  const [tab, setTab] = useState<TabId>("factories");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // New Factory form
  const [fName, setFName] = useState("");
  const [fEmail, setFEmail] = useState("");
  const [fContact, setFContact] = useState("");
  const [fPhone, setFPhone] = useState("");

  // New RequestType form
  const [tName, setTName] = useState("");
  const [tDesc, setTDesc] = useState("");
  const [tSla, setTSla] = useState("24");

  // New SLA rule form
  const [ruleTypeId, setRuleTypeId] = useState(props.types[0]?.id ?? "");
  const [ruleFactoryId, setRuleFactoryId] = useState(props.factories[0]?.id ?? "");
  const [ruleHours, setRuleHours] = useState("12");

  // New User form
  const [uName, setUName] = useState("");
  const [uEmail, setUEmail] = useState("");
  const [uPassword, setUPassword] = useState("");
  const [uRole, setURole] = useState<UserRole>(UserRole.VENDEDOR);

  // Settings form state
  const [settingsState, setSettingsState] = useState<Record<string, string>>(
    Object.fromEntries(props.settings.map((s) => [s.key, s.value]))
  );

  // Templates state
  const [templatesState, setTemplatesState] = useState(props.templates);

  async function apiCall(
    key: string,
    url: string,
    method: string,
    body?: unknown,
    successText?: string
  ) {
    setBusy(key);
    setMsg(null);
    try {
      const res = await fetch(url, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setMsg({ type: "err", text: data.error || "Erro ao executar operação." });
        return false;
      }
      if (successText) setMsg({ type: "ok", text: successText });
      router.refresh();
      return true;
    } finally {
      setBusy(null);
    }
  }

  const tabs: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: "factories", label: "Fábricas", icon: Building2 },
    { id: "types", label: "Tipos & SLAs", icon: FileText },
    { id: "users", label: "Usuários", icon: Users },
    { id: "templates", label: "Modelos E-mail", icon: Mail },
    { id: "settings", label: "Parâmetros & Jobs", icon: Settings },
    { id: "emails", label: `Logs E-mail (${props.emailLogs.length})`, icon: Mail },
    { id: "audit", label: "Auditoria & Backup", icon: History },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Cadastros e Administração
        </h1>
        <p className="text-sm text-muted-foreground">
          Área restrita à gestão (Thiago): fábricas, SLAs, usuários, modelos, jobs e auditoria.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b pb-3">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setMsg(null);
              }}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors",
                active
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-white border text-slate-700 hover:bg-slate-100"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {msg && (
        <div
          className={cn(
            "rounded-md border px-4 py-2.5 text-sm",
            msg.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-700"
          )}
        >
          {msg.text}
        </div>
      )}

      {/* TAB: FÁBRICAS */}
      {tab === "factories" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Nova Fábrica / Representada</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await apiCall(
                    "new-factory",
                    "/api/admin/factories",
                    "POST",
                    {
                      name: fName,
                      formalizationEmail: fEmail,
                      contactName: fContact || undefined,
                      contactPhone: fPhone || undefined,
                    },
                    "Fábrica cadastrada."
                  );
                  if (ok) {
                    setFName("");
                    setFEmail("");
                    setFContact("");
                    setFPhone("");
                  }
                }}
              >
                <div className="space-y-1">
                  <Label htmlFor="fName">Nome *</Label>
                  <Input id="fName" value={fName} onChange={(e) => setFName(e.target.value)} required />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="fEmail">E-mail de formalização *</Label>
                  <Input
                    id="fEmail"
                    type="email"
                    value={fEmail}
                    onChange={(e) => setFEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="fContact">Contato</Label>
                  <Input id="fContact" value={fContact} onChange={(e) => setFContact(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="fPhone">Telefone</Label>
                  <Input id="fPhone" value={fPhone} onChange={(e) => setFPhone(e.target.value)} />
                </div>
                <Button type="submit" className="w-full" disabled={busy === "new-factory"}>
                  <Plus className="h-4 w-4" />
                  Adicionar Fábrica
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="lg:col-span-2 overflow-hidden">
            <CardHeader>
              <CardTitle className="text-base">Fábricas cadastradas</CardTitle>
            </CardHeader>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fábrica</TableHead>
                  <TableHead>E-mail formalização</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Ação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {props.factories.map((f) => (
                  <TableRow key={f.id}>
                    <TableCell className="font-medium">{f.name}</TableCell>
                    <TableCell className="text-xs">{f.formalizationEmail}</TableCell>
                    <TableCell>
                      <Badge variant={f.active ? "success" : "neutral"}>
                        {f.active ? "Ativa" : "Inativa"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy === `toggle-f-${f.id}`}
                        onClick={() =>
                          apiCall(
                            `toggle-f-${f.id}`,
                            "/api/admin/factories",
                            "PATCH",
                            { id: f.id, active: !f.active },
                            "Fábrica atualizada."
                          )
                        }
                      >
                        {f.active ? "Desativar" : "Reativar"}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </div>
      )}

      {/* TAB: TIPOS & SLAs */}
      {tab === "types" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Novo Tipo de Solicitação</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  className="space-y-3"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await apiCall(
                      "new-type",
                      "/api/admin/request-types",
                      "POST",
                      { name: tName, description: tDesc || undefined, defaultSlaHours: Number(tSla) },
                      "Tipo de solicitação criado."
                    );
                    if (ok) {
                      setTName("");
                      setTDesc("");
                      setTSla("24");
                    }
                  }}
                >
                  <div className="space-y-1">
                    <Label htmlFor="tName">Nome *</Label>
                    <Input id="tName" value={tName} onChange={(e) => setTName(e.target.value)} required />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="tSla">SLA padrão (horas corridas) *</Label>
                    <Input
                      id="tSla"
                      type="number"
                      min={1}
                      max={720}
                      value={tSla}
                      onChange={(e) => setTSla(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="tDesc">Descrição</Label>
                    <Textarea id="tDesc" rows={2} value={tDesc} onChange={(e) => setTDesc(e.target.value)} />
                  </div>
                  <Button type="submit" className="w-full" disabled={busy === "new-type"}>
                    <Plus className="h-4 w-4" />
                    Criar Tipo
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2 overflow-hidden">
              <CardHeader>
                <CardTitle className="text-base">Tipos configurados</CardTitle>
              </CardHeader>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tipo</TableHead>
                    <TableHead>SLA Padrão</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Ação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {props.types.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell>
                        <p className="font-medium text-sm">{t.name}</p>
                        {t.description && (
                          <p className="text-xs text-muted-foreground">{t.description}</p>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-semibold">
                        {t.defaultSlaHours}h
                      </TableCell>
                      <TableCell>
                        <Badge variant={t.active ? "success" : "neutral"}>
                          {t.active ? "Ativo" : "Inativo"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            apiCall(
                              `toggle-t-${t.id}`,
                              "/api/admin/request-types",
                              "PATCH",
                              { id: t.id, active: !t.active },
                              "Tipo atualizado."
                            )
                          }
                        >
                          {t.active ? "Desativar" : "Ativar"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Regras específicas de SLA por Fábrica</CardTitle>
              <CardDescription>
                A regra mais específica (Tipo + Fábrica) tem prioridade sobre o SLA padrão do tipo.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form
                className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                onSubmit={(e) => {
                  e.preventDefault();
                  apiCall(
                    "save-sla",
                    "/api/admin/sla-rules",
                    "POST",
                    {
                      requestTypeId: ruleTypeId,
                      factoryId: ruleFactoryId || null,
                      slaHours: Number(ruleHours),
                    },
                    "Regra de SLA salva."
                  );
                }}
              >
                <div className="space-y-1">
                  <Label>Tipo</Label>
                  <Select value={ruleTypeId} onChange={(e) => setRuleTypeId(e.target.value)}>
                    {props.types.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Fábrica</Label>
                  <Select value={ruleFactoryId} onChange={(e) => setRuleFactoryId(e.target.value)}>
                    <option value="">Qualquer fábrica</option>
                    {props.factories.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>SLA (horas)</Label>
                  <Input
                    type="number"
                    min={1}
                    max={720}
                    value={ruleHours}
                    onChange={(e) => setRuleHours(e.target.value)}
                    required
                  />
                </div>
                <Button type="submit" disabled={busy === "save-sla"}>
                  <Save className="h-4 w-4" />
                  Salvar Regra
                </Button>
              </form>

              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tipo</TableHead>
                    <TableHead>Fábrica</TableHead>
                    <TableHead>SLA</TableHead>
                    <TableHead>Ação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {props.slaRules.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>{r.requestType.name}</TableCell>
                      <TableCell>{r.factory?.name ?? "Todas"}</TableCell>
                      <TableCell className="font-semibold">{r.slaHours}h</TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            apiCall(
                              `del-sla-${r.id}`,
                              `/api/admin/sla-rules?id=${r.id}`,
                              "DELETE",
                              undefined,
                              "Regra removida."
                            )
                          }
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB: USUÁRIOS */}
      {tab === "users" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Novo Usuário</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await apiCall(
                    "new-user",
                    "/api/admin/users",
                    "POST",
                    { name: uName, email: uEmail, password: uPassword, role: uRole },
                    "Usuário criado com sucesso."
                  );
                  if (ok) {
                    setUName("");
                    setUEmail("");
                    setUPassword("");
                  }
                }}
              >
                <div className="space-y-1">
                  <Label>Nome *</Label>
                  <Input value={uName} onChange={(e) => setUName(e.target.value)} required />
                </div>
                <div className="space-y-1">
                  <Label>E-mail *</Label>
                  <Input
                    type="email"
                    value={uEmail}
                    onChange={(e) => setUEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label>Senha inicial (mín. 8) *</Label>
                  <Input
                    type="password"
                    minLength={8}
                    value={uPassword}
                    onChange={(e) => setUPassword(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label>Papel *</Label>
                  <Select value={uRole} onChange={(e) => setURole(e.target.value as UserRole)}>
                    {Object.values(UserRole).map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </Select>
                </div>
                <Button type="submit" className="w-full" disabled={busy === "new-user"}>
                  <Plus className="h-4 w-4" />
                  Criar Usuário
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="lg:col-span-2 overflow-hidden">
            <CardHeader>
              <CardTitle className="text-base">Usuários (desativação preserva histórico)</CardTitle>
            </CardHeader>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Usuário</TableHead>
                  <TableHead>Papel</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Ação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {props.users.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell>
                      <p className="font-medium text-sm">{u.name}</p>
                      <p className="text-xs text-muted-foreground">{u.email}</p>
                    </TableCell>
                    <TableCell>
                      <Select
                        aria-label={`Papel de ${u.name}`}
                        value={u.role}
                        className="h-8 text-xs w-40"
                        onChange={(e) =>
                          apiCall(
                            `role-${u.id}`,
                            "/api/admin/users",
                            "PATCH",
                            { id: u.id, role: e.target.value },
                            `Papel de ${u.name} atualizado.`
                          )
                        }
                      >
                        {Object.values(UserRole).map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </Select>
                    </TableCell>
                    <TableCell>
                      <Badge variant={u.active ? "success" : "neutral"}>
                        {u.active ? "Ativo" : "Desativado"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          apiCall(
                            `active-${u.id}`,
                            "/api/admin/users",
                            "PATCH",
                            { id: u.id, active: !u.active },
                            `Status de ${u.name} atualizado.`
                          )
                        }
                      >
                        {u.active ? "Desativar" : "Reativar"}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </div>
      )}

      {/* TAB: MODELOS DE E-MAIL */}
      {tab === "templates" && (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Variáveis disponíveis: <code>{"{{protocolo}}"}</code>, <code>{"{{fabrica}}"}</code>,{" "}
            <code>{"{{vendedor}}"}</code>, <code>{"{{cliente}}"}</code>,{" "}
            <code>{"{{pedido}}"}</code>, <code>{"{{tipo}}"}</code>, <code>{"{{titulo}}"}</code>,{" "}
            <code>{"{{descricao}}"}</code>.
          </p>
          {templatesState.map((tpl, idx) => (
            <Card key={tpl.id}>
              <CardHeader>
                <CardTitle className="text-base">{tpl.name}</CardTitle>
                <CardDescription>Chave: {tpl.key}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1">
                  <Label>Assunto</Label>
                  <Input
                    value={tpl.subject}
                    onChange={(e) => {
                      const next = [...templatesState];
                      next[idx] = { ...tpl, subject: e.target.value };
                      setTemplatesState(next);
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Corpo</Label>
                  <Textarea
                    rows={8}
                    value={tpl.body}
                    onChange={(e) => {
                      const next = [...templatesState];
                      next[idx] = { ...tpl, body: e.target.value };
                      setTemplatesState(next);
                    }}
                  />
                </div>
                <Button
                  disabled={busy === `tpl-${tpl.id}`}
                  onClick={() =>
                    apiCall(
                      `tpl-${tpl.id}`,
                      "/api/admin/templates",
                      "PATCH",
                      tpl,
                      `Modelo "${tpl.name}" atualizado.`
                    )
                  }
                >
                  <Save className="h-4 w-4" />
                  Salvar modelo
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* TAB: PARÂMETROS & JOBS */}
      {tab === "settings" && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Parâmetros Operacionais</CardTitle>
              <CardDescription>
                Configurações globais de SLA, escalonamento, resumo diário e retenção LGPD.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {props.settings.map((s) => (
                  <div key={s.key} className="space-y-1">
                    <Label htmlFor={`set-${s.key}`}>{s.key}</Label>
                    <Input
                      id={`set-${s.key}`}
                      value={settingsState[s.key] ?? ""}
                      onChange={(e) =>
                        setSettingsState((prev) => ({ ...prev, [s.key]: e.target.value }))
                      }
                    />
                    {s.description && (
                      <p className="text-xs text-muted-foreground">{s.description}</p>
                    )}
                  </div>
                ))}
              </div>
              <Button
                disabled={busy === "save-settings"}
                onClick={() =>
                  apiCall(
                    "save-settings",
                    "/api/admin/settings",
                    "PATCH",
                    {
                      settings: Object.entries(settingsState).map(([key, value]) => ({
                        key,
                        value,
                      })),
                    },
                    "Parâmetros salvos com sucesso."
                  )
                }
              >
                <Save className="h-4 w-4" />
                Salvar Parâmetros
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">Execução de Jobs Agendados</CardTitle>
                <CardDescription>
                  Dispare manualmente para teste ou configure o agendador externo com{" "}
                  <code>x-cron-secret</code>.
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy === "job-sla"}
                  onClick={() =>
                    apiCall(
                      "job-sla",
                      "/api/cron/sla-alerts",
                      "POST",
                      undefined,
                      "Job de alertas de SLA executado."
                    )
                  }
                >
                  {busy === "job-sla" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  Rodar Alertas SLA
                </Button>
                <Button
                  size="sm"
                  disabled={busy === "job-daily"}
                  onClick={() =>
                    apiCall(
                      "job-daily",
                      "/api/cron/daily-summary",
                      "POST",
                      undefined,
                      "Job de resumo diário executado."
                    )
                  }
                >
                  {busy === "job-daily" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  Rodar Resumo Diário
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Job</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Início</TableHead>
                    <TableHead>Resumo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {props.jobRuns.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center text-muted-foreground py-6">
                        Nenhuma execução registrada ainda.
                      </TableCell>
                    </TableRow>
                  ) : (
                    props.jobRuns.map((j) => (
                      <TableRow key={j.id}>
                        <TableCell className="font-mono text-xs font-semibold">
                          {j.jobName}
                        </TableCell>
                        <TableCell>
                          <Badge variant={j.status === "SUCCESS" ? "success" : "danger"}>
                            {j.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">{formatDateTimeBR(j.startedAt)}</TableCell>
                        <TableCell className="text-xs font-mono max-w-md truncate">
                          {j.summary || j.error || "—"}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB: LOGS DE E-MAIL (DEV INBOX) */}
      {tab === "emails" && (
        <Card className="overflow-hidden">
          <CardHeader>
            <CardTitle className="text-base">Logs de E-mail (Caixa de Saída / Dev)</CardTitle>
            <CardDescription>
              Todos os e-mails enviados ou simulados em desenvolvimento ficam registrados aqui.
            </CardDescription>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Data</TableHead>
                <TableHead>Destinatário</TableHead>
                <TableHead>Assunto / Corpo</TableHead>
                <TableHead>Protocolo</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {props.emailLogs.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="whitespace-nowrap text-xs">
                    {formatDateTimeBR(l.createdAt)}
                  </TableCell>
                  <TableCell className="text-xs font-medium">{l.to}</TableCell>
                  <TableCell>
                    <p className="text-sm font-medium">{l.subject}</p>
                    <p className="text-xs text-muted-foreground line-clamp-2 whitespace-pre-wrap">
                      {l.body}
                    </p>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">
                    {l.request ? (
                      <Link
                        href={`/solicitacoes/${l.request.id}`}
                        className="font-mono font-bold text-primary hover:underline"
                      >
                        {l.request.protocol}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={l.status === "ERRO" ? "danger" : "success"}>{l.status}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* TAB: AUDITORIA & BACKUP */}
      {tab === "audit" && (
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">Backup Lógico Completo</CardTitle>
                <CardDescription>
                  Exporta todas as entidades do banco em JSON (sem hashes de senha) para auditoria e
                  contingência.
                </CardDescription>
              </div>
              <Button asChild>
                <a href="/api/admin/backup" download>
                  <Database className="h-4 w-4" />
                  Baixar Backup JSON
                </a>
              </Button>
            </CardHeader>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle className="text-base">Trilha de Auditoria (últimos 80 registros)</CardTitle>
            </CardHeader>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data/Hora</TableHead>
                  <TableHead>Usuário</TableHead>
                  <TableHead>Ação</TableHead>
                  <TableHead>Entidade</TableHead>
                  <TableHead>Detalhes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {props.auditLogs.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="whitespace-nowrap text-xs">
                      {formatDateTimeBR(a.createdAt)}
                    </TableCell>
                    <TableCell className="text-xs">{a.user?.name ?? "Sistema"}</TableCell>
                    <TableCell className="font-mono text-xs font-semibold">{a.action}</TableCell>
                    <TableCell className="text-xs">
                      {a.entity}
                      {a.entityId ? ` (${a.entityId.slice(0, 8)}…)` : ""}
                    </TableCell>
                    <TableCell className="font-mono text-[11px] max-w-md truncate">
                      {a.details ?? "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </div>
      )}
    </div>
  );
}
