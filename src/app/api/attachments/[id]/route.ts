import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { canAccessRequest } from "@/lib/rbac";
import { getStorage } from "@/lib/storage";
import { AppError, handleApiError } from "@/lib/http";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const { id } = await context.params;
    const attachment = await db.attachment.findUnique({
      where: { id },
      include: { request: { select: { sellerId: true } } },
    });

    if (!attachment || !canAccessRequest(user, attachment.request)) {
      throw new AppError("Anexo não encontrado", 404);
    }

    const buffer = await getStorage().getObject(attachment.storageKey);
    const safeFilename = attachment.originalName.replace(/["\r\n]/g, "_");

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": attachment.mimeType,
        "Content-Disposition": `attachment; filename="${safeFilename}"`,
        "Content-Length": String(buffer.length),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
