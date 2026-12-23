import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { canViewDashboardAndReports } from "@/lib/rbac";
import { AppError, getClientIp, handleApiError } from "@/lib/http";
import { logAudit } from "@/lib/audit";
import {
  generateReportCsv,
  generateReportXlsx,
  queryReportRows,
  reportFilterSchema,
} from "@/features/reports/service";

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);
    if (!canViewDashboardAndReports(user.role)) {
      throw new AppError("Sem permissão para exportar relatórios", 403);
    }

    const sp = req.nextUrl.searchParams;
    const format = (sp.get("format") || "csv").toLowerCase();
    const filters = reportFilterSchema.parse({
      startDate: sp.get("startDate") || undefined,
      endDate: sp.get("endDate") || undefined,
      factoryId: sp.get("factoryId") || undefined,
      sellerId: sp.get("sellerId") || undefined,
      typeId: sp.get("typeId") || undefined,
      status: sp.get("status") || undefined,
    });

    const rows = await queryReportRows(filters);
    const stamp = new Date().toISOString().slice(0, 10);

    await logAudit({
      userId: user.id,
      action: "REPORT_EXPORTED",
      entity: "Report",
      details: { format, filters, rowCount: rows.length },
      ip: getClientIp(req),
    });

    if (format === "xlsx") {
      const buffer = await generateReportXlsx(rows);
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="relatorio-tbme-${stamp}.xlsx"`,
        },
      });
    }

    const csv = generateReportCsv(rows);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="relatorio-tbme-${stamp}.csv"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
