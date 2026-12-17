import "server-only";
import { staffCashReceipts, type CashReceiptDetails } from "@/lib/staff-daily-cash-handover";
import { prisma } from "@/lib/prisma";
import { isMoneyReceived, netOrderMinor, orderBalance } from "@/lib/accounting";
import { activityBounds, type ActivityFilter } from "@/lib/staff-activity-range";

const orderScope = (propertyId: string) => ({ outlet: { propertyId }, serviceType: { not: "CAR_WASH" as const } });
const orderSelect = {
  reference: true,
  items: { orderBy: { id: "asc" as const }, select: { quantity: true, product: { select: { name: true } } } },
};
const ledgerActions = ["PAYMENT_PAY", "ROOM_CASH_PAYMENT", "RECORD_LODGING_PAYMENT", "RECORD_ROOM_CHARGE_PAYMENT", "RECORD_LATE_CHECKOUT_PAYMENT"];

function activityOrder(order?: { reference: string; items: { quantity: unknown; product: { name: string } }[] }) {
  return {
    reference: order?.reference ?? null,
    items: order?.items.map(item => ({ name: item.product.name, quantity: Number(item.quantity) })) ?? [],
  };
}

async function employeeDebts(propertyId: string, staffId: string) {
  const evidence = await prisma.auditLog.findMany({
    where: { propertyId, userId: staffId, status: "Success", action: { in: ["ROOM_DEBT", "PAYMENT_MARK_UNPAID", "PAYMENT_PAY", "REGISTER_CHECKOUT_DEBT"] } },
    select: { action: true, entityId: true, entityType: true, after: true, createdAt: true },
  });
  const orderIds = new Set<string>();
  const legacyPayments = new Map<string, Date[]>();
  for (const event of evidence) {
    const details = event.after as { orderIds?: unknown[]; debtRecorded?: boolean; receipt?: { amount?: number; previousBalance?: number } } | null;
    if (event.action === "REGISTER_CHECKOUT_DEBT") {
      if (Array.isArray(details?.orderIds)) for (const id of details.orderIds) if (typeof id === "string") orderIds.add(id);
    } else if (event.entityType === "Order" && event.entityId) {
      if (event.action !== "PAYMENT_PAY" || details?.debtRecorded) orderIds.add(event.entityId);
      else if (details?.debtRecorded === undefined && Number(details?.receipt?.previousBalance) > Number(details?.receipt?.amount)) {
        const events = legacyPayments.get(event.entityId) ?? [];
        events.push(event.createdAt);
        legacyPayments.set(event.entityId, events);
      }
    }
  }
  const candidates = [...new Set([...orderIds, ...legacyPayments.keys()])];
  if (!candidates.length) return [];
  const debts = await prisma.orderDebt.findMany({
    where: { orderId: { in: candidates }, order: { ...orderScope(propertyId), status: { notIn: ["CANCELLED", "VOIDED", "DRAFT"] } } },
    orderBy: [{ recordedAt: "desc" }, { orderId: "desc" }],
    include: { order: { select: {
      reference: true, totalMinor: true, staffId: true, refunds: { select: { amountMinor: true } },
      payments: { select: { method: true, status: true, amountMinor: true, refunds: { select: { amountMinor: true } } } },
      reservation: { select: { room: { select: { number: true, displayName: true } } } },
    } } },
  });
  return debts.filter(debt => orderIds.has(debt.orderId) || (
    debt.order.staffId === staffId && legacyPayments.get(debt.orderId)?.some(at => Math.abs(at.getTime() - debt.recordedAt.getTime()) <= 5000)
  )).map(debt => {
    const balance = orderBalance(debt.order);
    const total = netOrderMinor(debt.order);
    const room = debt.order.reservation?.room;
    return {
      id: debt.orderId, customer: debt.customerName, phone: debt.phone, reference: debt.order.reference,
      room: room?.displayName || room?.number || null, recordedAt: debt.recordedAt.toISOString(),
      promisedDate: debt.promisedDate.toISOString().slice(0, 10), total: Number(total),
      paid: Number(total > balance ? total - balance : 0n), balance: Number(balance),
    };
  });
}

