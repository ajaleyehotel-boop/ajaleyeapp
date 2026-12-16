import "server-only";
import { createHash } from "node:crypto";
import { hash } from "bcryptjs";
import { compareAccountPassword, hashOwnerPassword } from "@/lib/account-password-hash";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { accountCanUsePortal, passwordForRole, type AccountPortal } from "@/lib/account-password-policy";
import { verifyAccountPasswordAttempt } from "@/lib/account-password-attempt";
import { stationLoginEmail, stationUsername } from "@/lib/station-login";

export const passwordTokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
export async function findPasswordAccount(identifier: string, portal: AccountPortal) {
  const station = portal === "staff" || portal === "kitchen";
  const usernameAccount = station ? await prisma.user.findUnique({ where: { email: stationLoginEmail(identifier) } }) : null;
  const user = usernameAccount ?? await prisma.user.findFirst({ where: { active: true, OR: [{ email: identifier.toLowerCase() }, { staffId: identifier.toUpperCase() }, { ownerId: identifier }] } });
  if (!user?.active) return null;
  const username = station ? stationUsername(user.email) : null;
  if (username && identifier.toLowerCase() !== username) return null;
  return user && accountCanUsePortal(user, portal) ? user : null;
}

export async function changeAccountPassword(input: { identifier: string; portal: AccountPortal; currentPassword: string; password: string }) {
  const user = await findPasswordAccount(input.identifier, input.portal);
  if (!user || input.currentPassword === input.password) return false;
  const owner = user.role === "OWNER";
  if (!passwordForRole(user.role).safeParse(input.password).success) return false;
  if ((await verifyAccountPasswordAttempt(user.id, input.currentPassword, 1)).status !== "VALID") return false;
  const passwordHash = owner ? await hashOwnerPassword(input.password) : await hash(input.password, 12);
  return prisma.$transaction(async tx => {
    const updated = await tx.user.updateMany({ where: { id: user.id, active: true, passwordVersion: user.passwordVersion, passwordHash: user.passwordHash }, data: { passwordHash, passwordChangeRequired: false, passwordVersion: { increment: 1 }, failedLogins: 0, lockedUntil: null } });
    if (updated.count !== 1) return false;
    await tx.accountPasswordResetToken.updateMany({ where: { userId: user.id, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.auditLog.create({ data: { propertyId: user.propertyId, userId: user.id, module: "Authentication", action: "CHANGE_ACCOUNT_PASSWORD", status: "Success", description: "Account password changed before sign-in; previous sessions invalidated." } });
    return true;
  });
}

export async function completeAccountPasswordReset(token: string, password: string) {
  const row = await prisma.accountPasswordResetToken.findUnique({ where: { tokenHash: passwordTokenHash(token) }, include: { user: true } });
  if (!row || row.usedAt || row.revokedAt || row.deliveryStatus !== "SENT" || row.expiresAt <= new Date() || !row.user.active || row.passwordVersion !== row.user.passwordVersion) return false;
  const owner = row.user.role === "OWNER";
  if (!passwordForRole(row.user.role).safeParse(password).success) return false;
  if (row.user.passwordHash && await compareAccountPassword(password, row.user.passwordHash)) return false;
  const passwordHash = owner ? await hashOwnerPassword(password) : await hash(password, 12);
  try {
    return await prisma.$transaction(async tx => {
      const now = new Date();
      const claimed = await tx.accountPasswordResetToken.updateMany({ where: { id: row.id, usedAt: null, revokedAt: null, expiresAt: { gt: now }, deliveryStatus: "SENT" }, data: { usedAt: now } });
      if (claimed.count !== 1) throw new Error("INVALID_RESET");
      const updated = await tx.user.updateMany({ where: { id: row.userId, active: true, passwordVersion: row.passwordVersion }, data: { passwordHash, passwordChangeRequired: false, passwordVersion: { increment: 1 }, failedLogins: 0, lockedUntil: null } });
      if (updated.count !== 1) throw new Error("INVALID_RESET");
      await tx.accountPasswordResetToken.updateMany({ where: { userId: row.userId, id: { not: row.id }, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
      await tx.auditLog.create({ data: { propertyId: row.user.propertyId, userId: row.userId, module: "Authentication", action: "RESET_ACCOUNT_PASSWORD", status: "Success", description: "Account password reset through a one-time email link; previous sessions invalidated." } });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch { return false; }
}
