import { Prisma, RequestStatus } from "@prisma/client";
import ExcelJS from "exceljs";
import { z } from "zod";
import { db } from "@/lib/db";
import { PRIORITY_LABELS, STATUS_LABELS } from "@/features/requests/state-machine";
import { formatDateTimeBR } from "@/lib/utils";

export const reportFilterSchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  factoryId: z.string().optional(),
  sellerId: z.string().optional(),
  typeId: z.string().optional(),
  status: z.nativeEnum(RequestStatus).optional(),
});

export type ReportFilter = z.infer<typeof reportFilterSchema>;

export async function queryReportRows(filters: ReportFilter) {
  const where: Prisma.RequestWhereInput = {};

  if (filters.startDate || filters.endDate) {
    where.createdAt = {};
    if (filters.startDate) {
      where.createdAt.gte = new Date(`${filters.startDate}T00:00:00.000Z`);
    }
    if (filters.endDate) {
      where.createdAt.lte = new Date(`${filters.endDate}T23:59:59.999Z`);
    }
  }
  if (filters.factoryId) where.factoryId = filters.factoryId;
  if (filters.sellerId) where.sellerId = filters.sellerId;
  if (filters.typeId) where.typeId = filters.typeId;
  if (filters.status) where.status = filters.status;

  const rows = await db.request.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: {
      factory: { select: { name: true } },
      type: { select: { name: true } },
      seller: { select: { name: true } },
      assignee: { select: { name: true } },
    },
  });

  return rows.map((r) => ({
    id: r.id,
    protocol: r.protocol,
    createdAt: formatDateTimeBR(r.createdAt),
    dueAt: formatDateTimeBR(r.dueAt),
    completedAt: formatDateTimeBR(r.completedAt),
    factory: r.factory.name,
    type: r.type.name,
    seller: r.seller.name,
    assignee: r.assignee?.name ?? "Sem responsável",
    clientName: r.clientName,
    orderNumber: r.orderNumber ?? "",
    title: r.title,
    priority: PRIORITY_LABELS[r.priority],
    status: STATUS_LABELS[r.status],
    statusRaw: r.status,
  }));
}

export type ReportRow = Awaited<ReturnType<typeof queryReportRows>>[number];

function escapeCsvCell(value: string): string {
  const needsQuotes = /[";,\n\r]/.test(value);
  const escaped = value.replace(/"/g, '""');
  return needsQuotes ? `"${escaped}"` : escaped;
}

export function generateReportCsv(rows: ReportRow[]): string {
  const headers = [
    "Protocolo",
    "Abertura",
    "Prazo SLA",
    "Conclusão",
    "Fábrica",
    "Tipo",
    "Vendedor",
    "Responsável",
    "Cliente",
    "Pedido",
    "Título",
    "Prioridade",
    "Status",
  ];

  const lines = [
    headers.join(";"),
    ...rows.map((r) =>
      [
        r.protocol,
        r.createdAt,
        r.dueAt,
        r.completedAt,
        r.factory,
        r.type,
        r.seller,
        r.assignee,
        r.clientName,
        r.orderNumber,
        r.title,
        r.priority,
        r.status,
      ]
        .map((c) => escapeCsvCell(String(c ?? "")))
        .join(";")
    ),
  ];

  // BOM UTF-8 para compatibilidade com Excel em pt-BR
  return "\uFEFF" + lines.join("\r\n");
}

export async function generateReportXlsx(rows: ReportRow[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Central TBME";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Solicitações");
  sheet.columns = [
    { header: "Protocolo", key: "protocol", width: 20 },
    { header: "Abertura", key: "createdAt", width: 18 },
    { header: "Prazo SLA", key: "dueAt", width: 18 },
    { header: "Conclusão", key: "completedAt", width: 18 },
    { header: "Fábrica", key: "factory", width: 16 },
    { header: "Tipo", key: "type", width: 28 },
    { header: "Vendedor", key: "seller", width: 20 },
    { header: "Responsável", key: "assignee", width: 20 },
    { header: "Cliente", key: "clientName", width: 26 },
    { header: "Pedido", key: "orderNumber", width: 16 },
    { header: "Título", key: "title", width: 34 },
    { header: "Prioridade", key: "priority", width: 12 },
    { header: "Status", key: "status", width: 22 },
  ];

  sheet.getRow(1).font = { bold: true };
  for (const row of rows) {
    sheet.addRow(row);
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function generateLogicalBackup() {
  const [
    users,
    factories,
    requestTypes,
    slaRules,
    requests,
    requestEvents,
    attachments,
    emailTemplates,
    emailLogs,
    inboundEmails,
    notifications,
    auditLogs,
    systemSettings,
    jobRuns,
  ] = await Promise.all([
    db.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        active: true,
        createdAt: true,
        updatedAt: true,
        sellerProfile: true,
      },
    }),
    db.factory.findMany(),
    db.requestType.findMany(),
    db.slaRule.findMany(),
    db.request.findMany(),
    db.requestEvent.findMany(),
    db.attachment.findMany(),
    db.emailTemplate.findMany(),
    db.emailLog.findMany(),
    db.inboundEmail.findMany(),
    db.notification.findMany(),
    db.auditLog.findMany(),
    db.systemSetting.findMany(),
    db.jobRun.findMany(),
  ]);

  return {
    exportedAt: new Date().toISOString(),
    version: "1.0",
    counts: {
      users: users.length,
      factories: factories.length,
      requestTypes: requestTypes.length,
      slaRules: slaRules.length,
      requests: requests.length,
      requestEvents: requestEvents.length,
      attachments: attachments.length,
      emailTemplates: emailTemplates.length,
      emailLogs: emailLogs.length,
      inboundEmails: inboundEmails.length,
      notifications: notifications.length,
      auditLogs: auditLogs.length,
      systemSettings: systemSettings.length,
      jobRuns: jobRuns.length,
    },
    data: {
      users,
      factories,
      requestTypes,
      slaRules,
      requests,
      requestEvents,
      attachments,
      emailTemplates,
      emailLogs,
      inboundEmails,
      notifications,
      auditLogs,
      systemSettings,
      jobRuns,
    },
  };
}
