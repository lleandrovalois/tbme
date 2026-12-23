import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { canViewDashboardAndReports } from "@/lib/rbac";
import { getDashboardData } from "@/features/dashboard/service";
import { DashboardView } from "@/features/dashboard/components/dashboard-view";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canViewDashboardAndReports(user.role)) redirect("/solicitacoes");

  const data = await getDashboardData();
  return <DashboardView data={data} />;
}
