import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { canManageSettings } from "@/lib/rbac";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { AppError, getClientIp, handleApiError } from "@/lib/http";

const createSchema = z.object({
  requestTypeId: z.string().min(1),
  factoryId: z.string().nullable().optional(),
  slaHours: z.coerce.number().int().min(1).max(720),
});

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);
    if (!canManageSettings(user.role)) throw new AppError("Acesso restrito à gestão", 403);

    const rules = await db.slaRule.findMany({
      include: {
        requestType: { select: { id: true, name: true } },
        factory: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json(rules);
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
    const factoryId = input.factoryId || null;

    const existing = await db.slaRule.findFirst({
      where: { requestTypeId: input.requestTypeId, factoryId },
    });

    const rule = existing
      ? await db.slaRule.update({
          where: { id: existing.id },
          data: { slaHours: input.slaHours },
        })
      : await db.slaRule.create({
          data: {
            requestTypeId: input.requestTypeId,
            factoryId,
            slaHours: input.slaHours,
          },
        });

    await logAudit({
      userId: user.id,
      action: "SLA_RULE_SAVED",
      entity: "SlaRule",
      entityId: rule.id,
      details: { requestTypeId: input.requestTypeId, factoryId, slaHours: input.slaHours },
      ip: getClientIp(req),
    });

    return NextResponse.json(rule, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);
    if (!canManageSettings(user.role)) throw new AppError("Acesso restrito à gestão", 403);

    const id = req.nextUrl.searchParams.get("id");
    if (!id) throw new AppError("ID obrigatório", 400);

    await db.slaRule.delete({ where: { id } });

    await logAudit({
      userId: user.id,
      action: "SLA_RULE_DELETED",
      entity: "SlaRule",
      entityId: id,
      ip: getClientIp(req),
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
