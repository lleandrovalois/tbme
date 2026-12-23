import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { canManageSettings } from "@/lib/rbac";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { AppError, getClientIp, handleApiError } from "@/lib/http";

const updateSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(2),
  subject: z.string().trim().min(3),
  body: z.string().trim().min(5),
});

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);
    if (!canManageSettings(user.role)) throw new AppError("Acesso restrito à gestão", 403);

    const templates = await db.emailTemplate.findMany({ orderBy: { key: "asc" } });
    return NextResponse.json(templates);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);
    if (!canManageSettings(user.role)) throw new AppError("Acesso restrito à gestão", 403);

    const { id, ...data } = updateSchema.parse(await req.json());
    const updated = await db.emailTemplate.update({ where: { id }, data });

    await logAudit({
      userId: user.id,
      action: "EMAIL_TEMPLATE_UPDATED",
      entity: "EmailTemplate",
      entityId: id,
      details: { key: updated.key, subject: updated.subject },
      ip: getClientIp(req),
    });

    return NextResponse.json(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
