import "server-only";
import { prisma } from "@/lib/prisma";
import { verifyStaffTransactionPin } from "@/lib/staff-pin";

export type StaffPinAttempt =
  | { status: "VALID"; pinVersion: number }
  | { status: "INVALID" | "LOCKED" };

export async function verifyStaffPinAttempt(userId: string, pin: string): Promise<StaffPinAttempt> {
  return prisma.$transaction(async transaction => {
    await transaction.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    const user = await transaction.user.findUnique({
      where: { id: userId },
      select: { transactionPinHash: true, transactionPinVersion: true, pinFailedAttempts: true, pinLockedUntil: true },
    });
    const checkedAt = new Date();
    if (!user?.transactionPinHash) return { status: "INVALID" as const };
    if (user.pinLockedUntil && user.pinLockedUntil > checkedAt) return { status: "LOCKED" as const };
    if (!await verifyStaffTransactionPin(userId, pin, user.transactionPinHash)) {
      const failures = (user.pinLockedUntil && user.pinLockedUntil <= checkedAt ? 0 : user.pinFailedAttempts) + 1;
      await transaction.user.update({
        where: { id: userId },
        data: { pinFailedAttempts: failures, pinLockedUntil: failures >= 5 ? new Date(checkedAt.getTime() + 15 * 60_000) : null },
      });
      return { status: "INVALID" as const };
    }
    await transaction.user.update({ where: { id: userId }, data: { pinFailedAttempts: 0, pinLockedUntil: null } });
    return { status: "VALID" as const, pinVersion: user.transactionPinVersion };
  });
}
