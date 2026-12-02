import "server-only";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";
import { productionTotals } from "@/lib/production-policy";

type KitchenOrder = { id: string; reference: string; status: string; outlet: string; location: string; guest: string | null; server: string; serverStaffId: string | null; createdAt: string; minutesOpen: number; totalMinor: number; orderedTotal: number; issuedTotal: number; issueComplete: boolean; differenceTotal: number; items: { name: string; quantity: number; totalMinor: number; issued: number; issueRecorded: boolean; difference: number }[] };
const empty = { connected: false, newOrders: [] as KitchenOrder[], preparing: [] as KitchenOrder[], ready: [] as KitchenOrder[], issued: [] as KitchenOrder[], activeOrders: 0, delayedOrders: 0, completedToday: 0, averageMinutes: 0, onTimePercent: 0, outlets: [] as { id: string; name: string }[], stations: [] as { name: string; orders: number; tone: string }[] };

export async function getKitchenDisplay(outletId?: string) {
  try {
    const session = await auth();
    const userId = (session?.user as { id?: string } | undefined)?.id;
    const user = userId && userId !== "local-owner" ? await prisma.user.findUnique({ where: { id: userId }, select: { propertyId: true } }) : null;
    const propertyId = user?.propertyId ?? (await prisma.property.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } }))?.id;
    if (!propertyId) return { ...empty, connected: true };
    const outlets = await prisma.outlet.findMany({ where: { propertyId, type: { in: ["RESTAURANT", "BAR", "LOUNGE", "HOTEL"] } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
    const selectedOutlet = outletId && outlets.some((outlet) => outlet.id === outletId) ? outletId : undefined;
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const now = new Date();
    const [activeRecords, completed] = await Promise.all([
      prisma.order.findMany({ where: { outlet: { propertyId }, ...(selectedOutlet ? { outletId: selectedOutlet } : {}), status: { in: ["OPEN", "SENT_TO_KITCHEN", "READY"] } }, include: { outlet: { select: { name: true } }, staff: { select: { name: true, staffId: true } }, guest: { select: { name: true } }, table: { select: { name: true } }, reservation: { select: { room: { select: { number: true } } } }, items: { include: { product: { select: { name: true, category: true } }, productionEvents: { select: { type: true, quantity: true } } } } }, orderBy: { createdAt: "asc" } }),
      prisma.order.findMany({ where: { outlet: { propertyId }, ...(selectedOutlet ? { outletId: selectedOutlet } : {}), status: "COMPLETED", completedAt: { gte: start } }, select: { createdAt: true, completedAt: true } }),
    ]);
    const events = await prisma.auditLog.findMany({ where: { propertyId, entityId: { in: activeRecords.map(order => order.id) }, action: "KITCHEN_STAGE" }, orderBy: { createdAt: "asc" } });
    const mapOrder = (order: typeof activeRecords[number]): KitchenOrder => {
      const stage = events.filter(event => event.entityId === order.id).at(-1)?.description;
      const items = order.items.filter(item => item.destination === "KITCHEN").map((item) => { const totals = productionTotals(item.productionEvents); const quantity = Number(item.quantity); return { name: item.product.name, quantity, totalMinor: Number(item.totalMinor), issued: totals.issued, issueRecorded: totals.issueRecorded, difference: totals.issued - quantity }; });
      const orderedTotal = items.reduce((sum, item) => sum + item.quantity, 0), issuedTotal = items.reduce((sum, item) => sum + item.issued, 0), issueComplete = items.length > 0 && items.every(item => item.issueRecorded);
      return { id: order.id, reference: order.reference, status: stage === "COLLECTED" ? "COLLECTED" : stage === "READY" ? "READY" : stage === "PREPARING" || stage === "ACCEPTED" ? "SENT_TO_KITCHEN" : stage === "NEW" ? "OPEN" : order.status, outlet: order.outlet.name, location: order.reservation?.room ? `Room ${order.reservation.room.number}` : order.table?.name ?? "Walk-in", guest: order.guest?.name ?? null, server: order.staff.name, serverStaffId: order.staff.staffId, createdAt: order.createdAt.toISOString(), minutesOpen: Math.max(0, Math.floor((now.getTime() - order.createdAt.getTime()) / 60_000)), totalMinor: Number(order.totalMinor), orderedTotal, issuedTotal, issueComplete, differenceTotal: issuedTotal - orderedTotal, items };
    };
    const orders = activeRecords.map(mapOrder).filter(order => order.items.length > 0);
    const completionMinutes = completed.filter((order) => order.completedAt).map((order) => Math.max(0, (order.completedAt!.getTime() - order.createdAt.getTime()) / 60_000));
    const stationMap = new Map<string, number>();
    activeRecords.forEach((order) => order.items.forEach((item) => stationMap.set(item.product.category, (stationMap.get(item.product.category) ?? 0) + 1)));
    const tones = ["gold", "blue", "purple", "green"];
    return { connected: true, outlets, newOrders: orders.filter((order) => order.status === "OPEN"), preparing: orders.filter((order) => order.status === "SENT_TO_KITCHEN"), ready: orders.filter((order) => order.status === "READY"), issued: orders.filter((order) => order.status === "COLLECTED"), activeOrders: orders.length, delayedOrders: orders.filter((order) => order.minutesOpen > 30).length, completedToday: completed.length, averageMinutes: completionMinutes.length ? Math.round(completionMinutes.reduce((sum, value) => sum + value, 0) / completionMinutes.length) : 0, onTimePercent: completionMinutes.length ? Math.round(completionMinutes.filter((value) => value <= 30).length / completionMinutes.length * 100) : 0, stations: [...stationMap].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name, count], index) => ({ name, orders: count, tone: tones[index] })) };
  } catch { return empty; }
}
