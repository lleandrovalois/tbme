import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { canViewDashboardAndReports } from "@/lib/rbac";
import { getConfiguredGeminiModel, isGeminiConfigured } from "@/features/ai/analyst-agent";
import { ANALYST_TOOL_DECLARATIONS } from "@/features/ai/tools";
import { ExecutiveAnalystView } from "@/features/ai/components/executive-analyst-view";

export default async function AnalistaPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canViewDashboardAndReports(user.role)) redirect("/solicitacoes");

  return (
    <ExecutiveAnalystView
      geminiConfigured={isGeminiConfigured()}
      configuredModel={getConfiguredGeminiModel()}
      toolSummaries={ANALYST_TOOL_DECLARATIONS.map((t) => ({
        name: t.name,
        description: t.description,
      }))}
    />
  );
}
