import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { canManageSettings } from "@/lib/rbac";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { AppError, getClientIp, handleApiError } from "@/lib/http";

const updateSchema = z.object({
  settings: z.array(
    z.object({
      key: z.string().min(1),
      value: z.string(),
    })
  ),
});

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);
    if (!canManageSettings(user.role)) throw new AppError("Acesso restrito à gestão", 403);

    const settings = await db.systemSetting.findMany({ orderBy: { key: "asc" } });
    return NextResponse.json(settings);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);
    if (!canManageSettings(user.role)) throw new AppError("Acesso restrito à gestão", 403);

    const { settings } = updateSchema.parse(await req.json());
    for (const s of settings) {
      await db.systemSetting.upsert({
        where: { key: s.key },
        update: { value: s.value },
        create: { key: s.key, value: s.value },
      });
    }

    await logAudit({
      userId: user.id,
      action: "SYSTEM_SETTINGS_UPDATED",
      entity: "SystemSetting",
      details: { settings },
      ip: getClientIp(req),
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
