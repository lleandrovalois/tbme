import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { AppError, getClientIp, handleApiError } from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";
import { generateExecutiveBriefing } from "@/features/ai/analyst-agent";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const rl = checkRateLimit(`ai-briefing:${user.id}`, 10, 60_000);
    if (!rl.allowed) {
      throw new AppError("Aguarde alguns segundos antes de gerar outro briefing.", 429);
    }

    const result = await generateExecutiveBriefing(user, getClientIp(req));
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
