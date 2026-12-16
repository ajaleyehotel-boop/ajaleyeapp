import { serviceLocationLabel } from "@/lib/service-location-label";
import "server-only";
import { requireOwnerFinancialAccess } from "@/lib/authorization";
import { businessRangeBounds } from "@/lib/date-range";
import { prisma } from "@/lib/prisma";
import { productionTotals } from "@/lib/production-policy";
import { activeOrderFilter } from "@/lib/active-order-filter";

const stageStatus: Record<string, string> = { NEW: "OPEN", ACCEPTED: "SENT_TO_KITCHEN", PREPARING: "SENT_TO_KITCHEN", READY: "READY", COLLECTED: "COLLECTED" };
export const kitchenViews = {
  active: "Active Orders", new: "New Orders", preparing: "Preparing",
  ready: "Ready to Issue", issued: "Issued by Kitchen", delayed: "Delayed Orders",
} as const;
export type KitchenView = keyof typeof kitchenViews;
export const kitchenStatusLabel: Record<string, string> = { OPEN: "New", SENT_TO_KITCHEN: "Preparing", READY: "Ready to issue", COLLECTED: "Issued" };

export type KitchenOrder = {
  id: string; reference: string; ticket: string | null; status: string; outlet: string; location: string; guest: string | null;
  server: string; serverStaffId: string | null; createdAt: string; stageAt: string | null; kitchenStaff: string | null;
  minutesOpen: number; totalMinor: number; orderedTotal: number; issuedTotal: number; issueComplete: boolean; differenceTotal: number; notes: string | null;
  items: { id: string; name: string; quantity: number; totalMinor: number; issued: number; issueRecorded: boolean; difference: number }[];
};
const empty = {
  connected: false, orders: [] as KitchenOrder[], newOrders: [] as KitchenOrder[], preparing: [] as KitchenOrder[], ready: [] as KitchenOrder[], issued: [] as KitchenOrder[],
  activeOrders: 0, delayedOrders: 0, completedToday: 0, averageMinutes: 0, onTimePercent: 0, outlets: [] as { id: string; name: string }[],
  stations: [] as { name: string; orders: number; tone: string }[], selectedOutlet: undefined as string | undefined,
};

export function kitchenOrdersForView(data: typeof empty, view: KitchenView) {
  switch (view) {
    case "new": return data.newOrders;
    case "preparing": return data.preparing;
    case "ready": return data.ready;
    case "issued": return data.issued;
    case "delayed": return data.orders.filter(order => order.minutesOpen > 30);
    case "active": return data.orders;
  }
}

