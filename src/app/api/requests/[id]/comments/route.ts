import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { AppError, getClientIp, handleApiError } from "@/lib/http";
import { createCommentSchema } from "@/features/requests/schemas";
import { addRequestComment } from "@/features/requests/service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const { id } = await context.params;
    const body = await req.json();
    const { comment, isInternal } = createCommentSchema.parse(body);
    const event = await addRequestComment(user, id, comment, isInternal, getClientIp(req));
    return NextResponse.json(event, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
