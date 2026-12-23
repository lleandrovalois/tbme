import { describe, it, expect } from "vitest";
import { RequestStatus } from "@prisma/client";
import { canTransitionStatus, isTerminalStatus } from "@/features/requests/state-machine";
import { transitionStatusSchema } from "@/features/requests/schemas";

describe("Request state machine", () => {
  it("allows valid workflow transitions including return to EM_TRIAGEM", () => {
    expect(canTransitionStatus(RequestStatus.NOVA, RequestStatus.EM_TRIAGEM)).toBe(true);
    expect(canTransitionStatus(RequestStatus.EM_TRIAGEM, RequestStatus.AGUARDANDO_VENDEDOR)).toBe(true);
    expect(canTransitionStatus(RequestStatus.AGUARDANDO_VENDEDOR, RequestStatus.EM_TRIAGEM)).toBe(true);
    expect(canTransitionStatus(RequestStatus.EM_TRIAGEM, RequestStatus.FORMALIZADA_FABRICA)).toBe(true);
    expect(canTransitionStatus(RequestStatus.FORMALIZADA_FABRICA, RequestStatus.AGUARDANDO_FABRICA)).toBe(true);
    expect(canTransitionStatus(RequestStatus.AGUARDANDO_FABRICA, RequestStatus.EM_TRIAGEM)).toBe(true);
    expect(canTransitionStatus(RequestStatus.AGUARDANDO_FABRICA, RequestStatus.CONCLUIDA)).toBe(true);
  });

  it("rejects invalid transitions and transitions out of terminal states", () => {
    expect(canTransitionStatus(RequestStatus.NOVA, RequestStatus.CONCLUIDA)).toBe(false);
    expect(canTransitionStatus(RequestStatus.NOVA, RequestStatus.AGUARDANDO_FABRICA)).toBe(false);
    expect(canTransitionStatus(RequestStatus.CONCLUIDA, RequestStatus.EM_TRIAGEM)).toBe(false);
    expect(canTransitionStatus(RequestStatus.CANCELADA, RequestStatus.NOVA)).toBe(false);
    expect(canTransitionStatus(RequestStatus.RECUSADA_FABRICA, RequestStatus.EM_TRIAGEM)).toBe(false);
    expect(isTerminalStatus(RequestStatus.CONCLUIDA)).toBe(true);
    expect(isTerminalStatus(RequestStatus.CANCELADA)).toBe(true);
    expect(isTerminalStatus(RequestStatus.RECUSADA_FABRICA)).toBe(true);
  });

  it("requires reason for CANCELADA and RECUSADA_FABRICA", () => {
    const cancelFail = transitionStatusSchema.safeParse({ status: RequestStatus.CANCELADA });
    expect(cancelFail.success).toBe(false);

    const cancelOk = transitionStatusSchema.safeParse({
      status: RequestStatus.CANCELADA,
      cancelReason: "Cliente desistiu do pedido",
    });
    expect(cancelOk.success).toBe(true);

    const refusalFail = transitionStatusSchema.safeParse({
      status: RequestStatus.RECUSADA_FABRICA,
    });
    expect(refusalFail.success).toBe(false);

    const refusalOk = transitionStatusSchema.safeParse({
      status: RequestStatus.RECUSADA_FABRICA,
      refusalReason: "Pedido já faturado pela fábrica",
    });
    expect(refusalOk.success).toBe(true);
  });
});
