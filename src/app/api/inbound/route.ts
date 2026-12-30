import { NextRequest, NextResponse } from "next/server";
import { InboundEmailStatus } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { canOperateRequest } from "@/lib/rbac";
import { db } from "@/lib/db";
import { AppError, handleApiError } from "@/lib/http";

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);
    if (!canOperateRequest(user.role)) {
      throw new AppError("Sem permissão para acessar triagem de retornos", 403);
    }

    const statusParam = req.nextUrl.searchParams.get("status");
    const statusFilter =
      statusParam && Object.values(InboundEmailStatus).includes(statusParam as InboundEmailStatus)
        ? (statusParam as InboundEmailStatus)
        : undefined;

    const items = await db.inboundEmail.findMany({
      where: statusFilter ? { status: statusFilter } : undefined,
      orderBy: { receivedAt: "desc" },
      take: 100,
      include: {
        request: { select: { id: true, protocol: true, title: true, clientName: true } },
        assignedBy: { select: { id: true, name: true } },
      },
    });

    return NextResponse.json({ items });
  } catch (err) {
    return handleApiError(err);
  }
}
