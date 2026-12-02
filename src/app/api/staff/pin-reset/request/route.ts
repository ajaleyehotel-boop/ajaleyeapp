import { NextResponse } from "next/server";
import { z } from "zod";
import { getStaffContext } from "@/lib/staff-access";
import { prisma } from "@/lib/prisma";
import { deliverStaffPinLink, staffPinEmailUnavailable, staffPinResetMessage } from "@/lib/staff-pin-reset";
import { staffPinEmailIsConfigured } from "@/lib/staff-pin-email";

const schema = z.object({ staffId: z.string().trim().min(3).max(80) });
const headers = { "Cache-Control": "private, no-store" };
const posIds = ["RCP-01", "IBR-01", "LNG-01"];

export async function POST(request: Request) {
  const context = await getStaffContext();
  if (!context || !context.user.permissions.includes("pos.login") || !posIds.includes(context.user.staffId ?? "")) return NextResponse.json({ error: "Sign in at an authorized POS centre." }, { status: 403, headers });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter your staff ID." }, { status: 400, headers });
  if (!staffPinEmailIsConfigured()) return NextResponse.json({ error: staffPinEmailUnavailable }, { status: 503, headers });

  const now = new Date();
  const staffId = parsed.data.staffId.toUpperCase();
  const recentPosRequests = await prisma.auditLog.count({ where: { userId: context.user.id, action: "REQUEST_STAFF_PIN_RESET", createdAt: { gte: new Date(now.getTime() - 15 * 60_000) } } });
  const user = recentPosRequests < 10 ? await prisma.user.findFirst({
    where: { propertyId: context.user.propertyId, staffId, active: true, role: { in: ["STAFF", "MANAGER"] }, NOT: { permissions: { has: "pos.login" } } },
    select: { id: true, email: true, name: true },
  }) : null;

  await prisma.auditLog.create({ data: {
    propertyId: context.user.propertyId,
    userId: context.user.id,
    module: "Staff PIN",
    action: "REQUEST_STAFF_PIN_RESET",
    status: recentPosRequests >= 10 ? "Rate Limited" : "Accepted",
    entityType: user ? "User" : undefined,
    entityId: user?.id,
    description: "A staff PIN reset email was requested from a registered POS centre.",
  } });

  if (!user) return NextResponse.json({ message: staffPinResetMessage }, { status: 202, headers });
  const [minute, hour, day] = await Promise.all([
    prisma.staffPinResetToken.count({ where: { userId: user.id, requestedAt: { gte: new Date(now.getTime() - 60_000) } } }),
    prisma.staffPinResetToken.count({ where: { userId: user.id, requestedAt: { gte: new Date(now.getTime() - 60 * 60_000) } } }),
    prisma.staffPinResetToken.count({ where: { userId: user.id, requestedAt: { gte: new Date(now.getTime() - 24 * 60 * 60_000) } } }),
  ]);
  if (minute >= 1 || hour >= 3 || day >= 5) return NextResponse.json({ message: staffPinResetMessage }, { status: 202, headers });
  try {
    await deliverStaffPinLink({ propertyId: context.user.propertyId, user, requestedByPosId: context.user.id, mode: "reset" });
    return NextResponse.json({ message: staffPinResetMessage }, { status: 202, headers });
  } catch {
    return NextResponse.json({ error: "The email service could not accept this reset request. Try again shortly." }, { status: 502, headers });
  }
}
