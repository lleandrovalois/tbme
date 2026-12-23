import { describe, it, expect, beforeAll } from "vitest";
import { RequestPriority, RequestStatus, UserRole } from "@prisma/client";
import { db } from "@/lib/db";
import { SessionUser } from "@/lib/rbac";
import {
  assignRequest,
  createRequest,
  getRequestDetail,
  listRequests,
  resolveSlaHours,
  transitionRequestStatus,
} from "@/features/requests/service";

describe("Requests domain integration (PostgreSQL)", () => {
  let carlos: SessionUser;
  let marina: SessionUser;
  let natalia: SessionUser;
  let lucia: SessionUser;
  let malweeId: string;
  let tekaId: string;
  let cancelTypeId: string;
  let outroTypeId: string;

  beforeAll(async () => {
    const [uCarlos, uMarina, uNatalia, uLucia, malwee, teka, cancelType, outroType] =
      await Promise.all([
        db.user.findUniqueOrThrow({ where: { email: "carlos@tbme.com.br" } }),
        db.user.findUniqueOrThrow({ where: { email: "marina@tbme.com.br" } }),
        db.user.findUniqueOrThrow({ where: { email: "natalia@tbme.com.br" } }),
        db.user.findUniqueOrThrow({ where: { email: "lucia@tbme.com.br" } }),
        db.factory.findUniqueOrThrow({ where: { name: "Malwee" } }),
        db.factory.findUniqueOrThrow({ where: { name: "Teka" } }),
        db.requestType.findUniqueOrThrow({ where: { name: "Cancelamento de pedido" } }),
        db.requestType.findUniqueOrThrow({ where: { name: "Outro" } }),
      ]);

    carlos = { id: uCarlos.id, name: uCarlos.name, email: uCarlos.email, role: UserRole.VENDEDOR };
    marina = { id: uMarina.id, name: uMarina.name, email: uMarina.email, role: UserRole.VENDEDOR };
    natalia = {
      id: uNatalia.id,
      name: uNatalia.name,
      email: uNatalia.email,
      role: UserRole.ADMINISTRATIVO,
    };
    lucia = {
      id: uLucia.id,
      name: uLucia.name,
      email: uLucia.email,
      role: UserRole.ADMINISTRATIVO,
    };
    malweeId = malwee.id;
    tekaId = teka.id;
    cancelTypeId = cancelType.id;
    outroTypeId = outroType.id;
  });

  it("calculates SLA using factory-specific rule when available and falls back to type default", async () => {
    // Seed defines Cancelamento de pedido (default 12h) + Malwee specific = 8h
    const malweeCancelSla = await resolveSlaHours(cancelTypeId, malweeId);
    expect(malweeCancelSla).toBe(8);

    const tekaCancelSla = await resolveSlaHours(cancelTypeId, tekaId);
    expect(tekaCancelSla).toBe(12);

    const tekaOutroSla = await resolveSlaHours(outroTypeId, tekaId);
    expect(tekaOutroSla).toBe(48);
  });

  it("creates request with unique protocol, enforces seller isolation, and shares queue between admins", async () => {
    const created = await createRequest(carlos, {
      typeId: cancelTypeId,
      factoryId: malweeId,
      clientName: "Cliente Teste Integração Ltda",
      orderNumber: "PED-INT-001",
      title: "Cancelamento urgente teste",
      description: "Teste automatizado de criação e isolamento de solicitação.",
      priority: RequestPriority.ALTA,
    });

    expect(created.protocol).toMatch(/^TBME-\d{4}-\d{6}$/);
    const diffHours = Math.round(
      (created.dueAt.getTime() - created.createdAt.getTime()) / (1000 * 60 * 60)
    );
    expect(diffHours).toBe(8);

    // Carlos consegue ver
    const detailCarlos = await getRequestDetail(carlos, created.id);
    expect(detailCarlos.protocol).toBe(created.protocol);

    // Marina (outra vendedora) NÃO consegue ver nem na lista nem no detalhe
    await expect(getRequestDetail(marina, created.id)).rejects.toThrow("Solicitação não encontrada");
    const marinaList = await listRequests(marina, {
      page: 1,
      pageSize: 50,
      q: created.protocol,
      sortBy: "dueAt",
      sortDir: "asc",
    });
    expect(marinaList.total).toBe(0);

    // Natália e Lúcia enxergam a mesma solicitação na fila compartilhada
    const nataliaList = await listRequests(natalia, {
      page: 1,
      pageSize: 10,
      q: created.protocol,
      sortBy: "dueAt",
      sortDir: "asc",
    });
    const luciaList = await listRequests(lucia, {
      page: 1,
      pageSize: 10,
      q: created.protocol,
      sortBy: "dueAt",
      sortDir: "asc",
    });
    expect(nataliaList.total).toBe(1);
    expect(luciaList.total).toBe(1);

    // Atribuição para Lúcia fica registrada na linha do tempo
    await assignRequest(natalia, created.id, lucia.id);
    const detailAfterAssign = await getRequestDetail(natalia, created.id);
    expect(detailAfterAssign.assignee?.id).toBe(lucia.id);
    expect(
      detailAfterAssign.events.some(
        (e) => e.type === "RESPONSAVEL_ALTERADO" && e.comment?.includes(lucia.name)
      )
    ).toBe(true);

    // Transição inválida rejeitada (NOVA -> CONCLUIDA)
    await expect(
      transitionRequestStatus(lucia, created.id, { status: RequestStatus.CONCLUIDA })
    ).rejects.toThrow(/Transição inválida/);

    // Transição válida NOVA -> EM_TRIAGEM -> CANCELADA com motivo
    await transitionRequestStatus(lucia, created.id, { status: RequestStatus.EM_TRIAGEM });
    const canceled = await transitionRequestStatus(lucia, created.id, {
      status: RequestStatus.CANCELADA,
      cancelReason: "Cancelamento de teste automatizado",
    });
    expect(canceled.status).toBe(RequestStatus.CANCELADA);
    expect(canceled.cancelReason).toBe("Cancelamento de teste automatizado");

    // Auditoria registrada
    const auditEntry = await db.auditLog.findFirst({
      where: { entity: "Request", entityId: created.id, action: "REQUEST_STATUS_CHANGED" },
    });
    expect(auditEntry).not.toBeNull();
  });

  it("forbids physical deletion of requests in the domain layer", async () => {
    const mod = await import("@/features/requests/service");
    expect("deleteRequest" in mod).toBe(false);
    expect("removeRequest" in mod).toBe(false);
  });
});
