import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { canManageSettings } from "@/lib/rbac";
import { AppError, getClientIp, handleApiError } from "@/lib/http";
import { logAudit } from "@/lib/audit";
import { generateLogicalBackup } from "@/features/reports/service";

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);
    if (!canManageSettings(user.role)) {
      throw new AppError("Apenas a gestão pode exportar o backup completo", 403);
    }

    const backup = await generateLogicalBackup();
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

    await logAudit({
      userId: user.id,
      action: "LOGICAL_BACKUP_EXPORTED",
      entity: "System",
      details: { counts: backup.counts },
      ip: getClientIp(req),
    });

    return new NextResponse(JSON.stringify(backup, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="tbme-backup-${stamp}.json"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
