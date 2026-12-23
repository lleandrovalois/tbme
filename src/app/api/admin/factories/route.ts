import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { canManageSettings } from "@/lib/rbac";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { AppError, getClientIp, handleApiError } from "@/lib/http";

const createSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome da fábrica"),
  formalizationEmail: z.string().email("E-mail de formalização inválido"),
  contactName: z.string().trim().optional(),
  contactPhone: z.string().trim().optional(),
});

const updateSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(2).optional(),
  formalizationEmail: z.string().email().optional(),
  contactName: z.string().trim().nullable().optional(),
  contactPhone: z.string().trim().nullable().optional(),
  active: z.boolean().optional(),
});

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);
    if (!canManageSettings(user.role)) throw new AppError("Acesso restrito à gestão", 403);

    const factories = await db.factory.findMany({ orderBy: { name: "asc" } });
    return NextResponse.json(factories);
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
    const created = await db.factory.create({ data: input });

    await logAudit({
      userId: user.id,
      action: "FACTORY_CREATED",
      entity: "Factory",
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
    const updated = await db.factory.update({ where: { id }, data });

    await logAudit({
      userId: user.id,
      action: "FACTORY_UPDATED",
      entity: "Factory",
      entityId: id,
      details: data,
      ip: getClientIp(req),
    });

    return NextResponse.json(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
