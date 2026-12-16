import NextAuth, { type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { z } from "zod";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { verifyAccountPasswordAttempt } from "@/lib/account-password-attempt";
import { accountCanUsePortal } from "@/lib/account-password-policy";
import { isAuthorizedOwnerEmail } from "@/lib/owner-access";
import { stationLoginEmail, stationUsername } from "@/lib/station-login";

export type Portal = "owner" | "manager" | "staff" | "kitchen";
const credentialsSchema = z.object({ identifier: z.string().trim().min(2), password: z.string().nonempty(), remember: z.enum(["true", "false"]).default("false") });
const rememberedSessionAge = 365 * 24 * 60 * 60;

export function portalSessionCookie(portal: Portal) {
  const secure = process.env.NODE_ENV === "production";
  const prefix = secure ? "__Secure-" : "";
  return {
    name: portal === "owner" ? `${prefix}authjs.session-token` : `${prefix}ajaleye.${portal}.session-token`,
    options: { secure, httpOnly: true, sameSite: "lax" as const, path: "/" },
  };
}

function portalConfig(portal: Portal): NextAuthConfig {
 return {
  trustHost: true,
  pages: { signIn: `/${portal}/login` },
  session: { strategy: "jwt", maxAge: rememberedSessionAge },
  cookies: { sessionToken: portalSessionCookie(portal) },
  providers: [
    ...(portal === "owner" ? [Google({ authorization: { params: { prompt: "select_account" } } })] : []),
    Credentials({
      credentials: { identifier: {}, password: {}, remember: {} },
      async authorize(raw) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const { identifier, password, remember } = parsed.data;
        const station = portal === "staff" || portal === "kitchen";
        let user;
        try {
          const usernameAccount = station ? await prisma.user.findUnique({ where: { email: stationLoginEmail(identifier) } }) : null;
          user = usernameAccount ?? await prisma.user.findFirst({ where: { OR: [{ email: identifier.toLowerCase() }, { ownerId: identifier }, { staffId: identifier.toUpperCase() }], role: portal === "owner" ? "OWNER" : portal === "manager" ? { in: ["OWNER", "MANAGER"] } : "STAFF", active: true } });
        }
        catch {
          return null;
        }
        if (user && (!user.active || !accountCanUsePortal(user, portal) || user.passwordChangeRequired)) return null;
        const username = station && user ? stationUsername(user.email) : null;
        if (username && identifier.toLowerCase() !== username) return null;
        const passwordResult = user ? await verifyAccountPasswordAttempt(user.id, password, 1) : { status: "INVALID" as const };
        if (!user || passwordResult.status !== "VALID") {
          if (user) await prisma.auditLog.create({ data: { propertyId: user.propertyId, userId: user.id, module: "Authentication", action: "LOGIN_FAILED", status: "Failed", description: `${portal === "owner" ? "Owner" : portal === "manager" ? "Manager" : portal === "kitchen" ? "Kitchen station" : "POS centre"} login attempt failed` } });
          return null;
        }
        await prisma.auditLog.create({ data: { propertyId: user.propertyId, userId: user.id, module: "Authentication", action: "LOGIN", status: "Success", description: `${portal === "owner" ? "Owner" : portal === "manager" ? "Manager" : portal === "kitchen" ? "Kitchen station" : "POS centre"} signed in` } });
        return { id: user.id, email: user.email, name: user.name, passwordVersion: user.passwordVersion, remember: remember === "true" };
      },
    }),
  ],
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== "google") return true;
      const email = profile?.email?.toLowerCase();
      if (!email || !isAuthorizedOwnerEmail(email) || profile?.email_verified !== true) return false;
      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing?.active && existing.role === "OWNER" && !existing.passwordChangeRequired) {
        await prisma.auditLog.create({ data: { propertyId: existing.propertyId, userId: existing.id, module: "Authentication", action: "GOOGLE_LOGIN", status: "Success", description: "Owner signed in with Google" } });
        return true;
      }
      return false;
    },
    async jwt({ token, user, account }) {
      delete token.accountCheckUnavailable;
      // Resolve a new login once. Never recreate a revoked session from its email.
      if (user && account) {
        if (account.provider === "credentials") {
          token.userId = user.id;
          const credentials = user as { passwordVersion?: number; remember?: boolean };
          token.passwordVersion = credentials.passwordVersion;
          token.remember = credentials.remember === true;
          token.sessionDeadline = token.remember ? undefined : Date.now() + 8 * 60 * 60 * 1000;
        } else {
          const issued = token.email ? await prisma.user.findUnique({ where: { email: token.email.toLowerCase() } }) : null;
          token.userId = issued?.id;
          token.passwordVersion = issued?.passwordVersion;
          token.remember = true;
        }
      }
      if (typeof token.sessionDeadline === "number" && Date.now() >= token.sessionDeadline) return null;
      if (typeof token.userId === "string") {
        const id = token.userId;
        const readAccount = () => prisma.user.findUnique({ where: { id }, select: { active: true, email: true, role: true, staffId: true, permissions: true, passwordChangeRequired: true, passwordVersion: true } });
        try {
          const current = await readAccount().catch(() => readAccount());
          if (!current?.active || current.passwordChangeRequired || current.passwordVersion !== (token.passwordVersion ?? 0) || !accountCanUsePortal(current, portal)) {
            token.userId = undefined;
          }
        } catch { token.accountCheckUnavailable = true; }
      }
      return token;
    },
    session({ session, token }) {
      const unavailable = token.accountCheckUnavailable === true;
      if (session.user) (session.user as typeof session.user & { id: string }).id = !unavailable && typeof token.userId === "string" ? token.userId : "";
      const renewDue = typeof token.exp === "number" && token.exp - Date.now() / 1000 <= 30 * 24 * 60 * 60;
      return { ...session, accountCheckUnavailable: unavailable, remember: token.remember === true, renewDue };
    },
  },
 };
}

export const portalAuth = {
  owner: NextAuth(portalConfig("owner")),
  manager: NextAuth(portalConfig("manager")),
  staff: NextAuth(portalConfig("staff")),
  kitchen: NextAuth(portalConfig("kitchen")),
};

export const { handlers, signIn } = portalAuth.owner;

export function auth(portal: Portal = "owner") {
  return portalAuth[portal].auth();
}

export async function managementPortal(): Promise<"owner" | "manager"> {
  const requestHeaders = await headers();
  const referer = requestHeaders.get("referer");
  if (referer) {
    try {
      const url = new URL(referer);
      const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
      if (url.host === host && url.pathname.startsWith("/manager/")) return "manager";
    } catch { /* A missing or malformed referrer leaves the default portal. */ }
  }
  return "owner";
}
