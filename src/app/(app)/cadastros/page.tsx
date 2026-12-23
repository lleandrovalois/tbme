import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { canManageSettings } from "@/lib/rbac";
import { db } from "@/lib/db";
import { AdminConsoleView } from "@/features/admin/components/admin-console-view";

export default async function CadastrosPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canManageSettings(user.role)) redirect("/dashboard");

  const [factories, types, slaRules, users, templates, settings, emailLogs, auditLogs, jobRuns] =
    await Promise.all([
      db.factory.findMany({ orderBy: { name: "asc" } }),
      db.requestType.findMany({ orderBy: { name: "asc" } }),
      db.slaRule.findMany({
        include: {
          requestType: { select: { id: true, name: true } },
          factory: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      db.user.findMany({
        orderBy: [{ active: "desc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          active: true,
          createdAt: true,
        },
      }),
      db.emailTemplate.findMany({ orderBy: { key: "asc" } }),
      db.systemSetting.findMany({ orderBy: { key: "asc" } }),
      db.emailLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 50,
        include: { request: { select: { id: true, protocol: true } } },
      }),
      db.auditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 80,
        include: { user: { select: { name: true, email: true } } },
      }),
      db.jobRun.findMany({
        orderBy: { startedAt: "desc" },
        take: 25,
      }),
    ]);

  return (
    <AdminConsoleView
      factories={factories}
      types={types}
      slaRules={slaRules}
      users={users.map((u) => ({ ...u, createdAt: u.createdAt.toISOString() }))}
      templates={templates}
      settings={settings}
      emailLogs={emailLogs.map((l) => ({ ...l, createdAt: l.createdAt.toISOString() }))}
      auditLogs={auditLogs.map((a) => ({
        ...a,
        details: a.details ? JSON.stringify(a.details) : null,
        createdAt: a.createdAt.toISOString(),
      }))}
      jobRuns={jobRuns.map((j) => ({
        ...j,
        summary: j.summary ? JSON.stringify(j.summary) : null,
        startedAt: j.startedAt.toISOString(),
        finishedAt: j.finishedAt?.toISOString() ?? null,
      }))}
    />
  );
}
