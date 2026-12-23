import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { AppError, getClientIp, handleApiError } from "@/lib/http";
import {
  formalizeRequestSchema,
  formalizeRequestToFactory,
} from "@/features/formalization/service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const { id } = await context.params;
    const body = await req.json();
    const input = formalizeRequestSchema.parse(body);
    const result = await formalizeRequestToFactory(user, id, input, getClientIp(req));
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