export async function getKitchenDisplay(outletId?: string) {
  const { propertyId } = await requireOwnerFinancialAccess();
  try {
    const outlets = await prisma.outlet.findMany({
      where: { propertyId, type: { in: ["RESTAURANT", "BAR", "LOUNGE", "HOTEL"] } },
      select: { id: true, name: true }, orderBy: { name: "asc" },
    });
    const selectedOutlet = outlets.find(outlet => outlet.id === outletId)?.id;
    const outletScope = { outlet: { propertyId }, ...(selectedOutlet ? { outletId: selectedOutlet } : {}) };
    const now = new Date();
    const { start, end } = businessRangeBounds("today", undefined, undefined, now);
    const [activeRecords, completed] = await Promise.all([
      prisma.order.findMany({
        where: {
          ...outletScope,
          items: { some: { destination: "KITCHEN" } },
          OR: [activeOrderFilter, {status:"COMPLETED",productionTickets:{some:{
            propertyId,department:"KITCHEN",status:{in:["NEW","ACCEPTED","PREPARING","READY"]},
          }}}],
        },
        include: {
          outlet: { select: { name: true } }, staff: { select: { name: true, staffId: true } },
          guest: { select: { name: true } }, table: { select: { name: true } },
          reservation: { select: { room: { select: { number: true } } } }, hallBooking: { select: { eventName: true } },
          productionTickets: { where: { department: "KITCHEN", propertyId }, select: {
            reference: true, status: true, updatedAt: true,
            events: { select: { employee: { select: { name: true } } }, orderBy: { occurredAt: "desc" }, take: 1 },
          } },
          items: {
            where: { destination: "KITCHEN" },
            include: { product: { select: { name: true, category: true } }, productionEvents: { select: { type: true, quantity: true } } },
          },
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.productionTicket.findMany({
        where:{propertyId,department:"KITCHEN",status:"COLLECTED",updatedAt:{gte:start,lt:end},order:{is:outletScope}},
        select:{createdAt:true,updatedAt:true},
      }),
    ]);
    const legacyIds = activeRecords.filter(order => !order.productionTickets.length).map(order => order.id);
    const events = legacyIds.length ? await prisma.auditLog.findMany({
      where: { propertyId, entityId: { in: legacyIds }, action: "KITCHEN_STAGE" },
      orderBy: { createdAt: "asc" }, select: { entityId: true, description: true, createdAt: true, user: { select: { name: true } } },
    }) : [];
    const latestLegacyEvent = new Map(events.map(event => [event.entityId, event]));
    const stationMap = new Map<string, number>();
    const kitchenOrders = activeRecords.map((order): KitchenOrder => {
      const ticket = order.productionTickets[0];
      const event = latestLegacyEvent.get(order.id);
      const status = stageStatus[ticket?.status ?? event?.description ?? ""] ?? order.status;
      const items = order.items.map(item => {
        if (status !== "COLLECTED") stationMap.set(item.product.category, (stationMap.get(item.product.category) ?? 0) + 1);
        const totals = productionTotals(item.productionEvents);
        const quantity = Number(item.quantity);
        return { id: item.id, name: item.product.name, quantity, totalMinor: Number(item.totalMinor), issued: totals.issued, issueRecorded: totals.issueRecorded, difference: totals.issued - quantity };
      });
      const orderedTotal = items.reduce((sum, item) => sum + item.quantity, 0);
      const issuedTotal = items.reduce((sum, item) => sum + item.issued, 0);
      return {
        id: order.id, reference: order.reference, ticket: ticket?.reference ?? null, status,
        outlet: order.outlet.name, location: order.reservation?.room ? `Room ${order.reservation.room.number}` : order.hallBooking?.eventName ?? order.table?.name ?? serviceLocationLabel(order.serviceLocation),
        guest: order.guest?.name ?? null, server: order.staff.name, serverStaffId: order.staff.staffId,
        kitchenStaff: ticket?.events[0]?.employee?.name ?? event?.user?.name ?? null,
        createdAt: order.createdAt.toISOString(), stageAt: (ticket?.updatedAt ?? event?.createdAt)?.toISOString() ?? null, notes: order.specialRequests,
        minutesOpen: Math.max(0, Math.floor((now.getTime() - order.createdAt.getTime()) / 60_000)),
        totalMinor: Number(order.totalMinor), orderedTotal, issuedTotal, issueComplete: items.length > 0 && items.every(item => item.issueRecorded), differenceTotal: issuedTotal - orderedTotal, items,
      };
    });
    const orders = kitchenOrders.filter(order => order.status !== "COLLECTED");
    const completionMinutes = completed.map(ticket=>Math.max(0,(ticket.updatedAt.getTime()-ticket.createdAt.getTime())/60_000));
    const tones = ["gold", "blue", "purple", "green"];
    return {
      connected: true, outlets, selectedOutlet, orders,
      newOrders: orders.filter(order => order.status === "OPEN"), preparing: orders.filter(order => order.status === "SENT_TO_KITCHEN"),
      ready: orders.filter(order => order.status === "READY"), issued: kitchenOrders.filter(order => order.status === "COLLECTED"),
      activeOrders: orders.length, delayedOrders: orders.filter(order => order.minutesOpen > 30).length, completedToday: completed.length,
      averageMinutes: completionMinutes.length ? Math.round(completionMinutes.reduce((sum, value) => sum + value, 0) / completionMinutes.length) : 0,
      onTimePercent: completionMinutes.length ? Math.round(completionMinutes.filter(value => value <= 30).length / completionMinutes.length * 100) : 0,
      stations: [...stationMap].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name, count], index) => ({ name, orders: count, tone: tones[index] })),
    };
  } catch {
    return empty;
  }
}
