import { redirect } from "next/navigation";
import { UserRole } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { canCreateRequest } from "@/lib/rbac";
import { db } from "@/lib/db";
import { NewRequestForm } from "@/features/requests/components/new-request-form";

export default async function NovaSolicitacaoPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canCreateRequest(user.role)) redirect("/solicitacoes");

  const [factories, types, sellers] = await Promise.all([
    db.factory.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.requestType.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, defaultSlaHours: true },
    }),
    user.role !== UserRole.VENDEDOR
      ? db.user.findMany({
          where: { role: UserRole.VENDEDOR, active: true },
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
  ]);

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Nova Solicitação</h1>
        <p className="text-sm text-muted-foreground">
          Preencha os dados abaixo para gerar um protocolo oficial com prazo e rastreabilidade.
        </p>
      </div>
      <NewRequestForm user={user} factories={factories} types={types} sellers={sellers} />
    </div>
  );
}
