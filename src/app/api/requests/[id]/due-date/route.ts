import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { AppError, getClientIp, handleApiError } from "@/lib/http";
import { adjustDueDateSchema } from "@/features/requests/schemas";
import { adjustRequestDueDate } from "@/features/requests/service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const { id } = await context.params;
    const body = await req.json();
    const { dueAt, reason } = adjustDueDateSchema.parse(body);
    const updated = await adjustRequestDueDate(user, id, dueAt, reason, getClientIp(req));
    return NextResponse.json(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
