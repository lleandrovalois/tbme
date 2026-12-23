import { redirect } from "next/navigation";
import { UserRole } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { canManageSettings, canViewDashboardAndReports } from "@/lib/rbac";
import { db } from "@/lib/db";
import { queryReportRows, reportFilterSchema } from "@/features/reports/service";
import { ReportsView } from "@/features/reports/components/reports-view";

export default async function RelatoriosPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canViewDashboardAndReports(user.role)) redirect("/solicitacoes");

  const resolved = await searchParams;
  const raw: Record<string, string> = {};
  for (const [k, v] of Object.entries(resolved)) {
    if (typeof v === "string" && v !== "") raw[k] = v;
  }

  const parsed = reportFilterSchema.safeParse(raw);
  const filters = parsed.success ? parsed.data : {};

  const [rows, factories, sellers, types] = await Promise.all([
    queryReportRows(filters),
    db.factory.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.user.findMany({
      where: { role: UserRole.VENDEDOR },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.requestType.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <ReportsView
      filters={filters}
      rows={rows}
      factories={factories}
      sellers={sellers}
      types={types}
      canExportBackup={canManageSettings(user.role)}
    />
  );
}
