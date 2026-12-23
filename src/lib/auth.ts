import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { UserRole } from "@prisma/client";
import { db } from "./db";
import { checkRateLimit, resetRateLimit } from "./rate-limit";
import { logAudit } from "./audit";
import { SessionUser } from "./rbac";

const loginSchema = z.object({
  email: z.string().email("E-mail inválido"),
  password: z.string().min(6, "Senha inválida"),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: {
    strategy: "jwt",
    maxAge: 60 * 60 * 12, // 12 horas
  },
  pages: {
    signIn: "/login",
  },
  providers: [
    Credentials({
      name: "Credenciais",
      credentials: {
        email: { label: "E-mail", type: "email" },
        password: { label: "Senha", type: "password" },
      },
      async authorize(rawCredentials, req) {
        const parsed = loginSchema.safeParse(rawCredentials);
        if (!parsed.success) return null;

        const email = parsed.data.email.trim().toLowerCase();
        const forwarded = req?.headers?.get?.("x-forwarded-for") ?? "local";
        const ip = forwarded.split(",")[0]?.trim() || "local";
        const rateKey = `login:${email}:${ip}`;

        const limit = checkRateLimit(rateKey, 10, 15 * 60 * 1000);
        if (!limit.allowed) {
          await logAudit({
            action: "AUTH_RATE_LIMITED",
            entity: "User",
            details: { email },
            ip,
          });
          throw new Error("RATE_LIMITED");
        }

        const user = await db.user.findUnique({ where: { email } });
        if (!user || !user.active) {
          await logAudit({
            userId: user?.id ?? null,
            action: "AUTH_LOGIN_FAILED",
            entity: "User",
            entityId: user?.id ?? null,
            details: { email, reason: !user ? "not_found" : "inactive" },
            ip,
          });
          return null;
        }

        const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
        if (!valid) {
          await logAudit({
            userId: user.id,
            action: "AUTH_LOGIN_FAILED",
            entity: "User",
            entityId: user.id,
            details: { email, reason: "invalid_password" },
            ip,
          });
          return null;
        }

        resetRateLimit(rateKey);
        await logAudit({
          userId: user.id,
          action: "AUTH_LOGIN_SUCCESS",
          entity: "User",
          entityId: user.id,
          details: { email, role: user.role },
          ip,
        });

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = (user as { role: UserRole }).role;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.id) {
        session.user.id = String(token.id);
        session.user.role = token.role as UserRole;
      }
      return session;
    },
  },
});

export async function getCurrentUser(): Promise<SessionUser | null> {
  const session = await auth();
  if (!session?.user?.id) return null;

  const dbUser = await db.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, email: true, role: true, active: true },
  });

  if (!dbUser || !dbUser.active) return null;
  return {
    id: dbUser.id,
    name: dbUser.name,
    email: dbUser.email,
    role: dbUser.role,
  };
}
