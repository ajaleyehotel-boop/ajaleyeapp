import "server-only";
import { prisma } from "@/lib/prisma";
import { dashboardBounds, getDashboardData, type DashboardRange } from "@/lib/dashboard";
import { netOrderMinor } from "@/lib/accounting";
import { requireOwnerFinancialAccess } from "@/lib/authorization";

export type SalesData = Awaited<ReturnType<typeof getSalesData>>;

export async function getSalesData(range: DashboardRange = "today", outletType?: "HOTEL" | "RESTAURANT" | "BAR" | "LOUNGE") {
  const owner = await requireOwnerFinancialAccess();
  const dashboard = await getDashboardData(range);
  const empty = { ...dashboard, topItems: [] as { productId: string; name: string; category: string; quantity: number; salesMinor: number }[], categories: [] as { name: string; amountMinor: number }[], transactions: [] as { id: string; time: string; reference: string; outlet: string; items: string; quantity: number; amountMinor: number; method: string; status: string; staff: string }[], grossSalesMinor: 0, refundsMinor: 0, discountsMinor: 0, serviceChargeMinor: 0, taxMinor: 0, complimentaryMinor: 0, netSalesMinor: 0 };
  if (!dashboard.connected) return empty;
  try {
    const propertyId = owner.propertyId;
    const bounds = dashboardBounds(range);
    const orders = await prisma.order.findMany({
      where: { outlet: { propertyId, ...(outletType ? { type: outletType } : {}) }, status: "COMPLETED", completedAt: { gte: bounds.start, lt: bounds.end } },
      include: { outlet: { select: { name: true, type: true } }, staff: { select: { name: true } }, items: { include: { product: { select: { id: true, name: true, category: true } } } }, payments: { where: { status: { notIn: ["FAILED", "VOIDED"] } }, orderBy: { createdAt: "asc" }, take: 1 }, refunds: { select: { amountMinor: true } } },
      orderBy: { completedAt: "desc" },
      take: 200,
    });
    const itemMap = new Map<string, { productId: string; name: string; category: string; quantity: number; salesMinor: number }>();
    const categoryMap = new Map<string, number>();
    for (const order of orders) for (const item of order.items) {
      const current = itemMap.get(item.productId) ?? { productId: item.productId, name: item.product.name, category: item.product.category, quantity: 0, salesMinor: 0 };
      current.quantity += Number(item.quantity); current.salesMinor += Number(item.totalMinor); itemMap.set(item.productId, current);
      categoryMap.set(item.product.category, (categoryMap.get(item.product.category) ?? 0) + Number(item.totalMinor));
    }
    const grossSalesMinor = orders.reduce((sum, order) => sum + Number(order.subtotalMinor), 0);
    const refundsMinor = orders.reduce((sum, order) => sum + order.refunds.reduce((a, refund) => a + Number(refund.amountMinor), 0), 0);
    const complimentaryMinor = orders.filter((order) => order.payments[0]?.method === "COMPLIMENTARY").reduce((sum, order) => sum + Number(order.totalMinor), 0);
    return {
      ...dashboard,
      topItems: [...itemMap.values()].sort((a, b) => b.salesMinor - a.salesMinor).slice(0, 5),
      categories: [...categoryMap].map(([name, amountMinor]) => ({ name, amountMinor })).sort((a, b) => b.amountMinor - a.amountMinor),
      transactions: orders.slice(0, 10).map((order) => ({ id: order.id, time: order.completedAt?.toISOString() ?? "", reference: order.reference, outlet: order.outlet.name, items: order.items.map((item) => item.product.name).join(", "), quantity: order.items.reduce((sum, item) => sum + Number(item.quantity), 0), amountMinor: Number(netOrderMinor(order)), method: order.payments[0]?.method ?? "UNPAID", status: order.payments[0]?.status ?? "UNPAID", staff: order.staff.name })),
      grossSalesMinor, refundsMinor,
      discountsMinor: orders.reduce((sum, order) => sum + Number(order.discountMinor), 0),
      serviceChargeMinor: orders.reduce((sum, order) => sum + Number(order.serviceChargeMinor), 0),
      taxMinor: orders.reduce((sum, order) => sum + Number(order.taxMinor), 0),
      complimentaryMinor,
      netSalesMinor: orders.reduce((sum, order) => sum + Number(netOrderMinor(order)), 0),
    };
  } catch { return empty; }
}
