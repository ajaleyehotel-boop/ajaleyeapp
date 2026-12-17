import { serviceLocationLabel } from "@/lib/service-location-label";
import "server-only";
import { prisma } from "@/lib/prisma";
import { businessRangeBounds, type BusinessRange } from "@/lib/date-range";
import { netOrderMinor, percentageChange } from "@/lib/accounting";
import { requireOwnerFinancialAccess } from "@/lib/authorization";

type Slice = { name: string; amountMinor: number; percentage: number };
const empty = {
  connected: false, revenueMinor: 0, previousRevenueMinor: 0, revenueChange: null as number | null,
  purchasesMinor: 0, previousPurchasesMinor: 0, purchasesChange: null as number | null,
  completedSales: 0, totalRooms: 0, occupiedRooms: 0, occupancyRate: 0, lowStock: 0,
  trend: [] as { label: string; amountMinor: number }[], outlets: [] as Slice[], categories: [] as Slice[],
  purchaseCategories: [] as Slice[], stockByOutlet: [] as Slice[], staff: [] as { id: string; name: string; department: string; salesMinor: number; orders: number }[],
};

export async function getReportsData(range: BusinessRange = "month", from?: Date, to?: Date) {
  const owner = await requireOwnerFinancialAccess();
  try {
    const propertyId = owner.propertyId;
    const bounds = businessRangeBounds(range, from, to);
    const [orders, previousOrders, receipts, previousReceipts, inventory, rooms] = await Promise.all([
      prisma.order.findMany({
        where: { outlet: { propertyId }, status: "COMPLETED", completedAt: { gte: bounds.start, lt: bounds.end } },
        include: { outlet: { select: { id: true, name: true, type: true } }, staff: { select: { id: true, name: true } }, items: { include: { product: { select: { category: true } } } }, refunds: { select: { amountMinor: true } } },
        orderBy: { completedAt: "asc" }, take: 5000,
      }),
      prisma.order.findMany({ where: { outlet: { propertyId }, status: "COMPLETED", completedAt: { gte: bounds.previousStart, lt: bounds.previousEnd } }, select: { totalMinor: true, refunds: { select: { amountMinor: true } } }, take: 5000 }),
      prisma.goodsReceipt.findMany({ where: { propertyId, status: "CONFIRMED", receivedAt: { gte: bounds.start, lt: bounds.end } }, include: { items: { include: { product: { select: { category: true } } } } }, take: 5000 }),
      prisma.goodsReceipt.findMany({ where: { propertyId, status: "CONFIRMED", receivedAt: { gte: bounds.previousStart, lt: bounds.previousEnd } }, include: { items: { select: { purchaseCostMinor: true } } }, take: 5000 }),
      prisma.inventoryItem.findMany({ where: { archivedAt: null, outlet: { propertyId } }, include: { outlet: { select: { id: true, name: true } }, product: { select: { priceMinor: true } } }, take: 5000 }),
      prisma.room.findMany({ where: { outlet: { propertyId } }, select: { status: true } }),
    ]);
    const net = (order: { totalMinor: bigint; refunds: { amountMinor: bigint }[] }) => Number(netOrderMinor(order));
    const revenueMinor = orders.reduce((sum, order) => sum + net(order), 0);
    const previousRevenueMinor = previousOrders.reduce((sum, order) => sum + net(order), 0);
    const purchasesMinor = receipts.reduce((sum, receipt) => sum + receipt.items.reduce((itemSum, item) => itemSum + Number(item.purchaseCostMinor), 0), 0);
    const previousPurchasesMinor = previousReceipts.reduce((sum, receipt) => sum + receipt.items.reduce((itemSum, item) => itemSum + Number(item.purchaseCostMinor), 0), 0);
    const outletMap = new Map<string, number>(), categoryMap = new Map<string, number>(), trendMap = new Map<string, number>(), purchaseMap = new Map<string, number>(), staffMap = new Map<string, { id: string; name: string; department: string; salesMinor: number; orders: number }>();
    const trendDate = new Intl.DateTimeFormat("en-NG", { month: "short", year: "numeric", timeZone: "Africa/Lagos",
      ...(bounds.end.getTime() - bounds.start.getTime() <= 31 * 86_400_000 ? { day: "2-digit" } : {}),
    });
    for (const order of orders) {
      const value = net(order), day = trendDate.format(order.completedAt!);
      outletMap.set(serviceLocationLabel(order.outlet.name), (outletMap.get(serviceLocationLabel(order.outlet.name)) ?? 0) + value);
      trendMap.set(day, (trendMap.get(day) ?? 0) + value);
      const staff = staffMap.get(order.staff.id) ?? { id: order.staff.id, name: order.staff.name, department: serviceLocationLabel(order.outlet.name), salesMinor: 0, orders: 0 };
      staff.salesMinor += value; staff.orders += 1; staffMap.set(order.staff.id, staff);
      for (const item of order.items) categoryMap.set(item.product.category, (categoryMap.get(item.product.category) ?? 0) + Number(item.totalMinor));
    }
    for (const receipt of receipts) for (const item of receipt.items) purchaseMap.set(item.product.category, (purchaseMap.get(item.product.category) ?? 0) + Number(item.purchaseCostMinor));
    const stockMap = new Map<string, number>();
    for (const item of inventory) stockMap.set(serviceLocationLabel(item.outlet.name), (stockMap.get(serviceLocationLabel(item.outlet.name)) ?? 0) + Math.round(Number(item.quantity) * Number(item.product.priceMinor)));
    const slices = (map: Map<string, number>, total: number): Slice[] => [...map].map(([name, amountMinor]) => ({ name, amountMinor, percentage: total ? Number((amountMinor / total * 100).toFixed(1)) : 0 })).sort((a, b) => b.amountMinor - a.amountMinor);
    const stockTotal = [...stockMap.values()].reduce((sum, value) => sum + value, 0);
    return {
      connected: true, revenueMinor, previousRevenueMinor, revenueChange: percentageChange(revenueMinor, previousRevenueMinor),
      purchasesMinor, previousPurchasesMinor, purchasesChange: percentageChange(purchasesMinor, previousPurchasesMinor), completedSales: orders.length,
      totalRooms: rooms.length, occupiedRooms: rooms.filter(room => room.status === "OCCUPIED").length,
      occupancyRate: rooms.length ? Number((rooms.filter(room => room.status === "OCCUPIED").length / rooms.length * 100).toFixed(1)) : 0,
      lowStock: inventory.filter(item => Number(item.quantity) <= Number(item.reorderLevel)).length,
      trend: [...trendMap].map(([label, amountMinor]) => ({ label, amountMinor })), outlets: slices(outletMap, revenueMinor), categories: slices(categoryMap, revenueMinor),
      purchaseCategories: slices(purchaseMap, purchasesMinor), stockByOutlet: slices(stockMap, stockTotal),
      staff: [...staffMap.values()].sort((a, b) => b.salesMinor - a.salesMinor).slice(0, 5),
    };
  } catch { return empty; }
}
