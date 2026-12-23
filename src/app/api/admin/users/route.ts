import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { UserRole } from "@prisma/client";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { canManageSettings } from "@/lib/rbac";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { AppError, getClientIp, handleApiError } from "@/lib/http";

const createUserSchema = z.object({
  name: z.string().trim().min(2),
  email: z.string().email(),
  password: z.string().min(8, "Senha mínima de 8 caracteres"),
  role: z.nativeEnum(UserRole),
  sellerRegion: z.string().trim().optional(),
  sellerCode: z.string().trim().optional(),
});

const updateUserSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(2).optional(),
  role: z.nativeEnum(UserRole).optional(),
  active: z.boolean().optional(),
});

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);
    if (!canManageSettings(user.role)) throw new AppError("Acesso restrito à gestão", 403);

    const users = await db.user.findMany({
      orderBy: [{ active: "desc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        active: true,
        createdAt: true,
        sellerProfile: true,
      },
    });
    return NextResponse.json(users);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);
    if (!canManageSettings(user.role)) throw new AppError("Acesso restrito à gestão", 403);

    const input = createUserSchema.parse(await req.json());
    const email = input.email.trim().toLowerCase();

    const exists = await db.user.findUnique({ where: { email } });
    if (exists) throw new AppError("Já existe um usuário com este e-mail", 400);

    const passwordHash = await bcrypt.hash(input.password, 12);

    const created = await db.user.create({
      data: {
        name: input.name,
        email,
        passwordHash,
        role: input.role,
        active: true,
        ...(input.role === UserRole.VENDEDOR
          ? {
              sellerProfile: {
                create: {
                  code: input.sellerCode || null,
                  region: input.sellerRegion || null,
                },
              },
            }
          : {}),
      },
      select: { id: true, name: true, email: true, role: true, active: true },
    });

    await logAudit({
      userId: user.id,
      action: "USER_CREATED",
      entity: "User",
      entityId: created.id,
      details: { email: created.email, role: created.role },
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

    const { id, ...data } = updateUserSchema.parse(await req.json());
    if (id === user.id && data.active === false) {
      throw new AppError("Você não pode desativar sua própria conta", 400);
    }

    const updated = await db.user.update({
      where: { id },
      data,
      select: { id: true, name: true, email: true, role: true, active: true },
    });

    await logAudit({
      userId: user.id,
      action: "USER_UPDATED",
      entity: "User",
      entityId: id,
      details: data,
      ip: getClientIp(req),
    });

    return NextResponse.json(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
