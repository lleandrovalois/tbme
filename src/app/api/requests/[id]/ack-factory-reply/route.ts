import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { AppError, getClientIp, handleApiError } from "@/lib/http";
import { acknowledgeFactoryReply } from "@/features/inbound/service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const { id } = await context.params;
    const updated = await acknowledgeFactoryReply(user, id, getClientIp(req));
    return NextResponse.json({ id: updated.id, hasUnreadFactoryReply: updated.hasUnreadFactoryReply });
  } catch (err) {
    return handleApiError(err);
  }
}
