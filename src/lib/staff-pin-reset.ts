import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { sendStaffPinEmail, staffPinEmailIsConfigured } from "@/lib/staff-pin-email";

export const staffPinResetMessage = "If an active staff account matches, a private reset link will be sent to its registered email.";
export const staffPinEmailUnavailable = "PIN reset email is not configured yet. Ask the owner to finish the Gmail settings in Vercel.";

export const hashStaffPinResetToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

export async function deliverStaffPinLink(input: {
  propertyId: string;
  user: { id: string; email: string; name: string };
  requestedByPosId?: string;
  mode: "set" | "reset";
}) {
  if (!staffPinEmailIsConfigured()) throw new Error("STAFF_PIN_EMAIL_NOT_CONFIGURED");
  const rawToken = randomBytes(32).toString("base64url");
  const now = new Date();
  const row = await prisma.staffPinResetToken.create({ data: {
    propertyId: input.propertyId,
    userId: input.user.id,
    requestedByPosId: input.requestedByPosId,
    tokenHash: hashStaffPinResetToken(rawToken),
    expiresAt: new Date(now.getTime() + 15 * 60_000),
  }, select: { id: true } });
  try {
    await sendStaffPinEmail({ to: input.user.email, name: input.user.name, token: rawToken, mode: input.mode });
    await prisma.$transaction([
      prisma.staffPinResetToken.update({ where: { id: row.id }, data: { deliveryStatus: "SENT", sentAt: new Date() } }),
      prisma.staffPinResetToken.updateMany({ where: { userId: input.user.id, id: { not: row.id }, usedAt: null, revokedAt: null, deliveryStatus: "SENT" }, data: { revokedAt: new Date() } }),
    ]);
    return row.id;
  } catch {
    await prisma.staffPinResetToken.updateMany({ where: { id: row.id }, data: { deliveryStatus: "FAILED", revokedAt: new Date() } }).catch(() => undefined);
    throw new Error("STAFF_PIN_EMAIL_FAILED");
  }
}
