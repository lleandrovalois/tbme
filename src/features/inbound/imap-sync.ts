import { ImapFlow } from "imapflow";
import { simpleParser, AddressObject } from "mailparser";
import { InboundEmailStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { ALLOWED_ATTACHMENT_MIME_TYPES, getMaxAttachmentBytes } from "@/lib/storage";
import { extractProtocolFromEmailFields, ingestInboundEmail } from "./service";

export interface ImapSyncSummary {
  configured: boolean;
  mailbox: string;
  scannedUnseen: number;
  skippedIrrelevant: number;
  matched: number;
  unmatched: number;
  duplicates: number;
  errors: number;
}

export function isImapConfigured(): boolean {
  return Boolean(
    process.env.IMAP_HOST?.trim() &&
      process.env.IMAP_USER?.trim() &&
      process.env.IMAP_PASS?.trim()
  );
}

function extractFirstAddress(
  obj: AddressObject | AddressObject[] | undefined
): { address: string; name?: string } | null {
  if (!obj) return null;
  const list = Array.isArray(obj) ? obj : [obj];
  for (const entry of list) {
    for (const item of entry.value ?? []) {
      if (item.address) {
        return { address: item.address.trim().toLowerCase(), name: item.name || undefined };
      }
    }
  }
  return null;
}

function extractAllAddresses(obj: AddressObject | AddressObject[] | undefined): string[] {
  if (!obj) return [];
  const list = Array.isArray(obj) ? obj : [obj];
  const out: string[] = [];
  for (const entry of list) {
    for (const item of entry.value ?? []) {
      if (item.address) out.push(item.address.trim().toLowerCase());
    }
  }
  return out;
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function isAutomatedOrBounceAddress(email: string): boolean {
  const lower = email.toLowerCase();
  return (
    lower.startsWith("mailer-daemon@") ||
    lower.startsWith("postmaster@") ||
    lower.startsWith("bounce@") ||
    lower.startsWith("no-reply@") ||
    lower.startsWith("noreply@")
  );
}

/**
 * Conecta via IMAP à caixa de e-mail real da Central TBME, lê mensagens não lidas
 * relevantes (respostas de threads TBME, protocolos ou remetentes de fábricas cadastradas),
 * importa respostas e anexos via ingestInboundEmail() e marca apenas as processadas como lidas.
 */
export async function runImapSyncJob(now = new Date()): Promise<ImapSyncSummary> {
  const mailbox = (process.env.IMAP_MAILBOX || "INBOX").trim();

  if (!isImapConfigured()) {
    return {
      configured: false,
      mailbox,
      scannedUnseen: 0,
      skippedIrrelevant: 0,
      matched: 0,
      unmatched: 0,
      duplicates: 0,
      errors: 0,
    };
  }

  const jobRun = await db.jobRun.create({
    data: {
      jobName: "sync-factory-replies",
      status: "RUNNING",
      startedAt: now,
    },
  });

  const client = new ImapFlow({
    host: process.env.IMAP_HOST!.trim(),
    port: Number(process.env.IMAP_PORT || 993),
    secure: (process.env.IMAP_SECURE || "true").toLowerCase() !== "false",
    auth: {
      user: process.env.IMAP_USER!.trim(),
      pass: process.env.IMAP_PASS!.trim(),
    },
    logger: false,
  });

  const summary: ImapSyncSummary = {
    configured: true,
    mailbox,
    scannedUnseen: 0,
    skippedIrrelevant: 0,
    matched: 0,
    unmatched: 0,
    duplicates: 0,
    errors: 0,
  };

  try {
    const [activeFactories] = await Promise.all([
      db.factory.findMany({
        where: { active: true },
        select: { formalizationEmail: true },
      }),
    ]);

    const knownFactoryEmails = new Set(
      activeFactories.map((f) => f.formalizationEmail.trim().toLowerCase())
    );

    const lookbackDays = Math.max(1, Number(process.env.IMAP_LOOKBACK_DAYS || 7));
    const sinceDate = new Date(now.getTime() - lookbackDays * 24 * 3600 * 1000);
    const maxBytes = getMaxAttachmentBytes();

    await client.connect();
    const lock = await client.getMailboxLock(mailbox);

    try {
      // Busca mensagens recentes (incluindo lidas para suportar respostas enviadas pela própria conta no Gmail)
      const uids = await client.search({ since: sinceDate }, { uid: true });
      const targetUids = Array.isArray(uids) ? uids.slice(-40) : [];
      summary.scannedUnseen = targetUids.length;

      for (const uid of targetUids) {
        try {
          const msg = await client.fetchOne(
            uid,
            { source: true, uid: true, flags: true },
            { uid: true }
          );
          if (!msg || !msg.source) continue;

          const isAlreadySeen = Boolean(msg.flags && msg.flags.has("\\Seen"));
          const parsed = await simpleParser(msg.source);

          // 1. Anti-loop: ignora e-mails enviados pela própria Central TBME
          const outboundHeader = parsed.headers.get("x-tbme-outbound");
          if (outboundHeader && String(outboundHeader).toLowerCase() === "true") {
            summary.skippedIrrelevant += 1;
            continue;
          }

          // Ignora auto-respostas (férias/ausência)
          const autoSubmitted = parsed.headers.get("auto-submitted");
          if (autoSubmitted && String(autoSubmitted).toLowerCase() !== "no") {
            summary.skippedIrrelevant += 1;
            continue;
          }

          const fromInfo = extractFirstAddress(parsed.from);
          if (!fromInfo || isAutomatedOrBounceAddress(fromInfo.address)) {
            summary.skippedIrrelevant += 1;
            continue;
          }

          const messageId =
            parsed.messageId?.trim() || `<imap-uid-${uid}-${Date.now()}@${mailbox}>`;

          // 2. Evita reprocessar e-mails já enviados (EmailLog.providerId) ou já ingeridos
          const [existingOutbound, existingInbound] = await Promise.all([
            db.emailLog.findFirst({
              where: { providerId: messageId },
              select: { id: true },
            }),
            db.inboundEmail.findUnique({
              where: { messageId },
              select: { id: true },
            }),
          ]);

          if (existingOutbound) {
            summary.skippedIrrelevant += 1;
            continue;
          }

          if (existingInbound) {
            summary.duplicates += 1;
            await client.messageFlagsAdd(uid, ["\\Seen"], { uid: true });
            continue;
          }

          const toAddresses = extractAllAddresses(parsed.to);
          const deliveredToHeader = parsed.headers.get("delivered-to");
          if (deliveredToHeader && typeof deliveredToHeader === "string") {
            toAddresses.push(deliveredToHeader.trim().toLowerCase());
          }
          const toAddress =
            toAddresses.find((addr) => addr.includes("+tbme-")) ||
            toAddresses[0] ||
            process.env.IMAP_USER!.trim().toLowerCase();

          const subject = (parsed.subject || "(Sem assunto)").trim();
          const rawText =
            (parsed.text && parsed.text.trim().length > 0
              ? parsed.text.trim()
              : parsed.html
                ? stripHtmlTags(parsed.html)
                : "") || "(Mensagem sem conteúdo de texto)";

          const inReplyTo = parsed.inReplyTo?.trim() || null;
          const references = Array.isArray(parsed.references)
            ? parsed.references.map((r) => r.trim()).filter(Boolean)
            : typeof parsed.references === "string"
              ? [parsed.references.trim()].filter(Boolean)
              : [];

          // 3. Filtro de relevância para proteger caixas compartilhadas/pessoais:
          // só processa se tiver protocolo, responder a uma thread nossa ou vier de fábrica cadastrada
          const hasProtocol = Boolean(
            extractProtocolFromEmailFields({ toAddress, subject, bodyText: rawText })
          );

          let matchesOurThread = false;
          const threadIds = [...(inReplyTo ? [inReplyTo] : []), ...references];
          if (!hasProtocol && threadIds.length > 0) {
            const log = await db.emailLog.findFirst({
              where: { providerId: { in: threadIds }, requestId: { not: null } },
              select: { id: true },
            });
            matchesOurThread = Boolean(log);
          }

          const fromKnownFactory = knownFactoryEmails.has(fromInfo.address);
          const isSelfAccount =
            fromInfo.address === process.env.IMAP_USER!.trim().toLowerCase();
          const mentionsTbme = /\btbme\b/i.test(subject);

          // E-mails com protocolo ou respondendo a thread TBME são capturados mesmo se já marcados como lidos.
          // E-mails avulsos sem protocolo só entram na Triagem se NÃO lidos; e se a mesma conta for usada como
          // caixa IMAP e fábrica (ex.: testes), exige menção a "TBME" no assunto para não importar e-mails pessoais.
          if (!hasProtocol && !matchesOurThread) {
            if (!fromKnownFactory || isAlreadySeen) {
              summary.skippedIrrelevant += 1;
              continue;
            }
            if (isSelfAccount && !mentionsTbme) {
              summary.skippedIrrelevant += 1;
              continue;
            }
          }

          // 4. Converte anexos válidos
          const attachments = (parsed.attachments ?? [])
            .filter(
              (att) =>
                att.content &&
                att.content.length > 0 &&
                att.content.length <= maxBytes &&
                ALLOWED_ATTACHMENT_MIME_TYPES.has(att.contentType)
            )
            .slice(0, 5)
            .map((att) => ({
              filename: att.filename || "anexo-fabrica",
              contentType: att.contentType,
              contentBase64: att.content.toString("base64"),
            }));

          const res = await ingestInboundEmail({
            messageId,
            fromAddress: fromInfo.address,
            fromName: fromInfo.name ?? null,
            toAddress,
            subject,
            bodyText: rawText,
            inReplyTo,
            references,
            attachments,
          });

          if (res.duplicate) {
            summary.duplicates += 1;
          } else if (res.status === InboundEmailStatus.MATCHED) {
            summary.matched += 1;
          } else {
            summary.unmatched += 1;
          }

          // Marca como lido no IMAP apenas mensagens efetivamente ingeridas pela TBME
          await client.messageFlagsAdd(uid, ["\\Seen"], { uid: true });
        } catch (msgErr) {
          summary.errors += 1;
          console.error(`[imap-sync] Erro ao processar UID ${uid}:`, msgErr);
        }
      }
    } finally {
      lock.release();
    }

    await client.logout();

    await db.jobRun.update({
      where: { id: jobRun.id },
      data: {
        status: "SUCCESS",
        summary: summary as unknown as object,
        finishedAt: new Date(),
      },
    });

    return summary;
  } catch (err) {
    try {
      await client.logout();
    } catch {
      // ignora erro ao fechar conexão já caída
    }

    const cleanErr = (err instanceof Error ? err.message : "Erro IMAP desconhecido")
      .replace(/[^\x20-\x7EÀ-ÿ]/g, " ")
      .slice(0, 500);

    await db.jobRun.update({
      where: { id: jobRun.id },
      data: {
        status: "FAILED",
        error: cleanErr,
        finishedAt: new Date(),
      },
    });
    throw err;
  }
}