export async function staffActivityReport(propertyId: string, staffId: string, filter: ActivityFilter) {
  const { start, end } = activityBounds(filter);
  const createdAt = { gte: start, lt: end };
  const paymentScope = { staffId, outlet: { propertyId }, order: orderScope(propertyId) };
  const [audits, receipts, refunds, debts, handovers] = await Promise.all([
    prisma.auditLog.findMany({
      where: { propertyId, userId: staffId, createdAt, action: { notIn: ledgerActions } },
      select: { id: true, action: true, entityType: true, entityId: true, description: true, status: true, createdAt: true, after: true },
    }),
    prisma.payment.findMany({
      where: { ...paymentScope, createdAt },
      select: { id: true, reference: true, method: true, status: true, amountMinor: true, createdAt: true, order: { select: orderSelect } },
    }),
    prisma.refund.findMany({
      where: { createdAt, payment: paymentScope },
      select: { id: true, reference: true, amountMinor: true, createdAt: true, payment: { select: { method: true } }, order: { select: orderSelect } },
    }),
    employeeDebts(propertyId, staffId),
    filter.period === "today" ? staffCashReceipts(prisma, propertyId, staffId, start.toISOString()) : [],
  ]);
  const orderIds = [...new Set(audits.flatMap(event => event.entityType === "Order" && event.entityId ? [event.entityId] : []))];
  const orders = orderIds.length ? await prisma.order.findMany({
    where: { ...orderScope(propertyId), id: { in: orderIds } }, select: { ...orderSelect, id: true, status: true },
  }) : [];
  const byId = new Map(orders.map(order => [order.id, order]));
  const receiptRows = receipts.map(receipt => {
    const cash = receipt.method === "CASH" && (isMoneyReceived(receipt.method, receipt.status) || receipt.status === "REFUNDED");
    return {
      ...activityOrder(receipt.order), id: `payment-${receipt.id}`, at: receipt.createdAt.toISOString(), receipt: receipt.reference,
      activity: "Payment recorded", status: receipt.status, method: receipt.method, amount: Number(receipt.amountMinor),
      cashEffect: cash ? Number(receipt.amountMinor) : 0,
    };
  });
  const refundRows = refunds.map(refund => ({
    ...activityOrder(refund.order), id: `refund-${refund.id}`, at: refund.createdAt.toISOString(), receipt: refund.reference,
    activity: "Refund", status: "Refunded", method: refund.payment?.method ?? null, amount: Number(refund.amountMinor),
    cashEffect: refund.payment?.method === "CASH" ? -Number(refund.amountMinor) : 0,
  }));
  const activity = [
    ...audits.flatMap(event => {
      const order = event.entityId ? byId.get(event.entityId) : undefined;
      if (event.entityType === "Order" && !order) return [];
      const isDebt = ["ROOM_DEBT", "PAYMENT_MARK_UNPAID", "REGISTER_CHECKOUT_DEBT"].includes(event.action);
      const amount = (event.after as { amountMinor?: unknown } | null)?.amountMinor;
      return [{
        ...activityOrder(order), id: event.id, at: event.createdAt.toISOString(), receipt: null,
        activity: event.action === "SERVE" ? "Order served" : event.description === event.action ? event.action.replaceAll("_", " ") : event.description,
        status: event.status, method: isDebt ? "Debt" : null,
        amount: isDebt && typeof amount === "number" ? amount : null, cashEffect: isDebt ? 0 : null,
      }];
    }),
    ...receiptRows, ...refundRows,
  ].sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
  const cashReceived = receiptRows.reduce((sum, row) => sum + row.cashEffect, 0);
  const cashRefunded = -refundRows.reduce((sum, row) => sum + row.cashEffect, 0);
  return {
    from: start.toISOString(), to: new Date(end.getTime() - 1).toISOString(),
    cashReceived, cashRefunded, netCash: cashReceived - cashRefunded, activity, debts,
    handovers: handovers.map(row => ({
      id: row.id, at: row.createdAt.toISOString(), ...row.after as CashReceiptDetails,
    })),
  };
}

export type StaffActivityReport = Awaited<ReturnType<typeof staffActivityReport>>;
