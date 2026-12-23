import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { sendTransactionalEmail } from "@/lib/email";
import { logAudit } from "@/lib/audit";
import { getClientIp, handleApiError } from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";

const schema = z.object({
  email: z.string().email("Informe um e-mail válido"),
});

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const limit = checkRateLimit(`forgot:${ip}`, 5, 15 * 60 * 1000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Muitas tentativas. Aguarde alguns minutos." },
        { status: 429 }
      );
    }

    const body = await req.json();
    const { email } = schema.parse(body);
    const normalizedEmail = email.trim().toLowerCase();

    const user = await db.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, name: true, email: true, active: true },
    });

    if (user && user.active) {
      const rawToken = crypto.randomBytes(32).toString("hex");
      const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hora

      await db.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });

      const appUrl = process.env.APP_URL || "http://localhost:3000";
      const resetLink = `${appUrl}/redefinir-senha?token=${rawToken}`;

      await sendTransactionalEmail({
        to: user.email,
        subject: "Recuperação de senha — Central TBME",
        body: [
          `Olá, ${user.name}.`,
          "",
          "Recebemos uma solicitação para redefinir sua senha na Central TBME.",
          `Acesse o link abaixo (válido por 1 hora):`,
          resetLink,
          "",
          "Se você não solicitou esta alteração, ignore este e-mail.",
        ].join("\n"),
      });

      await logAudit({
        userId: user.id,
        action: "AUTH_PASSWORD_RESET_REQUESTED",
        entity: "User",
        entityId: user.id,
        ip,
      });
    }

    return NextResponse.json({
      message:
        "Se o e-mail estiver cadastrado e ativo, enviaremos instruções para redefinir sua senha.",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
