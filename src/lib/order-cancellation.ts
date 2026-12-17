import type { Prisma } from "@prisma/client";
import { emitOperationalEvents, operationalAudience } from "@/lib/operational-events";
import { applyCorrection, correctionOrderInclude, prepareCorrection } from "@/lib/order-corrections";

export const cancellationNeedsVerification = "Kitchen preparation has started. Verify your Staff ID and PIN to request cancellation.";

export const cancellationReasonRequired = "Enter a cancellation reason for manager review.";

export const cancellationOrderInclude = {
  items: { where: { destination: "KITCHEN", quantity: { gt: 0 } }, select: { id: true } },
  productionTickets: { select: { department: true, status: true } },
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
  orderId: string; propertyId: string; userId: string; eventId: string; reason?: string;
  operationHash: string; attribution: Prisma.InputJsonObject; verified: boolean; kitchen?: boolean; itemId?: string;
}) {
  const { orderId, propertyId, userId, eventId, operationHash, attribution, verified, kitchen, itemId } = input;
  const reason = input.reason?.trim() || "Customer requested cancellation";
  const prior = await tx.auditLog.findUnique({ where: { id: eventId } });
  if (prior) {
    const saved = prior.after as Record<string, unknown> | null;
    if (prior.userId !== userId || prior.propertyId !== propertyId || saved?.operationHash !== operationHash) {
      throw new Error("IDEMPOTENCY_KEY_REUSED");
    }
    return { ok: true, cancelled: prior.action === "CANCEL_ORDER", itemCancelled: prior.action === "CANCEL_FOOD_ITEM",
      ...(prior.action === "REQUEST_ORDER_EDIT" ? { correctionId: prior.id } : {}), duplicate: true };
  }
  const order = await tx.order.findFirst({
    where: {
      id: orderId, outlet: { propertyId }, serviceType: { notIn: ["LODGING", "CAR_WASH"] },
      ...(kitchen ? {
        items: { some: { destination: "KITCHEN", quantity: { gt: 0 } } },
        productionTickets: { some: { propertyId, department: "KITCHEN" } },
      } : {}),
    },
    include: cancellationOrderInclude,
  });
  if (!order) throw new Error("Order unavailable");
  if (["DRAFT", "VOIDED", "CANCELLED"].includes(order.status)) throw new Error("Order is closed");
  const hasFood = Boolean(order.items?.length) || kitchen === true;
  const preparing = hasFood && (order.productionTickets.some(ticket =>
    ticket.department === "KITCHEN" && ["PREPARING", "READY", "COLLECTED"].includes(ticket.status))
    || Boolean(await tx.productionEvent.findFirst({
      where: { propertyId, orderId, department: "KITCHEN", type: { in: ["PREPARING", "PREPARED", "READY", "ISSUED", "COLLECTED"] } },
      select: { id: true },
    })));
  if (preparing && !input.reason?.trim()) throw new Error(cancellationReasonRequired);
  if (preparing && !verified) throw new Error(cancellationNeedsVerification);
  if (itemId) {
    const snapshot = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: correctionOrderInclude });
    if (!snapshot.items.some(item => item.id === itemId && item.destination === "KITCHEN")) {
      throw new Error("Choose a food item on this order.");
    }
    if (snapshot.items.length > 1) {
      const foodServed = order.productionTickets.some(ticket => ticket.department === "KITCHEN" && ticket.status === "COLLECTED")
        || await tx.productionEvent.findFirst({ where: { propertyId, orderId, orderItemId: itemId, type: "ISSUED" }, select: { id: true } });
      const correction = await prepareCorrection(tx, snapshot, propertyId, {
        itemId, quantity: 0, updatedAt: snapshot.updatedAt.toISOString(),
      });
      const review = preparing || correction.protectedRecord || Boolean(foodServed);
      if (review) {
        const duplicate = await tx.auditLog.findFirst({ where: {
          propertyId, entityType: "Order", entityId: orderId, action: "REQUEST_ORDER_EDIT", status: "Pending",
          AND: [
            { after: { path: ["correction", "change", "itemId"], equals: itemId } },
            { after: { path: ["correction", "change", "quantity"], equals: 0 } },
          ],
        }, select: { id: true } });
        if (duplicate) return { ok: true, cancelled: false, correctionId: duplicate.id, duplicate: true };
      } else await applyCorrection(tx, snapshot, correction);
      await tx.auditLog.create({ data: {
        id: eventId, propertyId, userId, module: kitchen ? "Kitchen Station" : "Staff Orders",
        action: review ? "REQUEST_ORDER_EDIT" : "CANCEL_FOOD_ITEM", status: review ? "Pending" : "Success",
        entityType: "Order", entityId: orderId, description: `${review ? "Requested cancellation of" : "Cancelled"} ${correction.before.item}: ${reason}`,
        before: correction.before, after: { ...attribution, operationHash, reason, correction, foodCancellation: true,
          orderReference: order.reference, notifyKitchen: !review && !kitchen },
      } });
      await emitOperationalEvents(tx, operationalAudience(propertyId, "Order", orderId,
        review ? "ORDER_CORRECTION_REQUESTED" : "ORDER_ITEMS_CANCELLED", 0, { staffBroadcast: true }));
      return { ok: true, cancelled: false, itemCancelled: !review, ...(review ? { correctionId: eventId } : {}) };
    }
  }
  const { canCancel } = await orderCancellationState(tx, order, propertyId);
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
    after: { ...attribution, operationHash, reason, orderReference: order.reference, notifyKitchen: canCancel && hasFood && !kitchen },
  } });
  await emitOperationalEvents(tx, operationalAudience(propertyId, "Order", orderId,
    canCancel ? "ORDER_CANCELLED" : "ORDER_CANCELLATION_REQUESTED", 0, { staffBroadcast: true }));
  return { ok: true, cancelled: canCancel };
}
