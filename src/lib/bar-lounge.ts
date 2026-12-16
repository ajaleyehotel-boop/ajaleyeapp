import "server-only";
import { requireOwnerFinancialAccess } from "@/lib/authorization";
import { dashboardBounds, type DashboardRange } from "@/lib/dashboard";
import { percentageChange } from "@/lib/accounting";
import { getRecordedSalesOrders, recordedSale } from "@/lib/recorded-sales";
import { saleOutlet } from "@/lib/sales-attribution";

const empty = {
  connected: false, salesMinor: 0, changePercent: null as number | null, totalOrders: 0, guestsServed: 0, averageOrderMinor: 0,
  trend: [] as { label: string; amountMinor: number }[],
  categories: [] as { name: string; percentage: number }[],
  topItems: [] as { id: string; name: string; category: string; quantity: number; revenueMinor: number }[],
  hourly: [] as { label: string; barMinor: number; loungeMinor: number }[],
  payments: [] as { method: string; amountMinor: number; percentage: number }[],
};

export async function getBarLoungeData(range: DashboardRange = "today") {
  const { propertyId } = await requireOwnerFinancialAccess();
  try {
    const bounds = dashboardBounds(range);
    const [orders, previous] = await Promise.all([
      getRecordedSalesOrders(propertyId, bounds.start, bounds.end),
      getRecordedSalesOrders(propertyId, bounds.previousStart, bounds.previousEnd),
    ]);
    const days = new Map<string, number>();
    const hours = new Map<string, number>();
    const methods = new Map<string, number>();
    const categories = new Map<string, number>();
    const items = new Map<string, typeof empty.topItems[number]>();
    const customers = new Set<string>();
    const dayFormat = new Intl.DateTimeFormat("en-NG", {year:"numeric", day: "2-digit", month: "2-digit", timeZone: "Africa/Lagos" });
    const hourFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Africa/Lagos" });
    const movements = orders.flatMap(order => recordedSale(order).movements.map(movement => ({ order, movement })))
      .sort((a, b) => a.movement.createdAt.getTime() - b.movement.createdAt.getTime());
    let salesMinor = 0;
    const counted = new Set<string>();
    for (const { order, movement } of movements) {
      const share = Number(movement.shares.get("BAR") ?? 0n);
      if (!share) continue;
      salesMinor += share;
      const day = dayFormat.format(movement.createdAt);
      const hour = hourFormat.format(movement.createdAt);
      days.set(day, (days.get(day) ?? 0) + share);
      hours.set(hour, (hours.get(hour) ?? 0) + share);
      if (movement.kind !== "payment") continue;
      methods.set(movement.method, (methods.get(movement.method) ?? 0) + share);
      if (counted.has(order.id)) continue;
      counted.add(order.id);
      customers.add(order.guest?.name ? `guest:${order.guest.name}` : `order:${order.id}`);
      for (const line of order.items.filter(line => saleOutlet(line, order.outlet.type) === "BAR")) {
        const { name, category } = line.product;
        const amount = Number(line.totalMinor);
        const item = items.get(line.productId) ?? { id: line.productId, name, category, quantity: 0, revenueMinor: 0 };
        item.quantity += Number(line.quantity);
        item.revenueMinor += amount;
        items.set(line.productId, item);
        categories.set(category, (categories.get(category) ?? 0) + amount);
      }
    }
    const prior = previous.reduce((sum, order) => sum + Number(recordedSale(order).net.get("BAR") ?? 0n), 0);
    const paymentTotal = [...methods.values()].reduce((sum, amount) => sum + amount, 0);
    const itemTotal = [...categories.values()].reduce((sum, amount) => sum + amount, 0);
    return {
      connected: true, salesMinor, changePercent: percentageChange(salesMinor, prior), totalOrders: counted.size,
      guestsServed: customers.size, averageOrderMinor: counted.size ? Math.round(salesMinor / counted.size) : 0,
      trend: [...days].map(([label, amountMinor]) => ({ label, amountMinor })),
      hourly: [...hours].sort(([a], [b]) => a.localeCompare(b)).map(([label, barMinor]) => ({ label, barMinor, loungeMinor: 0 })),
      categories: [...categories].sort((a,b)=>b[1]-a[1]).map(([name, value]) => ({ name, percentage: itemTotal ? Math.round(value / itemTotal * 100) : 0 })),
      topItems: [...items.values()].sort((a, b) => b.revenueMinor - a.revenueMinor).slice(0, 5),
      payments: [...methods].map(([method, amountMinor]) => ({ method, amountMinor, percentage: paymentTotal ? Math.round(amountMinor / paymentTotal * 100) : 0 })),
    };
  } catch {
    return empty;
  }
}
