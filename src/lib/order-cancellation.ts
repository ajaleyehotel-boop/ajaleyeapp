import type { Prisma } from "@prisma/client";
import { emitOperationalEvents, operationalAudience } from "@/lib/operational-events";

export const cancellationNeedsVerification = "Service has already been recorded. Verify staff to request cancellation.";

export const cancellationOrderInclude = {
  productionTickets: { select: { status: true } },
  debt: { select: { orderId: true } },
  _count: { select: { payments: true, refunds: true } },
} satisfies Prisma.OrderInclude;

type CancellationOrder = Prisma.OrderGetPayload<{ include: typeof cancellationOrderInclude }>;

export async function orderCancellationState(tx: Prisma.TransactionClient, order: CancellationOrder, propertyId: string) {
  const service = await tx.auditLog.findFirst({
    where: { propertyId, entityType: "Order", entityId: order.id, status: "Success",
      action: { in: ["MARK_SERVED", "DRINK_READY", "SERVE_DRINK", "SERVE_ALL_DRINKS"] } },
    select: { id: true },
  });
  const served = Boolean(service || order.productionTickets.some(ticket => ticket.status === "COLLECTED"));
  const production = await tx.productionEvent.findFirst({
    where: { propertyId, orderId: order.id, type: { not: "ACCEPTED" } }, select: { id: true },
  });
  const canApprove = ["OPEN", "SENT_TO_KITCHEN", "READY"].includes(order.status)
    && !served && !order.debt && !order._count.payments && !order._count.refunds;
  const canCancel = canApprove && !production
    && order.productionTickets.every(ticket => ticket.status === "NEW" || ticket.status === "ACCEPTED");
  return { canCancel, canApprove, served };
}

export async function recordOrderCancellation(tx: Prisma.TransactionClient, input: {
  orderId: string; propertyId: string; userId: string; eventId: string; reason: string;
  operationHash: string; attribution: Prisma.InputJsonObject; verified: boolean; kitchen?: boolean;
}) {
  const { orderId, propertyId, userId, eventId, reason, operationHash, attribution, verified, kitchen } = input;
  const prior = await tx.auditLog.findUnique({ where: { id: eventId } });
  if (prior) {
    const saved = prior.after as Record<string, unknown> | null;
    if (prior.userId !== userId || prior.propertyId !== propertyId || saved?.operationHash !== operationHash) {
      throw new Error("IDEMPOTENCY_KEY_REUSED");
    }
    return { ok: true, cancelled: prior.action === "CANCEL_ORDER", duplicate: true };
  }
  const order = await tx.order.findFirst({
    where: {
      id: orderId, outlet: { propertyId }, serviceType: { notIn: ["LODGING", "CAR_WASH"] },
      ...(kitchen ? {
        items: { some: { destination: "KITCHEN" } },
        productionTickets: { some: { propertyId, department: "KITCHEN" } },
      } : {}),
    },
    include: cancellationOrderInclude,
  });
  if (!order) throw new Error("Order unavailable");
  if (["DRAFT", "VOIDED", "CANCELLED"].includes(order.status)) throw new Error("Order is closed");
  const { canCancel, served } = await orderCancellationState(tx, order, propertyId);
  if (served && !verified) throw new Error(cancellationNeedsVerification);
  if (canCancel) {
    await tx.order.update({ where: { id: orderId }, data: { status: "CANCELLED" } });
    await tx.auditLog.updateMany({
      where: { propertyId, entityType: "Order", entityId: orderId, action: "REQUEST_CANCELLATION", status: "Pending" },
      data: { status: "Approved" },
    });
  } else if (await tx.auditLog.findFirst({ where: {
    propertyId, entityType: "Order", entityId: orderId, action: "REQUEST_CANCELLATION", status: "Pending",
  }, select: { id: true } })) {
    return { ok: true, cancelled: false, duplicate: true };
  } else {
    await tx.notification.create({ data: {
      propertyId, outletId: order.outletId, type: "APPROVAL", title: `Cancellation requested for ${order.reference}`,
      body: reason, entityType: "OrderException", entityId: orderId,
    } });
  }
  await tx.auditLog.create({ data: {
    id: eventId, propertyId, userId, module: kitchen ? "Kitchen Station" : "Staff Orders",
    action: canCancel ? "CANCEL_ORDER" : "REQUEST_CANCELLATION", status: canCancel ? "Success" : "Pending",
    entityType: "Order", entityId: orderId, description: reason,
    after: { ...attribution, operationHash, reason, orderReference: order.reference },
  } });
  await emitOperationalEvents(tx, operationalAudience(propertyId, "Order", orderId,
    canCancel ? "ORDER_CANCELLED" : "ORDER_CANCELLATION_REQUESTED", 0, { staffBroadcast: true }));
  return { ok: true, cancelled: canCancel };
}
