import type { Prisma } from "@prisma/client";

export async function stationSubmittedOrder(tx: Prisma.TransactionClient, propertyId: string, orderId: string, stationUserId: string) {
  return Boolean(await tx.auditLog.findFirst({
    where: {
      propertyId, entityType: "Order", entityId: orderId, action: "CREATE_ORDER", userId: stationUserId,
      after: { path: ["stationSubmitted"], equals: true },
    },
    select: { id: true },
  }));
}

export async function claimStationOrder(tx: Prisma.TransactionClient, orderId: string, stationUserId: string, employeeId: string) {
  if ((await tx.order.updateMany({
    where: { id: orderId, staffId: stationUserId, currentServiceEmployeeId: null },
    data: { currentServiceEmployeeId: employeeId },
  })).count !== 1) throw Error("The order was assigned to another employee. Refresh and try again.");
}
