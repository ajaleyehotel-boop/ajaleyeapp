import { NextResponse } from "next/server";
import { getStaffContext } from "@/lib/staff-access";
import { posOrderVisibility } from "@/lib/staff-order-view";
import { terminalRules } from "@/lib/staff-service-rules";
import { prisma } from "@/lib/prisma";

const headers = { "Cache-Control": "private, no-store" };

export async function GET() {
  const context = await getStaffContext();
  const station = terminalRules[context?.user.staffId as keyof typeof terminalRules];
  if (!context?.user.permissions.includes("pos.login") || !context.allowed.includes("orders") || !station) {
    return NextResponse.json({ error: "Sign in at a staff station." }, { status: 403, headers });
  }

  const { id, propertyId } = context.user;
  const created = await prisma.auditLog.findMany({
    where: { propertyId, action: "CREATE_ORDER", entityType: "Order", after: { path: ["posAccountId"], equals: id } },
    select: { entityId: true }, orderBy: { createdAt: "desc" }, take: 150,
  });
  const tickets = await prisma.productionTicket.findMany({
    where: {
      propertyId, department: "KITCHEN",
      OR: [
        { status: "READY" },
        { status: "COLLECTED", order: { is: { serviceType: { not: "ROOM_SERVICE" } } } },
      ],
      order: { is: {
        ...posOrderVisibility(propertyId, station.point, created.flatMap(row => row.entityId ? [row.entityId] : [])),
        status: { notIn: ["CANCELLED", "VOIDED", "DRAFT"] },
      } },
    },
    select: { orderId: true },
  });
  const candidates = tickets.flatMap(ticket => ticket.orderId ? [ticket.orderId] : []);
  if (!candidates.length) return NextResponse.json({ ready: 0 }, { headers });

  const served = await prisma.auditLog.findMany({
    where: { propertyId, entityType: "Order", entityId: { in: candidates }, action: "MARK_SERVED", status: "Success" },
    select: { entityId: true },
  });
  const servedIds = new Set(served.map(event => event.entityId));
  return NextResponse.json({ ready: candidates.filter(orderId => !servedIds.has(orderId)).length }, { headers });
}
