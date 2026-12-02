import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { accountPortal } from "@/lib/account-password-policy";
import { findPasswordAccount, passwordTokenHash } from "@/lib/account-password";
import { sendAccountRecoveryEmail, staffPinEmailIsConfigured } from "@/lib/staff-pin-email";
import { passwordResponseHeaders as headers, readPasswordRequest } from "@/lib/password-request";

const schema = z.object({ identifier: z.string().trim().min(2).max(180), portal: accountPortal });
const message = "If an active account matches, a reset link will be sent to its registered recovery email. Shared stations use the recovery email set by the owner, or the hotel owner's email.";
export async function POST(request: Request) {
  try {
    const parsed = schema.safeParse(await readPasswordRequest(request));
    if (!parsed.success) return NextResponse.json({ error: "Enter your email or station ID." }, { status: 400, headers });
    if (!staffPinEmailIsConfigured()) return NextResponse.json({ error: "Email recovery is not configured yet. Use your temporary/current password to change it, or contact the hotel owner." }, { status: 503, headers });
    const user = await findPasswordAccount(parsed.data.identifier, parsed.data.portal);
    if (!user) return NextResponse.json({ message }, { status: 202, headers });
    const token = randomBytes(32).toString("base64url");
    const row = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;
      const minute = new Date(Date.now() - 60_000), hour = new Date(Date.now() - 3_600_000);
      const recent = await tx.accountPasswordResetToken.count({ where: { userId: user.id, createdAt: { gte: minute } } });
      const hourly = await tx.accountPasswordResetToken.count({ where: { userId: user.id, createdAt: { gte: hour } } });
      if (recent >= 1 || hourly >= 3) return null;
      return tx.accountPasswordResetToken.create({ data: { userId: user.id, tokenHash: passwordTokenHash(token), passwordVersion: user.passwordVersion, expiresAt: new Date(Date.now() + 15 * 60_000) } });
    });
    if (row) {
      try {
        const shared = user.permissions.some(p => ["pos.login", "kitchen.station"].includes(p));
        const recipient = shared ? user.accountRecoveryEmail ?? (await prisma.user.findFirst({ where: { propertyId: user.propertyId, role: "OWNER", active: true }, orderBy: { createdAt: "asc" }, select: { email: true } }))?.email : user.email;
        if (!recipient) throw new Error("NO_RECIPIENT");
        await sendAccountRecoveryEmail(recipient, token);
        await prisma.accountPasswordResetToken.update({ where: { id: row.id }, data: { deliveryStatus: "SENT" } });
      } catch { await prisma.accountPasswordResetToken.update({ where: { id: row.id }, data: { deliveryStatus: "FAILED", revokedAt: new Date() } }); }
    }
    return NextResponse.json({ message }, { status: 202, headers });
  } catch { return NextResponse.json({ error: "The recovery request could not be processed. Please try again." }, { status: 400, headers }); }
}
