import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { db } from "@/lib/db";
import { getDashboardData } from "@/features/dashboard/service";
import {
  generateLogicalBackup,
  generateReportCsv,
  generateReportXlsx,
  queryReportRows,
} from "@/features/reports/service";
import { OPEN_STATUSES } from "@/features/requests/state-machine";

describe("Dashboard, Reports (CSV/XLSX) and Logical Backup", () => {
  it("dashboard KPIs match database counts exactly", async () => {
    const now = new Date();
    const [dash, expectedOpen, expectedOverdue] = await Promise.all([
      getDashboardData(now),
      db.request.count({ where: { status: { in: OPEN_STATUSES } } }),
      db.request.count({ where: { status: { in: OPEN_STATUSES }, dueAt: { lt: now } } }),
    ]);

    expect(dash.kpis.openCount).toBe(expectedOpen);
    expect(dash.kpis.overdueCount).toBe(expectedOverdue);
    expect(dash.charts.byFactory.length).toBeGreaterThanOrEqual(4);
    expect(dash.charts.bySeller.length).toBeGreaterThanOrEqual(3);
  });

  it("CSV and XLSX exports match filtered database rows faithfully", async () => {
    const malwee = await db.factory.findUniqueOrThrow({ where: { name: "Malwee" } });
    const rows = await queryReportRows({ factoryId: malwee.id });
    const dbCount = await db.request.count({ where: { factoryId: malwee.id } });

    expect(rows.length).toBe(dbCount);
    expect(rows.every((r) => r.factory === "Malwee")).toBe(true);

    // CSV
    const csv = generateReportCsv(rows);
    const csvLines = csv.trim().split(/\r?\n/);
    expect(csvLines.length).toBe(rows.length + 1); // header + rows
    expect(csv).toContain(rows[0]!.protocol);

    // XLSX
    const buffer = await generateReportXlsx(rows);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const sheet = wb.getWorksheet("Solicitações");
    expect(sheet).toBeDefined();
    expect(sheet!.rowCount).toBe(rows.length + 1);
    expect(String(sheet!.getRow(2).getCell(1).value)).toBe(rows[0]!.protocol);
  });

  it("logical backup exports all tables without password hashes", async () => {
    const backup = await generateLogicalBackup();
    expect(backup.counts.requests).toBeGreaterThanOrEqual(40);
    expect(backup.counts.users).toBeGreaterThanOrEqual(7);
    expect(backup.counts.factories).toBeGreaterThanOrEqual(4);

    const firstUser = backup.data.users[0] as Record<string, unknown>;
    expect("passwordHash" in firstUser).toBe(false);
  });
});
