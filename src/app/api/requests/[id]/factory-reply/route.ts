import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { AppError, getClientIp, handleApiError } from "@/lib/http";
import { manualFactoryReplySchema } from "@/features/requests/schemas";
import { registerManualFactoryReply } from "@/features/inbound/service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const { id } = await context.params;
    const body = await req.json();
    const input = manualFactoryReplySchema.parse(body);

    const result = await registerManualFactoryReply(user, id, input, getClientIp(req));
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
