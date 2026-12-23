import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { isSeller } from "@/lib/rbac";

export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  if (isSeller(user.role)) {
    redirect("/solicitacoes");
  }
  redirect("/dashboard");
}
