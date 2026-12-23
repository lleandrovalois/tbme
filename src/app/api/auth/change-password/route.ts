import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { AppError, getClientIp, handleApiError } from "@/lib/http";

const schema = z.object({
  currentPassword: z.string().min(1, "Informe a senha atual"),
  newPassword: z.string().min(8, "A nova senha deve ter no mínimo 8 caracteres"),
});

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const body = await req.json();
    const { currentPassword, newPassword } = schema.parse(body);

    const dbUser = await db.user.findUnique({ where: { id: user.id } });
    if (!dbUser) throw new AppError("Usuário não encontrado", 404);

    const valid = await bcrypt.compare(currentPassword, dbUser.passwordHash);
    if (!valid) throw new AppError("Senha atual incorreta", 400);

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await db.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });

    await logAudit({
      userId: user.id,
      action: "AUTH_PASSWORD_CHANGED",
      entity: "User",
      entityId: user.id,
      ip: getClientIp(req),
    });

    return NextResponse.json({ message: "Senha alterada com sucesso." });
  } catch (err) {
    return handleApiError(err);
  }
}
