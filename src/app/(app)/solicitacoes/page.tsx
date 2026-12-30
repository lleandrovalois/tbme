import { redirect } from "next/navigation";
import { UserRole } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { listRequestsQuerySchema } from "@/features/requests/schemas";
import { listRequests } from "@/features/requests/service";
import { RequestsQueueView } from "@/features/requests/components/requests-queue-view";

export default async function SolicitacoesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const resolvedParams = await searchParams;
  const raw: Record<string, string> = {};
  for (const [k, v] of Object.entries(resolvedParams)) {
    if (typeof v === "string" && v !== "") raw[k] = v;
  }

  const parsed = listRequestsQuerySchema.safeParse(raw);
  const query = parsed.success ? parsed.data : listRequestsQuerySchema.parse({});

  const [data, factories, sellers, assignees] = await Promise.all([
    listRequests(user, query),
    db.factory.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    user.role !== UserRole.VENDEDOR
      ? db.user.findMany({
          where: { role: UserRole.VENDEDOR },
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
    user.role !== UserRole.VENDEDOR
      ? db.user.findMany({
          where: { role: { in: [UserRole.ADMINISTRATIVO, UserRole.ADMIN_GESTAO] }, active: true },
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
  ]);

  return (
    <RequestsQueueView
      user={user}
      initialQuery={query}
      data={{
        ...data,
        items: data.items.map((item) => ({
          ...item,
          dueAt: item.dueAt.toISOString(),
          createdAt: item.createdAt.toISOString(),
          lastFactoryReplyAt: item.lastFactoryReplyAt?.toISOString() ?? null,
        })),
      }}
      factories={factories}
      sellers={sellers}
      assignees={assignees}
    />
  );
}
