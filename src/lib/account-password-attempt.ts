import "server-only";
import { Prisma } from "@prisma/client";
import { compareAccountPassword } from "@/lib/account-password-hash";
import { prisma } from "@/lib/prisma";

type PasswordAttemptResult = { status: "VALID"; passwordVersion: number } | { status: "INVALID" | "LOCKED" };

/** Serialize password attempts for one shared account so parallel failures cannot evade lockout. */
export async function verifyAccountPasswordAttempt(userId: string, password: string, minimumLength = 8, { recordLogin = true } = {}): Promise<PasswordAttemptResult> {
  return prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw<Array<{ passwordHash: string | null; passwordVersion: number; failedLogins: number; lockedUntil: Date | null; active: boolean }>>(Prisma.sql`
      SELECT "passwordHash", "passwordVersion", "failedLogins", "lockedUntil", active
      FROM "User"
      WHERE id = ${userId}
      FOR UPDATE
    `);
    const row = rows[0];
    if (!row?.active) return { status: "INVALID" };
    const now = new Date();
    if (row.lockedUntil && row.lockedUntil > now) return { status: "LOCKED" };
    const valid = password.length >= minimumLength && !!row.passwordHash && await compareAccountPassword(password, row.passwordHash);
    if (!valid) {
      const failures = (row.lockedUntil && row.lockedUntil <= now ? 0 : row.failedLogins) + 1;
      const locked = failures >= 5;
      await tx.user.update({ where: { id: userId }, data: { failedLogins: failures, lockedUntil: locked ? new Date(Date.now() + 15 * 60_000) : null } });
      return { status: locked ? "LOCKED" : "INVALID" };
    }
    await tx.user.update({ where: { id: userId }, data: { failedLogins: 0, lockedUntil: null, ...(recordLogin ? { lastLoginAt: now } : {}) } });
    return { status: "VALID", passwordVersion: row.passwordVersion };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}
