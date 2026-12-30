import { Prisma } from "@prisma/client";
import { db } from "./db";
import { sendTransactionalEmail } from "./email";

export type NotificationChannel = "INTERNAL" | "EMAIL" | "WHATSAPP_FUTURO";

export interface DispatchNotificationInput {
  userId: string;
  userEmail?: string;
  requestId?: string | null;
  type: string;
  title: string;
  message: string;
  dedupeKey?: string;
  channels?: NotificationChannel[];
}

/**
 * Dispatcher de notificações extensível.
 * MVP: suporta canais INTERNAL (sino no app) e EMAIL.
 * Arquitetura pronta para plugar WHATSAPP_FUTURO (Meta Cloud API) sem alterar os serviços de domínio.
 */
export async function dispatchNotification(
  input: DispatchNotificationInput
): Promise<{ created: boolean; notificationId?: string }> {
  const channels = input.channels ?? ["INTERNAL"];

  let notificationId: string | undefined;
  let created = false;

  if (channels.includes("INTERNAL")) {
    if (input.dedupeKey) {
      const existing = await db.notification.findUnique({
        where: { dedupeKey: input.dedupeKey },
        select: { id: true },
      });
      if (existing) {
        return { created: false, notificationId: existing.id };
      }
    }

    try {
      const notif = await db.notification.create({
        data: {
          userId: input.userId,
          requestId: input.requestId ?? null,
          type: input.type,
          title: input.title,
          message: input.message,
          dedupeKey: input.dedupeKey,
        },
      });
      notificationId = notif.id;
      created = true;
    } catch (err) {
      if (
        input.dedupeKey &&
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        return { created: false };
      }
      throw err;
    }
  }

  if (channels.includes("EMAIL")) {
    let email = input.userEmail;
    if (!email) {
      const u = await db.user.findUnique({
        where: { id: input.userId },
        select: { email: true, active: true },
      });
      if (u?.active) email = u.email;
    }

    if (email) {
      await sendTransactionalEmail({
        to: email,
        subject: `[Central TBME] ${input.title}`,
        body: input.message,
        requestId: input.requestId ?? null,
      });
    }
  }

  return { created, notificationId };
}
