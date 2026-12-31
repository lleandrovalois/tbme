import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { AppError, getClientIp, handleApiError } from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  analystQuerySchema,
  runExecutiveAnalystQuery,
} from "@/features/ai/analyst-agent";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const rl = checkRateLimit(`ai-analyst:${user.id}`, 20, 60_000);
    if (!rl.allowed) {
      throw new AppError("Muitas consultas em sequência. Aguarde um instante.", 429);
    }

    const body = await req.json();
    const { question, previousInteractionId } = analystQuerySchema.parse(body);

    const result = await runExecutiveAnalystQuery(
      user,
      question,
      previousInteractionId,
      getClientIp(req)
    );

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
