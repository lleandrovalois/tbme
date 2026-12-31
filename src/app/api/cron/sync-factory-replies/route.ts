import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { canOperateRequest } from "@/lib/rbac";
import { AppError, handleApiError } from "@/lib/http";
import { runImapSyncJob } from "@/features/inbound/imap-sync";

async function authorizeSync(req: NextRequest): Promise<boolean> {
  const secret = process.env.CRON_SECRET || process.env.INBOUND_EMAIL_SECRET;
  const headerSecret =
    req.headers.get("x-cron-secret") ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

  if (secret && headerSecret && headerSecret === secret) {
    return true;
  }

  const user = await getCurrentUser();
  return Boolean(user && canOperateRequest(user.role));
}

export async function POST(req: NextRequest) {
  try {
    const allowed = await authorizeSync(req);
    if (!allowed) {
      throw new AppError("Não autorizado para sincronizar e-mails IMAP", 401);
    }

    const summary = await runImapSyncJob();
    return NextResponse.json({ job: "sync-factory-replies", summary });
  } catch (err) {
    return handleApiError(err);
  }
}
