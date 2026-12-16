import { NextResponse } from "next/server";
import { z } from "zod";
import { getKitchenContext } from "@/lib/kitchen-access";
import { issueKitchenVerification } from "@/lib/kitchen-verification";
import { prisma } from "@/lib/prisma";
import { fourDigitPin } from "@/lib/staff-pin";
import { verifyStaffPinAttempt } from "@/lib/staff-pin-attempt";

const schema = z.object({
  staffId: z.string().trim().min(1).max(80),
  pin: z.string().regex(fourDigitPin),
  deviceId: z.string().min(1).max(80),
});
const headers = { "Cache-Control": "private, no-store" };
const genericError = "Staff ID or PIN is incorrect or temporarily unavailable.";

export async function POST(request: Request) {
  let context;
  try { context = await getKitchenContext(); }
  catch {
    return NextResponse.json({ error: "The Kitchen Station couldn’t verify its session. Try again in a moment." }, { status: 503, headers });
  }
  if (!context) return NextResponse.json({ error: "The Kitchen Station session has ended.", code: "KITCHEN_SESSION_REQUIRED" }, { status: 403, headers });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter your Staff ID and four-digit PIN." }, { status: 400, headers });

  const employee = await prisma.user.findFirst({
    where: {
      staffId: parsed.data.staffId.toUpperCase(),
      propertyId: context.station.propertyId,
      active: true,
      role: { in: ["STAFF", "MANAGER"] },
      OR: [{ permissions: { has: "kitchen.record_production" } }, { permissions: { has: "*" } }],
      NOT: { permissions: { hasSome: ["pos.login", "kitchen.station"] } },
      outlets: { some: { outletId: context.outlet.id, outlet: { propertyId: context.station.propertyId } } },
    },
    select: {
      id: true,
      name: true,
      staffId: true,
    },
  });

  if (!employee) return NextResponse.json({ error: genericError }, { status: 403, headers });
  const pinResult = await verifyStaffPinAttempt(employee.id, parsed.data.pin);
  if (pinResult.status !== "VALID") {
    return NextResponse.json({ error: genericError }, { status: pinResult.status === "LOCKED" ? 429 : 403, headers });
  }
  const token = await issueKitchenVerification({
    employeeId: employee.id,
    stationAccountId: context.station.id,
    propertyId: context.station.propertyId,
    deviceId: parsed.data.deviceId,
    pinVersion: pinResult.pinVersion,
  });
  return NextResponse.json({
    token,
    expiresAt: Date.now() + 5 * 60_000,
    employee: { id: employee.id, name: employee.name, staffId: employee.staffId },
  }, { headers });
}
