import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { AppError, getClientIp, handleApiError } from "@/lib/http";
import { assignInboundEmailToRequest } from "@/features/inbound/service";

const assignInboundSchema = z.object({
  requestIdOrProtocol: z.string().trim().min(3, "Informe o protocolo ou ID da solicitação"),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const { id } = await context.params;
    const body = await req.json();
    const { requestIdOrProtocol } = assignInboundSchema.parse(body);

    const result = await assignInboundEmailToRequest(
      user,
      id,
      requestIdOrProtocol,
      getClientIp(req)
    );
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
