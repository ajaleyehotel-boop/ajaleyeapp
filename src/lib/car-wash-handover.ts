import "server-only";
import type { Prisma } from "@prisma/client";
import { isMoneyReceived } from "@/lib/accounting";
import { businessRangeBounds } from "@/lib/date-range";
import { orderDateKey } from "@/lib/staff-order-view";

function dayStart(day: string) { return new Date(`${day}T00:00:00+01:00`); }

export async function carWashHandoverHistory(db: Prisma.TransactionClient, propertyId: string, from: string, to: string) {
  const recorded = { gte: dayStart(from), lt: new Date(dayStart(to).getTime() + 86_400_000) };
  const [payments, purchases, handovers] = await Promise.all([
    db.payment.findMany({
      where: { createdAt: recorded, order: { outlet: { propertyId }, carWash: { isNot: null } } },
      select: { createdAt: true, method: true, status: true, amountMinor: true, refunds: { select: { amountMinor: true } } },
    }),
    db.carWashStockEntry.findMany({
      where: { propertyId, type: "PURCHASE", paidFromTill: true, recordedAt: recorded },
      select: { recordedAt: true, costMinor: true },
    }),
    db.carWashHandover.findMany({ where: { propertyId, day: { gte: from, lte: to } } }),
  ]);
  const rows = new Map<string, {
    day: string; cashMinor: number; nonCashMinor: number; tillCostsMinor: number;
    countedMinor: number | null; receivedMinor: number | null;
  }>();
  function row(day: string) {
    const existing = rows.get(day);
    if (existing) return existing;
    const created = { day, cashMinor: 0, nonCashMinor: 0, tillCostsMinor: 0, countedMinor: null, receivedMinor: null };
    rows.set(day, created);
    return rows.get(day)!;
  }
  for (const payment of payments) {
    if (!isMoneyReceived(payment.method, payment.status)) continue;
    const target = row(orderDateKey(payment.createdAt.toISOString()));
    const net = Number(payment.amountMinor - payment.refunds.reduce((sum, refund) => sum + refund.amountMinor, 0n));
    if (payment.method === "CASH") target.cashMinor += net;
    else target.nonCashMinor += net;
  }
  for (const purchase of purchases) row(orderDateKey(purchase.recordedAt.toISOString())).tillCostsMinor += Number(purchase.costMinor ?? 0);
  for (const handover of handovers) {
    const target = row(handover.day);
    target.countedMinor = Number(handover.countedMinor);
    target.receivedMinor = handover.receivedMinor === null ? null : Number(handover.receivedMinor);
  }
  return [...rows.values()].sort((a, b) => b.day.localeCompare(a.day));
}

export type CarWashHandoverHistory = Awaited<ReturnType<typeof carWashHandoverHistory>>;

export async function carWashTillTotals(db: Prisma.TransactionClient, propertyId: string, day: string) {
  const { start, end } = businessRangeBounds("today", undefined, undefined, new Date(`${day}T12:00:00+01:00`));
  const recorded = { gte: start, lt: end };
  const [payments, purchases] = await Promise.all([
    db.payment.findMany({
      where: { createdAt: recorded, order: { outlet: { propertyId }, carWash: { isNot: null } } },
      select: { method: true, status: true, amountMinor: true, refunds: { select: { amountMinor: true } } },
    }),
    db.carWashStockEntry.aggregate({
      where: { propertyId, type: "PURCHASE", paidFromTill: true, recordedAt: recorded },
      _sum: { costMinor: true },
    }),
  ]);
  let cashMinor = 0n;
  let nonCashMinor = 0n;
  for (const payment of payments) {
    if (!isMoneyReceived(payment.method, payment.status)) continue;
    const net = payment.amountMinor - payment.refunds.reduce((sum, refund) => sum + refund.amountMinor, 0n);
    if (payment.method === "CASH") cashMinor += net;
    else nonCashMinor += net;
  }
  return { cashMinor, nonCashMinor, tillCostsMinor: purchases._sum.costMinor ?? 0n };
}
