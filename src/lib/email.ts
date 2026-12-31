import crypto from "crypto";
import nodemailer from "nodemailer";
import { EmailDirection, EmailStatus } from "@prisma/client";
import { db } from "./db";

export interface EmailAttachmentPayload {
  filename: string;
  content: Buffer;
  contentType: string;
}

export interface SendEmailInput {
  to: string;
  subject: string;
  body: string;
  requestId?: string | null;
  replyTo?: string | null;
  messageId?: string | null;
  inReplyTo?: string | null;
  headers?: Record<string, string>;
  attachments?: EmailAttachmentPayload[];
}

export interface EmailProviderResult {
  status: EmailStatus;
  providerId?: string;
  error?: string;
}

export interface EmailProvider {
  send(input: SendEmailInput): Promise<EmailProviderResult>;
}

export function getInboundEmailDomain(): string {
  return (process.env.EMAIL_INBOUND_DOMAIN || "central.tbme.local").trim().toLowerCase();
}

export function buildInboundReplyAddress(protocol: string): string {
  const cleanProtocol = protocol.trim().toUpperCase();
  const explicitReplyTo = (process.env.EMAIL_REPLY_TO || process.env.IMAP_USER || "").trim();
  if (explicitReplyTo && explicitReplyTo.includes("@")) {
    const usePlus = (process.env.EMAIL_REPLY_TO_PLUS_ADDRESSING || "true").toLowerCase() !== "false";
    if (!usePlus) {
      return explicitReplyTo;
    }
    const [localPart, domain] = explicitReplyTo.split("@");
    const baseLocal = localPart!.split("+")[0]!;
    return `${baseLocal}+${cleanProtocol}@${domain}`;
  }
  return `respostas+${cleanProtocol}@${getInboundEmailDomain()}`;
}

export function buildOutboundMessageId(protocol: string): string {
  const slug = protocol.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  const suffix = crypto.randomBytes(4).toString("hex");
  const explicitReplyTo = (process.env.EMAIL_REPLY_TO || process.env.IMAP_USER || "").trim();
  const domain =
    explicitReplyTo && explicitReplyTo.includes("@")
      ? explicitReplyTo.split("@")[1]!
      : getInboundEmailDomain();
  return `<tbme-${slug}-${Date.now()}-${suffix}@${domain}>`;
}

class DevEmailProvider implements EmailProvider {
  async send(input: SendEmailInput): Promise<EmailProviderResult> {
    return {
      status: EmailStatus.SIMULADO_DEV,
      providerId: input.messageId || `dev-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
    };
  }
}

class SmtpEmailProvider implements EmailProvider {
  async send(input: SendEmailInput): Promise<EmailProviderResult> {
    try {
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === "true",
        auth: process.env.SMTP_USER
          ? {
              user: process.env.SMTP_USER,
              pass: process.env.SMTP_PASS,
            }
          : undefined,
      });

      const info = await transporter.sendMail({
        from: process.env.EMAIL_FROM || "Central TBME <noreply@tbme.local>",
        to: input.to,
        replyTo: input.replyTo || undefined,
        messageId: input.messageId || undefined,
        inReplyTo: input.inReplyTo || undefined,
        headers: {
          "X-TBME-Outbound": "true",
          ...(input.headers ?? {}),
        },
        subject: input.subject,
        text: input.body,
        attachments: input.attachments?.map((a) => ({
          filename: a.filename,
          content: a.content,
          contentType: a.contentType,
        })),
      });

      return {
        status: EmailStatus.ENVIADO,
        providerId: info.messageId || input.messageId || undefined,
      };
    } catch (err) {
      return {
        status: EmailStatus.ERRO,
        error: err instanceof Error ? err.message : "Erro SMTP desconhecido",
      };
    }
  }
}

class ResendEmailProvider implements EmailProvider {
  async send(input: SendEmailInput): Promise<EmailProviderResult> {
    try {
      const apiKey = process.env.RESEND_API_KEY;
      if (!apiKey) {
        throw new Error("RESEND_API_KEY não configurada");
      }

      const headers: Record<string, string> = { ...(input.headers ?? {}) };
      if (input.messageId) headers["Message-ID"] = input.messageId;
      if (input.inReplyTo) headers["In-Reply-To"] = input.inReplyTo;

      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM || "Central TBME <noreply@tbme.local>",
          to: [input.to],
          reply_to: input.replyTo || undefined,
          headers: Object.keys(headers).length > 0 ? headers : undefined,
          subject: input.subject,
          text: input.body,
          attachments: input.attachments?.map((a) => ({
            filename: a.filename,
            content: a.content.toString("base64"),
          })),
        }),
      });

      const data = (await res.json()) as { id?: string; message?: string };
      if (!res.ok) {
        return {
          status: EmailStatus.ERRO,
          error: data.message || `Erro Resend HTTP ${res.status}`,
        };
      }

      return {
        status: EmailStatus.ENVIADO,
        providerId: input.messageId || data.id,
      };
    } catch (err) {
      return {
        status: EmailStatus.ERRO,
        error: err instanceof Error ? err.message : "Erro Resend desconhecido",
      };
    }
  }
}

function resolveEmailProvider(): EmailProvider {
  const provider = (process.env.EMAIL_PROVIDER || "dev").toLowerCase();
  if (provider === "smtp") return new SmtpEmailProvider();
  if (provider === "resend") return new ResendEmailProvider();
  return new DevEmailProvider();
}

export async function sendTransactionalEmail(input: SendEmailInput) {
  const provider = resolveEmailProvider();
  const fromAddress = process.env.EMAIL_FROM || "Central TBME <noreply@tbme.local>";
  const result = await provider.send(input);

  const log = await db.emailLog.create({
    data: {
      requestId: input.requestId ?? null,
      direction: EmailDirection.OUTBOUND,
      fromAddress,
      to: input.to,
      replyTo: input.replyTo ?? null,
      inReplyTo: input.inReplyTo ?? null,
      subject: input.subject,
      body: input.body,
      status: result.status,
      providerId: result.providerId ?? input.messageId ?? null,
      error: result.error ?? null,
    },
  });

  return { log, result };
}

export function renderTemplate(
  template: string,
  variables: Record<string, string | null | undefined>
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => {
    const value = variables[key];
    return value !== undefined && value !== null && value !== "" ? value : "—";
  });
}
