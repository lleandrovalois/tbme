import { describe, it, expect } from "vitest";
import { RequestStatus } from "@prisma/client";
import {
  extractProtocolFromEmailFields,
  stripQuotedEmailText,
} from "@/features/inbound/service";
import { buildInboundReplyAddress } from "@/lib/email";
import { canTransitionStatus } from "@/features/requests/state-machine";

describe("Factory reply monitoring (unit)", () => {
  it("extracts protocol from Reply-To plus addressing with highest priority", () => {
    const res = extractProtocolFromEmailFields({
      toAddress: "respostas+TBME-2026-000042@central.tbme.local",
      subject: "Re: Pedido TBME-2026-000001",
      bodyText: "Confirmado.",
    });
    expect(res).toEqual({ protocol: "TBME-2026-000042", matchedBy: "REPLY_TO_TOKEN" });
  });

  it("extracts protocol from subject when Reply-To has no token", () => {
    const res = extractProtocolFromEmailFields({
      toAddress: "respostas@central.tbme.local",
      subject: "Re: [TBME] TBME-2026-000015 — Alteração de grade",
      bodyText: "Segue retorno aprovado.",
    });
    expect(res).toEqual({ protocol: "TBME-2026-000015", matchedBy: "SUBJECT_PROTOCOL" });
  });

  it("returns null when email has no protocol anywhere", () => {
    const res = extractProtocolFromEmailFields({
      toAddress: "respostas@central.tbme.local",
      subject: "Posição de faturamento — Cliente X",
      bodyText: "Aprovamos a alteração solicitada ontem.",
    });
    expect(res).toBeNull();
  });

  it("strips quoted reply thread from email body", () => {
    const raw = [
      "Aprovado! Segue faturamento para sexta-feira.",
      "",
      "Em 29/12/2026 14:20, Central TBME escreveu:",
      "> Formalizamos abaixo a solicitação...",
      "> Protocolo: TBME-2026-000010",
    ].join("\n");

    expect(stripQuotedEmailText(raw)).toBe("Aprovado! Segue faturamento para sexta-feira.");
  });

  it("allows state transitions into and out of RETORNO_FABRICA", () => {
    expect(canTransitionStatus(RequestStatus.AGUARDANDO_FABRICA, RequestStatus.RETORNO_FABRICA)).toBe(true);
    expect(canTransitionStatus(RequestStatus.FORMALIZADA_FABRICA, RequestStatus.RETORNO_FABRICA)).toBe(true);
    expect(canTransitionStatus(RequestStatus.RETORNO_FABRICA, RequestStatus.CONCLUIDA)).toBe(true);
    expect(canTransitionStatus(RequestStatus.RETORNO_FABRICA, RequestStatus.AGUARDANDO_VENDEDOR)).toBe(true);
    expect(canTransitionStatus(RequestStatus.RETORNO_FABRICA, RequestStatus.RECUSADA_FABRICA)).toBe(true);
    expect(canTransitionStatus(RequestStatus.NOVA, RequestStatus.RETORNO_FABRICA)).toBe(false);
  });

  it("builds Reply-To address respecting EMAIL_REPLY_TO and plus addressing", () => {
    const prevReplyTo = process.env.EMAIL_REPLY_TO;
    const prevPlus = process.env.EMAIL_REPLY_TO_PLUS_ADDRESSING;
    try {
      process.env.EMAIL_REPLY_TO = "central.tbme@gmail.com";
      process.env.EMAIL_REPLY_TO_PLUS_ADDRESSING = "true";
      expect(buildInboundReplyAddress("TBME-2026-000042")).toBe(
        "central.tbme+TBME-2026-000042@gmail.com"
      );

      process.env.EMAIL_REPLY_TO_PLUS_ADDRESSING = "false";
      expect(buildInboundReplyAddress("TBME-2026-000042")).toBe("central.tbme@gmail.com");
    } finally {
      if (prevReplyTo === undefined) delete process.env.EMAIL_REPLY_TO;
      else process.env.EMAIL_REPLY_TO = prevReplyTo;
      if (prevPlus === undefined) delete process.env.EMAIL_REPLY_TO_PLUS_ADDRESSING;
      else process.env.EMAIL_REPLY_TO_PLUS_ADDRESSING = prevPlus;
    }
  });
});
