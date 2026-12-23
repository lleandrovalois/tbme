import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { AppError, getClientIp, handleApiError } from "@/lib/http";

const schema = z.object({
  token: z.string().min(10, "Token inválido"),
  password: z.string().min(8, "A nova senha deve ter no mínimo 8 caracteres"),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { token, password } = schema.parse(body);

    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const record = await db.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: { select: { id: true, active: true } } },
    });

    if (
      !record ||
      record.usedAt ||
      record.expiresAt < new Date() ||
      !record.user.active
    ) {
      throw new AppError("Token inválido ou expirado", 400);
    }

    const passwordHash = await bcrypt.hash(password, 12);

    await db.$transaction([
      db.user.update({
        where: { id: record.userId },
        data: { passwordHash },
      }),
      db.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
    ]);

    await logAudit({
      userId: record.userId,
      action: "AUTH_PASSWORD_RESET_COMPLETED",
      entity: "User",
      entityId: record.userId,
      ip: getClientIp(req),
    });

    return NextResponse.json({ message: "Senha redefinida com sucesso." });
  } catch (err) {
    return handleApiError(err);
  }
}
