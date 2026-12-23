import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { canManageSettings } from "@/lib/rbac";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { AppError, getClientIp, handleApiError } from "@/lib/http";

const createSchema = z.object({
  name: z.string().trim().min(2),
  description: z.string().trim().optional(),
  defaultSlaHours: z.coerce.number().int().min(1).max(720),
});

const updateSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(2).optional(),
  description: z.string().trim().nullable().optional(),
  defaultSlaHours: z.coerce.number().int().min(1).max(720).optional(),
  active: z.boolean().optional(),
});

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);
    if (!canManageSettings(user.role)) throw new AppError("Acesso restrito à gestão", 403);

    const types = await db.requestType.findMany({ orderBy: { name: "asc" } });
    return NextResponse.json(types);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);
    if (!canManageSettings(user.role)) throw new AppError("Acesso restrito à gestão", 403);

    const input = createSchema.parse(await req.json());
    const created = await db.requestType.create({ data: input });

    await logAudit({
      userId: user.id,
      action: "REQUEST_TYPE_CREATED",
      entity: "RequestType",
      entityId: created.id,
      details: input,
      ip: getClientIp(req),
    });

    return NextResponse.json(created, { status: 201 });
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
    const updated = await db.requestType.update({ where: { id }, data });

    await logAudit({
      userId: user.id,
      action: "REQUEST_TYPE_UPDATED",
      entity: "RequestType",
      entityId: id,
      details: data,
      ip: getClientIp(req),
    });

    return NextResponse.json(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
