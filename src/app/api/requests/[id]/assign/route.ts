import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { AppError, getClientIp, handleApiError } from "@/lib/http";
import { assignRequestSchema } from "@/features/requests/schemas";
import { assignRequest } from "@/features/requests/service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const { id } = await context.params;
    const body = await req.json();
    const { assigneeId } = assignRequestSchema.parse(body);
    const updated = await assignRequest(user, id, assigneeId, getClientIp(req));
    return NextResponse.json(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
