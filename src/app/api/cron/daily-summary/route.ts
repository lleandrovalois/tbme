import { NextRequest, NextResponse } from "next/server";
import { UserRole } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { AppError, handleApiError } from "@/lib/http";
import { runDailySummaryJob } from "@/features/jobs/service";

async function authorizeCron(req: NextRequest): Promise<boolean> {
  const secret = process.env.CRON_SECRET;
  const headerSecret =
    req.headers.get("x-cron-secret") ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

  if (secret && headerSecret && headerSecret === secret) {
    return true;
  }

  const user = await getCurrentUser();
  return user?.role === UserRole.ADMIN_GESTAO;
}

export async function POST(req: NextRequest) {
  try {
    const allowed = await authorizeCron(req);
    if (!allowed) throw new AppError("Não autorizado para executar job", 401);

    const summary = await runDailySummaryJob();
    return NextResponse.json({ job: "daily-summary", summary });
  } catch (err) {
    return handleApiError(err);
  }
}
