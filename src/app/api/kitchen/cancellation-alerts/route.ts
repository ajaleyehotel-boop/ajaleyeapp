import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { getKitchenContext } from "@/lib/kitchen-access";
import { prisma } from "@/lib/prisma";

const headers = { "Cache-Control": "no-store" };
const acknowledgement = "ACKNOWLEDGE_KITCHEN_CANCELLATION";

function cancellations(propertyId: string): Prisma.AuditLogWhereInput {
  return {
    propertyId,
    entityType: "Order",
    action: { in: ["CANCEL_ORDER", "CANCEL_FOOD_ITEM"] },
    status: "Success",
    after: { path: ["notifyKitchen"], equals: true },
  };
}

function failure(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers });
}

export async function GET() {
  try {
    const context = await getKitchenContext();
    if (!context) return failure(403, "Sign in at the Kitchen Station first.");
    const { id: stationId, propertyId } = context.station;
    const acknowledged = await prisma.auditLog.findMany({
      where: { propertyId, userId: stationId, action: acknowledgement, entityType: "OrderCancellation" },
      select: { entityId: true },
    });
    const alerts = await prisma.auditLog.findMany({
      where: { ...cancellations(propertyId), id: { notIn: acknowledged.flatMap(row => row.entityId ?? []) } },
      select: { id: true, action: true, after: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 50,
    });
    return NextResponse.json({ alerts: alerts.map(row => ({
      id: row.id,
      reference: (row.after as { orderReference?: string } | null)?.orderReference ?? "Order",
      wholeOrder: row.action === "CANCEL_ORDER",
    })) }, { headers });
  } catch {
    return failure(503, "Cancellation alerts are temporarily unavailable.");
  }
}

export async function POST(request: Request) {
  try {
    const context = await getKitchenContext();
    if (!context) return failure(403, "Sign in at the Kitchen Station first.");
    const { id: stationId, propertyId } = context.station;
    const body = await request.json().catch(() => null);
    const id: unknown = body?.id;
    if (typeof id !== "string" || !id || id.length > 100) return failure(400, "Choose a cancellation alert.");
    const alert = await prisma.auditLog.findFirst({
      where: { ...cancellations(propertyId), id },
      select: { id: true },
    });
    if (!alert) return failure(404, "Cancellation alert unavailable.");
    const acknowledgementId = `kitchen-cancellation:${stationId}:${alert.id}`;
    await prisma.auditLog.upsert({
      where: { id: acknowledgementId },
      update: {},
      create: {
        id: acknowledgementId, propertyId, userId: stationId, module: "Kitchen Station",
        action: acknowledgement, status: "Success", entityType: "OrderCancellation",
        entityId: alert.id, description: "Kitchen acknowledged the cancellation alert.",
      },
    });
    return NextResponse.json({ ok: true }, { headers });
  } catch {
    return failure(503, "The acknowledgement could not be saved. Try again.");
  }
}
