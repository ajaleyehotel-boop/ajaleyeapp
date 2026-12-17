import { netOrderMinor, orderBalance } from "@/lib/accounting";
import { serviceLocationLabel } from "@/lib/service-location-label";
import "server-only";
import { prisma } from "@/lib/prisma";
import { productionTotals } from "@/lib/production-policy";

export type KitchenBoardItem = {
  id: string;
  productId: string;
  name: string;
  category: string;
  ordered: number;
  received: number;
  prepared: number;
  rejected: number;
  extra: number;
  remake: number;
  waste: number;
  issued: number;
  issueRecorded: boolean;
  difference: number;
  lastKitchenEmployee: string | null;
};

export type KitchenBoardTicket = {
  id: string;
  orderId: string;
  reference: string;
  stage: string;
  createdAt: string;
  location: string;
  outlet: string;
  notes: string | null;
  originalServer: { name: string; staffId: string | null };
  currentServer: { name: string; staffId: string | null } | null;
  items: KitchenBoardItem[];
  orderedTotal: number;
  issuedTotal: number;
  differenceTotal: number;
  issueComplete: boolean;
  lastKitchenEmployee: string | null;
  roomCashBalanceMinor?: number;
  roomPaidMinor?: number;
  roomService?: boolean;
  roomDebtRecorded?: boolean;
  cancellationPending?: boolean;
};

export async function getKitchenBoard(propertyId: string): Promise<KitchenBoardTicket[]> {
  const tickets = await prisma.productionTicket.findMany({
    where: {
      propertyId,
      department: "KITCHEN",
      orderId: { not: null },
      order: { is: {
        outlet: { propertyId },
        status: { notIn: ["CANCELLED", "VOIDED"] },
        items: { some: { destination: "KITCHEN", quantity: { gt: 0 } } },
      } },
    },
    select: {
      id: true,
      orderId: true,
      status: true,
      createdAt: true,
      events: {
        orderBy: { occurredAt: "asc" },
        select: { employee: { select: { name: true } } },
      },
      order: {
        select: {
          reference: true,
          serviceType: true, totalMinor: true,
          payments: { include: { refunds: true } }, refunds: true,
          debt: { select: { orderId: true } },
          createdAt: true,
          serviceLocation: true,
          specialRequests: true,
          staff: { select: { name: true, staffId: true } },
          currentServiceEmployee: { select: { name: true, staffId: true } },
          outlet: { select: { name: true } },
          table: { select: { name: true } },
          reservation: { select: { status: true, actualCheckOutAt: true, room: { select: { number: true } } } },
          items: {
            where: { destination: "KITCHEN", quantity: { gt: 0 } },
            orderBy: { id: "asc" },
            select: {
              id: true,
              productId: true,
              quantity: true,
              product: { select: { name: true, category: true } },
              productionEvents: {
                orderBy: { occurredAt: "asc" },
                select: {
                  type: true,
                  quantity: true,
                  employee: { select: { name: true } },
                },
              },
            },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 150,
  });
  const requests = tickets.length ? await prisma.auditLog.findMany({
    where: { propertyId, entityType: "Order", status: "Pending", OR: [
        { action: "REQUEST_CANCELLATION" },
        { action: "REQUEST_ORDER_EDIT", after: { path: ["foodCancellation"], equals: true } },
      ],
      entityId: { in: tickets.flatMap(ticket => ticket.orderId ? [ticket.orderId] : []) } },
    select: { entityId: true },
  }) : [];
  const pendingCancellations = new Set(requests.map(request => request.entityId));

  return tickets.flatMap(ticket => {
    if (!ticket.order || !ticket.orderId) return [];
    const items: KitchenBoardItem[] = ticket.order.items.map(item => {
      const totals = productionTotals(item.productionEvents);
      const ordered = Number(item.quantity);
      return {
        id: item.id,
        productId: item.productId,
        name: item.product.name,
        category: item.product.category,
        ordered,
        ...totals,
        difference: totals.issued - ordered,
        lastKitchenEmployee: item.productionEvents.at(-1)?.employee.name ?? null,
      };
    });
    const orderedTotal = items.reduce((sum, item) => sum + item.ordered, 0);
    const issuedTotal = items.reduce((sum, item) => sum + item.issued, 0);
    const canRecordRoomPayment = ticket.status === "COLLECTED" && ticket.order.serviceType === "ROOM_SERVICE"
      && ticket.order.reservation?.status === "CHECKED_IN" && !ticket.order.reservation.actualCheckOutAt;
    const roomBalance = canRecordRoomPayment ? orderBalance(ticket.order) : 0n;
    return [{
      id: ticket.id,
      orderId: ticket.orderId,
      reference: ticket.order.reference,
      stage: ticket.status,
      ...(pendingCancellations.has(ticket.orderId) ? { cancellationPending: true } : {}),
      ...(ticket.order.serviceType === "ROOM_SERVICE" && ticket.order.reservation ? { roomService: true } : {}),
      ...(canRecordRoomPayment ? {
        roomCashBalanceMinor: Number(roomBalance),
        roomPaidMinor: Math.max(0, Number(netOrderMinor(ticket.order) - roomBalance)),
        roomDebtRecorded: Boolean(ticket.order.debt),
      } : {}),
      createdAt: ticket.order.createdAt.toISOString(),
      location: ticket.order.reservation?.room.number
        ? `Room ${ticket.order.reservation.room.number}`
        : ticket.order.table?.name ?? serviceLocationLabel(ticket.order.serviceLocation),
      outlet: serviceLocationLabel(ticket.order.outlet.name),
      notes: ticket.order.specialRequests,
      originalServer: ticket.order.staff,
      currentServer: ticket.order.currentServiceEmployee,
      items,
      orderedTotal,
      issuedTotal,
      differenceTotal: issuedTotal - orderedTotal,
      issueComplete: items.length > 0 && items.every(item => item.issueRecorded),
      lastKitchenEmployee: ticket.events.at(-1)?.employee.name ?? null,
    }];
  });
}
