import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { AppError, handleApiError } from "@/lib/http";
import { getRequestDetail } from "@/features/requests/service";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const { id } = await context.params;
    const detail = await getRequestDetail(user, id);
    return NextResponse.json(detail);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE() {
  return NextResponse.json(
    {
      error:
        "Solicitações não podem ser excluídas por preservação de evidência. Utilize o cancelamento com motivo.",
      code: "DELETE_FORBIDDEN",
    },
    { status: 405 }
  );
}
