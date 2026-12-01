import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { compare } from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const credentialsSchema = z.object({ identifier: z.string().trim().min(3), password: z.string().min(8), portal: z.enum(["owner", "manager", "staff"]).default("owner") });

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
        const localEmail = process.env.LOCAL_OWNER_EMAIL?.toLowerCase();
        const localHash = process.env.LOCAL_OWNER_PASSWORD_HASH_BASE64 ? Buffer.from(process.env.LOCAL_OWNER_PASSWORD_HASH_BASE64, "base64").toString("utf8") : process.env.LOCAL_OWNER_PASSWORD_HASH;
        if ((portal === "owner" || portal === "manager") && localEmail && localHash && identifier.toLowerCase() === localEmail && await compare(password, localHash)) return { id: "local-owner", email: localEmail, name: "Ajaleye Owner" };
        let user;
        try { user = await prisma.user.findFirst({ where: { OR: [{ email: identifier.toLowerCase() }, { ownerId: identifier }, { staffId: identifier }], role: portal === "owner" ? "OWNER" : portal === "manager" ? { in: ["OWNER", "MANAGER"] } : { in: ["STAFF", "MANAGER"] }, active: true } }); }
        catch {
          return null;
        }
        if (portal === "staff" && user) {
          const sharedCentre = user.permissions.includes("pos.login") && ["RCP-01", "IBR-01", "LNG-01"].includes(user.staffId ?? "");
          const individualOperator = user.permissions.some(permission => ["kitchen.record_production", "bar.serve", "lounge.serve"].includes(permission));
          if (!sharedCentre && !individualOperator) return null;
        }
        if (!user?.passwordHash || user.lockedUntil && user.lockedUntil > new Date() || !await compare(password, user.passwordHash)) {
          if (user) { const failures = user.failedLogins + 1; await prisma.user.update({ where: { id: user.id }, data: { failedLogins: failures, lockedUntil: failures >= 5 ? new Date(Date.now() + 15 * 60_000) : null } }); await prisma.auditLog.create({ data: { propertyId: user.propertyId, userId: user.id, module: "Authentication", action: "LOGIN_FAILED", status: "Failed", description: `${portal === "owner" ? "Owner" : portal === "manager" ? "Manager" : "POS centre"} login attempt failed` } }); }
          return null;
        }
        await prisma.$transaction([prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } }), prisma.auditLog.create({ data: { propertyId: user.propertyId, userId: user.id, module: "Authentication", action: "LOGIN", status: "Success", description: `${portal === "owner" ? "Owner" : portal === "manager" ? "Manager" : "Staff"} signed in` } })]);
        return { id: user.id, email: user.email, name: user.name };
      },
    }),
  ],
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== "google") return true;
      const email = profile?.email?.toLowerCase();
      if (!email || profile?.email_verified !== true) return false;
      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing?.active && existing.role === "OWNER") {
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
    async jwt({ token,user,account }) { if(user&&account?.provider==="credentials")token.userId=user.id; if (!token.userId&&token.email) { try { const user = await prisma.user.findUnique({ where: { email: token.email.toLowerCase() } }); if (user) token.userId = user.id; } catch { if (token.email.toLowerCase() === process.env.LOCAL_OWNER_EMAIL?.toLowerCase()) token.userId = "local-owner"; } } return token; },
    session({ session, token }) { if (session.user) (session.user as typeof session.user & { id: string }).id = String(token.userId ?? token.sub ?? ""); return session; },
  },
});
