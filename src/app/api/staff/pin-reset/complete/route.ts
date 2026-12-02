import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { fourDigitPin, hashStaffTransactionPin } from "@/lib/staff-pin";
import { hashStaffPinResetToken } from "@/lib/staff-pin-reset";

const schema = z.object({ token: z.string().min(32).max(256), pin: z.string().regex(fourDigitPin), confirmPin: z.string().regex(fourDigitPin) }).refine(value => value.pin === value.confirmPin, { path: ["confirmPin"], message: "PINs do not match." });
const headers = { "Cache-Control": "private, no-store" };
const invalid = () => NextResponse.json({ error: "This reset link is invalid or expired." }, { status: 400, headers });

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message === "PINs do not match." ? "The PINs do not match." : "Enter the same four-digit PIN twice." }, { status: 400, headers });
  const now = new Date();
  const token = await prisma.staffPinResetToken.findUnique({
    where: { tokenHash: hashStaffPinResetToken(parsed.data.token) },
    include: { user: { select: { id: true, propertyId: true, active: true, role: true, permissions: true } } },
  });
  if (!token || token.usedAt || token.revokedAt || token.expiresAt <= now || token.deliveryStatus !== "SENT" || !token.user.active || token.user.role === "OWNER" || token.user.propertyId !== token.propertyId || token.user.permissions.some(permission => ["pos.login", "kitchen.station"].includes(permission))) return invalid();
  const pinHash = await hashStaffTransactionPin(token.user.id, parsed.data.pin);
  try {
    await prisma.$transaction(async transaction => {
      const claimed = await transaction.staffPinResetToken.updateMany({ where: { id: token.id, usedAt: null, revokedAt: null, expiresAt: { gt: now }, deliveryStatus: "SENT" }, data: { usedAt: now } });
      if (claimed.count !== 1) throw new Error("INVALID_RESET");
      const updated = await transaction.user.updateMany({ where: { id: token.user.id, propertyId: token.propertyId, active: true, role: { in: ["STAFF", "MANAGER"] }, NOT: { permissions: { hasSome: ["pos.login", "kitchen.station"] } } }, data: { transactionPinHash: pinHash, pinFailedAttempts: 0, pinLockedUntil: null, pinUpdatedAt: now, transactionPinVersion: { increment: 1 } } });
      if (updated.count !== 1) throw new Error("INVALID_RESET");
      await transaction.staffPinResetToken.updateMany({ where: { userId: token.user.id, id: { not: token.id }, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
      await transaction.auditLog.create({ data: { propertyId: token.propertyId, userId: token.user.id, module: "Staff PIN", action: "RESET_STAFF_PIN", status: "Success", entityType: "User", entityId: token.user.id, description: "Staff transaction PIN was replaced through a verified email link.", after: { resetTokenId: token.id, actionProofsInvalidated: true } } });
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ message: "Your four-digit staff PIN has been saved. Return to the appropriate hotel POS or Kitchen Station and use it only when a protected action asks for it." }, { headers });
  } catch {
    return invalid();
  }
}
