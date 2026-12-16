import "server-only";

import { isMoneyReceived, orderBalance } from "@/lib/accounting";
import { businessRangeBounds } from "@/lib/date-range";
import { carWashResources, type CarWashPeriod } from "@/lib/car-wash-policy";
import { orderDateKey } from "@/lib/staff-order-view";
import { prisma } from "@/lib/prisma";
import { carWashTillTotals } from "@/lib/car-wash-handover";

export async function getCarWashData(propertyId: string, management: boolean, period: CarWashPeriod, handoverDay = orderDateKey(new Date().toISOString())) {
  const bounds = period === "all" ? undefined : businessRangeBounds(period);
  const dates = bounds && { gte: bounds.start, lt: bounds.end };
  const order = { outlet: { propertyId } };
  const receiptScope = { order: { ...order, carWash: { isNot: null } } };
  const inPeriod = dates ? [
        { order: { createdAt: dates } },
        { order: { payments: { some: { createdAt: dates } } } },
        { stageAt: dates },
      ] : [];
  const [services, jobs, receipts, restockRequests, latestPurchases, stockHistory, collectedCount, handover, till] = await Promise.all([
    prisma.carWashService.findMany({ where: { propertyId, ...(management ? {} : { active: true }) }, orderBy: { name: "asc" } }),
    management ? [] : prisma.carWashJob.findMany({
      where: { order, ...(dates ? { OR: [
        { stage: { not: "COLLECTED" } },
        { order: { status: { not: "COMPLETED" } } },
        { order: { debt: { isNot: null } } },
        ...inPeriod,
      ] } : {}) },
      include: { order: { include: { staff: { select: { name: true } }, payments: { include: { refunds: true } }, refunds: true, debt: { select: { orderId: true } } } } },
      orderBy: [{ order: { createdAt: "desc" } }, { orderId: "desc" }],
    }),
    prisma.payment.findMany({
      where: { ...receiptScope, createdAt: dates },
      include: { refunds: true },
    }),
    prisma.auditLog.findMany({
      where: { propertyId, module: "Car Wash", action: "REQUEST_RESTOCK", entityId: { in: [...carWashResources] } },
      distinct: ["entityId"], orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { entityId: true, createdAt: true },
    }),
    prisma.carWashStockEntry.findMany({
      where: { propertyId, type: "PURCHASE" }, distinct: ["resource"],
      orderBy: [{ recordedAt: "desc" }, { id: "desc" }], select: { resource: true, recordedAt: true },
    }),
    prisma.carWashStockEntry.findMany({ where: { propertyId, type: "PURCHASE", recordedAt: dates }, orderBy: [{ recordedAt: "desc" }, { id: "desc" }] }),
    management ? 0 : prisma.carWashJob.count({ where: { order, stage: "COLLECTED", stageAt: dates } }),
    prisma.carWashHandover.findUnique({ where: { propertyId_day: { propertyId, day: handoverDay } } }),
    carWashTillTotals(prisma, propertyId, handoverDay),
  ]);
  const purchaseIds = management ? stockHistory.map(entry => entry.id) : [];
  const edits = purchaseIds.length ? await prisma.auditLog.findMany({
    where: { propertyId, module: "Car Wash", entityType: "CarWashStockEntry", action: "EDIT_STOCK", entityId: { in: purchaseIds } },
    distinct: ["entityId"], orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { entityId: true, before: true },
  }) : [];
  const originalCosts = new Map(edits.map(edit => {
    const record = edit.before;
    const cost = record && typeof record === "object" && !Array.isArray(record) ? record.costMinor : null;
    return [edit.entityId, typeof cost === "string" && /^\d+$/.test(cost) ? Number(cost) : null] as const;
  }));
  const inRange = (value: Date) => !bounds || value >= bounds.start && value < bounds.end;
  const rows = jobs.map(job => ({
    id: job.orderId, reference: job.order.reference, vehicleType: job.vehicleType, vehicleRef: job.vehicleRef,
    serviceName: job.serviceName, stage: job.stage, staff: job.order.staff.name, createdAt: job.order.createdAt.toISOString(),
    priceMinor: Number(job.order.totalMinor), balanceMinor: Number(orderBalance(job.order)), hasDebt: !!job.order.debt,
    inPeriod: inRange(job.order.createdAt) || inRange(job.stageAt) || job.order.payments.some(payment => inRange(payment.createdAt)),
    payments: job.order.payments.filter(payment => isMoneyReceived(payment.method, payment.status)).map(payment => ({
      reference: payment.reference, method: payment.method, amountMinor: Number(payment.amountMinor),
      paidAt: payment.createdAt.toISOString(),
    })),
  }));
  const daily = new Map<string, { date: string; receiptsMinor: number; purchasesMinor: number }>();
  function dailyRow(at: Date) {
    const date = orderDateKey(at.toISOString());
    const row = daily.get(date) ?? { date, receiptsMinor: 0, purchasesMinor: 0 };
    daily.set(date, row);
    return row;
  }
  let salesMinor = 0;
  for (const payment of receipts) {
    if (!isMoneyReceived(payment.method, payment.status)) continue;
    const amount = Number(payment.amountMinor - payment.refunds.reduce((total, refund) => total + refund.amountMinor, 0n));
    salesMinor += amount;
    if (management) dailyRow(payment.createdAt).receiptsMinor += amount;
  }
  let spendingMinor = 0;
  for (const entry of stockHistory) {
    const amount = Number(entry.costMinor ?? 0);
    spendingMinor += amount;
    dailyRow(entry.recordedAt).purchasesMinor += amount;
  }
  const dailyBalances = [...daily.values()].sort((a, b) => b.date.localeCompare(a.date))
    .map(row => ({ ...row, netMinor: row.receiptsMinor - row.purchasesMinor }));
  return {
    services: services.map(({ id, name, priceMinor, active }) => ({ id, name, priceMinor: Number(priceMinor), active })),
    jobs: rows,
    supplies: carWashResources.map(resource => {
      const requested = restockRequests.find(item => item.entityId === resource)?.createdAt;
      const purchased = latestPurchases.find(item => item.resource === resource)?.recordedAt;
      return { resource, needsRestock: !!requested && (!purchased || requested > purchased) };
    }),
    stockHistory: stockHistory.map(entry => ({
      id: entry.id, resource: entry.resource, type: entry.type, litres: Number(entry.litres), balance: Number(entry.balance),
      costMinor: entry.costMinor == null ? null : Number(entry.costMinor), note: entry.note, recordedAt: entry.recordedAt.toISOString(),
      originalCostMinor: originalCosts.get(entry.id) ?? null,
      paidFromTill: entry.paidFromTill,
    })),
    collectedCount,
    salesMinor, spendingMinor, dailyBalances,
    handover: {
      day: handoverDay, cashMinor: Number(till.cashMinor), nonCashMinor: Number(till.nonCashMinor),
      tillCostsMinor: Number(till.tillCostsMinor), expectedMinor: Number(till.cashMinor - till.tillCostsMinor),
      submitted: handover ? {
        cashMinor: Number(handover.cashMinor), tillCostsMinor: Number(handover.tillCostsMinor),
        expectedMinor: Number(handover.cashMinor - handover.tillCostsMinor),
        countedMinor: Number(handover.countedMinor), submittedAt: handover.submittedAt.toISOString(),
        receivedMinor: handover.receivedMinor === null ? null : Number(handover.receivedMinor),
        confirmedAt: handover.confirmedAt?.toISOString() ?? null,
      } : null,
    },
    outstandingCount: rows.filter(job => job.balanceMinor > 0).length,
  };
}

export type CarWashData = Awaited<ReturnType<typeof getCarWashData>>;
