import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { allocateSale, saleWeights, salesOutlets, type SalesOutlet } from "@/lib/sales-attribution";
import { orderDateKey } from "@/lib/staff-order-view";

export async function getOperatingResults(propertyId: string, start: Date, end: Date, outlet?: SalesOutlet) {
  if (outlet === "LOUNGE") outlet = "BAR";
  const outletFilter = outlet === "BAR" ? { in: ["BAR", "LOUNGE"] } : outlet;
  const dates = { gte: start, lt: end };
  const openingDay = orderDateKey(new Date(start.getTime() - 1).toISOString());
  const closingDay = orderDateKey(new Date(end.getTime() - 1).toISOString());
  const carWashScope = { outlet: { propertyId }, carWash: { isNot: null } } satisfies Prisma.OrderWhereInput;
  const delivered = { outlet: { propertyId }, OR: [
    { carWash: null, status: "COMPLETED", completedAt: dates },
    { carWash: { is: { stage: "COLLECTED", stageAt: dates } }, status: { notIn: ["CANCELLED", "VOIDED"] } },
  ] } satisfies Prisma.OrderWhereInput;
  const refundScope = { outlet: { propertyId }, OR: [
    { carWash: null, completedAt: { not: null } },
    { carWash: { is: { stage: "COLLECTED" } } },
  ] } satisfies Prisma.OrderWhereInput;
  const [sales, refunds, expenses, stock, receipts, washPurchases, counts] = await Promise.all([
    prisma.order.findMany({
      where: outlet === "CAR_WASH" ? { AND: [delivered, carWashScope] } : delivered,
      select: { totalMinor: true, serviceType: true, carWash: {select:{orderId:true}}, outlet: { select: { type: true } },
        items: { select: { destination: true, totalMinor: true, product: { select: { productionClass: true } } } } },
    }),
    prisma.refund.findMany({
      where: { createdAt: dates, order: outlet === "CAR_WASH" ? { AND: [refundScope, carWashScope] } : refundScope },
      select: { amountMinor: true, order: { select: { serviceType: true, carWash: {select:{orderId:true}}, outlet: { select: { type: true } },
        items: { select: { destination: true, totalMinor: true, product: { select: { productionClass: true } } } } } } },
    }),
    prisma.dailyExpense.groupBy({ by: ["outlet"], where: { propertyId, recordedAt: dates, ...(outletFilter ? { outlet: outletFilter } : {}) }, _sum: { amountMinor: true } }),
    outlet === "CAR_WASH" ? [] : prisma.stockMovement.findMany({
      where: { outlet: { propertyId }, type: "RECEIPT", createdAt: dates, purchaseCostMinor: { not: null } },
      select: { outlet: { select: { type: true } }, purchaseCostMinor: true },
    }),
    outlet === "CAR_WASH" ? [] : prisma.goodsReceipt.findMany({
      where: { propertyId, status: "CONFIRMED", receivedAt: dates },
      select: { outlet: { select: { type: true } }, items: { select: { purchaseCostMinor: true } } },
    }),
    prisma.carWashStockEntry.aggregate({ where: { propertyId, type: "PURCHASE", recordedAt: dates }, _sum: { costMinor: true } }),
    prisma.stockValuation.findMany({ where: { propertyId, day: { in: [openingDay, closingDay] }, ...(outletFilter ? { outlet: outletFilter } : {}) } }),
  ]);

  const revenue = new Map<SalesOutlet, bigint>(salesOutlets.map(key => [key, 0n]));
  for (const sale of sales) {
    for (const [key, amount] of allocateSale(sale.totalMinor, saleWeights(sale.carWash ? {...sale,serviceType:"CAR_WASH"} : sale))) {
      revenue.set(key, (revenue.get(key) ?? 0n) + amount);
    }
  }
  for (const refund of refunds) {
    for (const [key, amount] of allocateSale(refund.amountMinor, saleWeights(refund.order.carWash ? {...refund.order,serviceType:"CAR_WASH"} : refund.order))) {
      revenue.set(key, (revenue.get(key) ?? 0n) - amount);
    }
  }
  const purchases = new Map<SalesOutlet, bigint>([["CAR_WASH", washPurchases._sum.costMinor ?? 0n]]);
  for (const entry of stock) {
    const key = entry.outlet.type === "LOUNGE" ? "BAR" : entry.outlet.type;
    purchases.set(key, (purchases.get(key) ?? 0n) + (entry.purchaseCostMinor ?? 0n));
  }
  for (const receipt of receipts) {
    const key = receipt.outlet.type === "LOUNGE" ? "BAR" : receipt.outlet.type;
    purchases.set(key, (purchases.get(key) ?? 0n) + receipt.items.reduce((sum, item) => sum + item.purchaseCostMinor, 0n));
  }

  const rows = (outlet ? [outlet] : salesOutlets.filter(key => key !== "LOUNGE")).map(key => {
    const related = (type: string | null) => type === key || key === "BAR" && type === "LOUNGE";
    const valuation = (day: string) => {
      const current = counts.find(count => count.outlet === key && count.day === day);
      if (!current) return undefined;
      // A historic Lounge count was a separate valuation. A current shared count is the only entry for its day.
      return current.valueMinor + (key === "BAR"
        ? counts.find(count => count.outlet === "LOUNGE" && count.day === day)?.valueMinor ?? 0n
        : 0n);
    };
    const opening = valuation(openingDay);
    const closing = valuation(closingDay);
    const bought = purchases.get(key) ?? 0n;
    const used = opening === undefined || closing === undefined ? null : opening + bought - closing;
    const expensesMinor = Number(expenses.filter(item => related(item.outlet)).reduce((sum,item)=>sum+(item._sum.amountMinor??0n),0n));
    const salesMinor = Number(revenue.get(key) ?? 0n);
    return { key, salesMinor, expensesMinor, purchasesMinor: Number(bought),
      openingMinor: opening === undefined ? null : Number(opening),
      closingMinor: closing === undefined ? null : Number(closing),
      stockUsedMinor: used === null || used < 0n ? null : Number(used),
      needsReview: used !== null && used < 0n,
      profitMinor: used === null || used < 0n ? null : salesMinor - Number(used) - expensesMinor };
  });
  const sharedMinor = Number(expenses.find(item => item.outlet === null)?._sum.amountMinor ?? 0n);
  const totalProfitMinor = rows.every(row => row.profitMinor !== null)
    ? rows.reduce((sum, row) => sum + (row.profitMinor ?? 0), 0) - sharedMinor : null;
  return { rows, sharedMinor, totalProfitMinor, openingDay, closingDay };
}
