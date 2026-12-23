import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { AppError, handleApiError } from "@/lib/http";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const notifications = await db.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        request: { select: { id: true, protocol: true, title: true } },
      },
    });

    const unreadCount = notifications.filter((n) => !n.readAt).length;
    return NextResponse.json({ notifications, unreadCount });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const body = (await req.json().catch(() => ({}))) as { id?: string; markAll?: boolean };
    const now = new Date();

    if (body.markAll) {
      await db.notification.updateMany({
        where: { userId: user.id, readAt: null },
        data: { readAt: now },
      });
    } else if (body.id) {
      await db.notification.updateMany({
        where: { id: body.id, userId: user.id },
        data: { readAt: now },
      });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
