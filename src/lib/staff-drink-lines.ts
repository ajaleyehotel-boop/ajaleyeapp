import type { Prisma } from "@prisma/client";
import { isMoneyReceived, orderBalance } from "@/lib/accounting";

export const drinkLineActions = ["SERVE_DRINK", "CANCEL_DRINK", "SERVE_ALL_DRINKS", "CANCEL_ALL_DRINKS"] as const;
const drinkDestinations = ["INDOOR_BAR", "LOUNGE"];

type DrinkOrder = Prisma.OrderGetPayload<{ include: { items: { include: { product: { select: { name: true } } } }; productionTickets: { select: { department: true; status: true } } } }>;

export async function recordDrinkLines(tx: Prisma.TransactionClient, order: DrinkOrder, input: {
  action: typeof drinkLineActions[number]; itemId?: string; propertyId: string; employeeId: string;
}) {
  const { action, itemId, propertyId, employeeId } = input;
  const cancel = action === "CANCEL_DRINK" || action === "CANCEL_ALL_DRINKS";
  const all = action === "SERVE_ALL_DRINKS" || action === "CANCEL_ALL_DRINKS";
  const drinks = order.items.filter(item => drinkDestinations.includes(item.destination));
  const history = await tx.auditLog.findMany({
    where: { propertyId, entityType: "Order", entityId: order.id, action: { in: ["SERVE_DRINK", "SERVE_ALL_DRINKS", "DRINK_READY", "MARK_SERVED"] } },
    select: { action: true, after: true },
  });
  const served = new Set(history.flatMap(event => {
    const ids = (event.after as { itemIds?: string[] } | null)?.itemIds;
    return Array.isArray(ids) ? ids : [];
  }));
  const pending = history.some(event => event.action === "DRINK_READY" || event.action === "MARK_SERVED") ? [] : drinks.filter(item =>
    !served.has(item.id) && !order.productionTickets.some(ticket => ticket.department === item.destination && ticket.status === "COLLECTED"));
  const selected = all ? pending : pending.filter(item => item.id === itemId);
  if (!selected.length) throw Error("Choose an unserved drink.");
  const itemIds = selected.map(item => item.id);
  const selectedIds = new Set(itemIds);
  const cancelled = cancel ? selected.map(item => ({
    id: item.id, name: item.product.name, quantity: Number(item.quantity),
    unitPriceMinor: Number(item.unitPriceMinor), totalMinor: Number(item.totalMinor),
  })) : [];
  const remainingItems = cancel ? order.items.filter(item => !selectedIds.has(item.id)) : order.items;
  const [payments, refunds] = await Promise.all([
    tx.payment.findMany({ where: { orderId: order.id }, include: { refunds: true } }),
    tx.refund.findMany({ where: { orderId: order.id } }),
  ]);
  let totalMinor = order.totalMinor;
  if (cancel) {
    const linked = await tx.orderItem.count({
      where: { orderId: order.id, id: { in: itemIds }, OR: [
        { productionEvents: { some: {} } }, { tasks: { some: {} } }, { varianceCases: { some: {} } },
      ] },
    });
    if (linked) throw Error("These drinks have linked service records. Ask a manager to review the cancellation.");
    const removed = selected.reduce((sum, item) => sum + item.totalMinor, 0n);
    const subtotalMinor = order.subtotalMinor - removed;
    const portion = (value: bigint) => order.subtotalMinor > 0n ? value * removed / order.subtotalMinor : 0n;
    const discountMinor = order.discountMinor - portion(order.discountMinor);
    const serviceChargeMinor = order.serviceChargeMinor - portion(order.serviceChargeMinor);
    const taxMinor = order.taxMinor - portion(order.taxMinor);
    totalMinor = order.totalMinor - removed + portion(order.discountMinor) - portion(order.serviceChargeMinor) - portion(order.taxMinor);
    const paid = payments.filter(payment => isMoneyReceived(payment.method, payment.status))
      .reduce((sum, payment) => sum + payment.amountMinor - payment.refunds.reduce((adjusted, refund) => adjusted + refund.amountMinor, 0n), 0n);
    if (payments.some(payment => payment.status === "PENDING") || paid > totalMinor - refunds.reduce((sum, refund) => sum + refund.amountMinor, 0n)) {
      throw Error("This cancellation affects an existing payment. Ask a manager to review the payment before cancelling.");
    }
    if (payments.length || refunds.length || order.productionTickets.some(ticket => ticket.status !== "NEW")) {
      throw Error("Use Edit order to request manager approval for this cancellation.");
    }
    await tx.orderItem.deleteMany({ where: { orderId: order.id, id: { in: itemIds } } });
    await tx.order.update({ where: { id: order.id }, data: {
      subtotalMinor, discountMinor, serviceChargeMinor, taxMinor, totalMinor,
      ...(!remainingItems.length ? { status: "CANCELLED" } : {}),
    } });
  }
  const hasPendingDrinks = pending.some(item => !selectedIds.has(item.id));
  const hasDrinks = remainingItems.some(item => drinkDestinations.includes(item.destination));
  const hasFood = remainingItems.some(item => item.destination === "KITCHEN");
  if (!hasPendingDrinks) {
    await tx.productionTicket.updateMany({
      where: { orderId: order.id, propertyId, department: { in: ["INDOOR_BAR", "LOUNGE"] }, status: { not: "COLLECTED" } },
      data: { status: "COLLECTED", version: { increment: 1 } },
    });
    if (hasDrinks) await tx.auditLog.create({ data: {
      propertyId, userId: employeeId, module: "Staff Orders", action: hasFood ? "DRINK_READY" : "MARK_SERVED",
      status: "Success", entityType: "Order", entityId: order.id, description: "Confirmed drinks served",
    } });
  }
  const orderCompleted = !hasPendingDrinks && hasDrinks && !hasFood && orderBalance({ totalMinor, payments, refunds }) === 0n;
  if (orderCompleted && order.status !== "COMPLETED") {
    await tx.order.update({ where: { id: order.id }, data: { status: "COMPLETED", completedAt: new Date() } });
  }
  return { itemIds, cancelled, orderCompleted };
}
