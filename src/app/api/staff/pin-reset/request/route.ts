import { NextResponse } from "next/server";
import { z } from "zod";
import { getStaffContext } from "@/lib/staff-access";
import { getKitchenContext } from "@/lib/kitchen-access";
import { prisma } from "@/lib/prisma";
import { deliverStaffPinLink, staffPinEmailUnavailable, staffPinResetMessage } from "@/lib/staff-pin-reset";
import { staffPinEmailIsConfigured } from "@/lib/staff-pin-email";

const schema = z.object({ staffId: z.string().trim().min(2).max(80) });
const headers = { "Cache-Control": "private, no-store" };
const posIds = ["RCP-01", "IBR-01", "LNG-01"];
const resetRequestAction = "REQUEST_STAFF_PIN_RESET";
const resetRequestLock = "ajaleye:staff-pin-reset-request";

export async function POST(request: Request) {
  const posContext = await getStaffContext();
  const authorizedPos = posContext?.user.permissions.includes("pos.login") && posIds.includes(posContext.user.staffId ?? "") ? posContext : null;
  const kitchenContext = authorizedPos ? null : await getKitchenContext();
  if (!authorizedPos && !kitchenContext) return NextResponse.json({ error: "Sign in at an authorized POS or Kitchen Station." }, { status: 403, headers });
  const requester = authorizedPos
    ? { id: authorizedPos.user.id, propertyId: authorizedPos.user.propertyId, source: "POS centre" as const, outletId: null }
    : { id: kitchenContext!.station.id, propertyId: kitchenContext!.station.propertyId, source: "Kitchen Station" as const, outletId: kitchenContext!.outlet.id };
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter your staff ID." }, { status: 400, headers });
  if (!staffPinEmailIsConfigured()) return NextResponse.json({ error: staffPinEmailUnavailable }, { status: 503, headers });

  const now = new Date();
  const staffId = parsed.data.staffId.toUpperCase();
  const user = await prisma.$transaction(async transaction => {
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${resetRequestLock}))`;
    const recentRequests = await transaction.auditLog.count({ where: { userId: requester.id, action: resetRequestAction, createdAt: { gte: new Date(now.getTime() - 15 * 60_000) } } });
    const employee = recentRequests < 10 ? await transaction.user.findFirst({
      where: {
        propertyId: requester.propertyId,
        staffId,
        active: true,
        role: { in: ["STAFF", "MANAGER"] },
        NOT: { permissions: { hasSome: ["pos.login", "kitchen.station"] } },
        ...(requester.outletId ? { OR: [{ permissions: { has: "kitchen.record_production" } }, { permissions: { has: "*" } }], outlets: { some: { outletId: requester.outletId } } } : {}),
      },
      select: { id: true, email: true, name: true },
    }) : null;
    let targetLimited = false;
    if (employee) {
      const target = { action: resetRequestAction, status: "Accepted", entityType: "User", entityId: employee.id };
      const [minute, hour, day] = await Promise.all([
        transaction.auditLog.count({ where: { ...target, createdAt: { gte: new Date(now.getTime() - 60_000) } } }),
        transaction.auditLog.count({ where: { ...target, createdAt: { gte: new Date(now.getTime() - 60 * 60_000) } } }),
        transaction.auditLog.count({ where: { ...target, createdAt: { gte: new Date(now.getTime() - 24 * 60 * 60_000) } } }),
      ]);
      targetLimited = minute >= 1 || hour >= 3 || day >= 5;
    }
    const accepted = recentRequests < 10 && !!employee && !targetLimited;
    await transaction.auditLog.create({ data: {
      propertyId: requester.propertyId,
      userId: requester.id,
      module: "Staff PIN",
      action: resetRequestAction,
      status: recentRequests >= 10 || targetLimited ? "Rate Limited" : "Accepted",
      entityType: employee ? "User" : undefined,
      entityId: employee?.id,
      description: `A staff PIN reset email was requested from an authorized ${requester.source}.`,
    } });
    return accepted ? employee : null;
  });

  if (!user) return NextResponse.json({ message: staffPinResetMessage }, { status: 202, headers });
  try {
    await deliverStaffPinLink({ propertyId: requester.propertyId, user, requestedByPosId: requester.id, mode: "reset" });
    return NextResponse.json({ message: staffPinResetMessage }, { status: 202, headers });
  } catch {
    return NextResponse.json({ message: staffPinResetMessage }, { status: 202, headers });
  }
}
