import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { verifyAccountPasswordAttempt } from "@/lib/account-password-attempt";
import { accountCanUsePortal } from "@/lib/account-password-policy";

const credentialsSchema = z.object({ identifier: z.string().trim().min(3), password: z.string().min(8), portal: z.enum(["owner", "manager", "staff", "kitchen"]).default("owner") });

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  pages: { signIn: "/owner/login" },
  session: { strategy: "jwt", maxAge: 60 * 60 * 8 },
  providers: [
    Google({ authorization: { params: { prompt: "select_account" } } }),
    Credentials({
      credentials: { identifier: {}, password: {}, portal: {} },
      async authorize(raw) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const { identifier, password, portal } = parsed.data;
        let user;
        try { user = await prisma.user.findFirst({ where: { OR: [{ email: identifier.toLowerCase() }, { ownerId: identifier }, { staffId: identifier.toUpperCase() }], role: portal === "owner" ? "OWNER" : portal === "manager" ? { in: ["OWNER", "MANAGER"] } : portal === "kitchen" ? "STAFF" : { in: ["STAFF", "MANAGER"] }, active: true } }); }
        catch {
          return null;
        }
        if (user && (!accountCanUsePortal(user, portal) || user.passwordChangeRequired)) return null;
        const passwordResult = user ? await verifyAccountPasswordAttempt(user.id, password, portal === "kitchen" ? 12 : 8) : { status: "INVALID" as const };
        if (!user || passwordResult.status !== "VALID") {
          if (user) await prisma.auditLog.create({ data: { propertyId: user.propertyId, userId: user.id, module: "Authentication", action: "LOGIN_FAILED", status: "Failed", description: `${portal === "owner" ? "Owner" : portal === "manager" ? "Manager" : portal === "kitchen" ? "Kitchen station" : "POS centre"} login attempt failed` } });
          return null;
        }
        await prisma.auditLog.create({ data: { propertyId: user.propertyId, userId: user.id, module: "Authentication", action: "LOGIN", status: "Success", description: `${portal === "owner" ? "Owner" : portal === "manager" ? "Manager" : portal === "kitchen" ? "Kitchen station" : "POS centre"} signed in` } });
        return { id: user.id, email: user.email, name: user.name, passwordVersion: user.passwordVersion };
      },
    }),
  ],
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== "google") return true;
      const email = profile?.email?.toLowerCase();
      if (!email || profile?.email_verified !== true) return false;
      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing?.active && existing.role === "OWNER" && !existing.passwordChangeRequired) {
        await prisma.auditLog.create({ data: { propertyId: existing.propertyId, userId: existing.id, module: "Authentication", action: "GOOGLE_LOGIN", status: "Success", description: "Owner signed in with Google" } });
        return true;
      }
      const demoProvisioning = process.env.NODE_ENV !== "production" && process.env.ALLOW_DEMO_GOOGLE_OWNER_PROVISIONING === "true";
      if (!demoProvisioning || existing) return false;
      const property = await prisma.property.upsert({ where: { id: "ajaleye-demo" }, update: {}, create: { id: "ajaleye-demo", name: "Ajaleye Hotel & Suites", currency: "NGN" } });
      const user = await prisma.user.create({ data: { email, name: profile?.name ?? email, role: "OWNER", propertyId: property.id } });
      await prisma.auditLog.create({ data: { propertyId: user.propertyId, userId: user.id, module: "Authentication", action: "GOOGLE_LOGIN", status: "Success", description: "Owner signed in with Google" } });
      return true;
    },
    async jwt({ token, user, account }) {
      // Resolve a new login once. Never recreate a revoked session from its email.
      if (user && account) {
        if (account.provider === "credentials") {
          token.userId = user.id;
          token.passwordVersion = (user as { passwordVersion?: number }).passwordVersion;
        } else {
          const issued = token.email ? await prisma.user.findUnique({ where: { email: token.email.toLowerCase() } }) : null;
          token.userId = issued?.id;
          token.passwordVersion = issued?.passwordVersion;
        }
      }
      if (typeof token.userId === "string") {
        try {
          const current = await prisma.user.findUnique({ where: { id: token.userId }, select: { active: true, passwordChangeRequired: true, passwordVersion: true } });
          if (!current?.active || current.passwordChangeRequired || current.passwordVersion !== (token.passwordVersion ?? 0)) token.userId = undefined;
        } catch { token.userId = undefined; }
      }
      return token;
    },
    session({ session, token }) { if (session.user) (session.user as typeof session.user & { id: string }).id = typeof token.userId === "string" ? token.userId : ""; return session; },
  },
});
