import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { canOperateRequest } from "@/lib/rbac";
import { AppError, getClientIp, handleApiError } from "@/lib/http";
import {
  inboundEmailPayloadSchema,
  ingestInboundEmail,
} from "@/features/inbound/service";

async function authorizeInbound(req: NextRequest): Promise<boolean> {
  const secret = process.env.INBOUND_EMAIL_SECRET || process.env.CRON_SECRET;
  const headerSecret =
    req.headers.get("x-inbound-secret") ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

  if (secret && headerSecret && headerSecret === secret) {
    return true;
  }

  // Permite simulação/disparo autenticado pela equipe administrativa/gestão
  const user = await getCurrentUser();
  return Boolean(user && canOperateRequest(user.role));
}

export async function POST(req: NextRequest) {
  try {
    const allowed = await authorizeInbound(req);
    if (!allowed) {
      throw new AppError("Não autorizado para enviar e-mail inbound", 401);
    }

    const body = await req.json();
    const payload = inboundEmailPayloadSchema.parse(body);
    const result = await ingestInboundEmail(payload, getClientIp(req));
    return NextResponse.json(result, { status: result.duplicate ? 200 : 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
