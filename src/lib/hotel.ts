import "server-only";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";
import { dashboardBounds, type DashboardRange } from "@/lib/dashboard";
import { netOrderMinor, percentageChange } from "@/lib/accounting";
import { hotelMetricSummary, roomNightsWithin } from "@/lib/hotel-metrics";
import { recordedSalesWindow } from "@/lib/recorded-sales";
import {hotelRoomNumbers} from "@/lib/hotel-room-types";

const DAY = 86_400_000;
const empty = { connected: false, roomTypes: [] as { id: string; name: string }[], occupancyPercent: 0, previousOccupancyPercent: 0, occupancyChange: null as number | null, roomRevenueMinor: 0, previousRevenueMinor: 0, revenueChange: null as number | null, soldRoomNights: 0, previousSoldRoomNights: 0, roomsSoldChange: 0, totalRooms: 0, availableRoomNights: 0, adrMinor: 0, previousAdrMinor: 0, adrChange: null as number | null, revParMinor: 0, roomStatus: { occupied: 0, available: 0, reserved: 0, outOfService: 0, cleaning: 0 }, checkIns: 0, checkOuts: 0, trend: [] as { label: string; occupancyPercent: number }[], roomTypePerformance: [] as { id: string; name: string; rooms: number; percentage: number; revenueMinor: number; soldRoomNights: number }[], recentBookings: [] as { id: string; reference: string; guest: string; room: string; roomType: string; checkIn: string; checkOut: string; status: string; amountMinor: number }[] };

function getLodgingReceipts(outletId: string, start: Date, end: Date, roomTypeId?: string) {
  const window = recordedSalesWindow(start, end);
  return prisma.order.findMany({
    where: { outletId, serviceType: "LODGING", carWash: null, ...window.where,
      reservation: { is: { room: { outletId, ...(roomTypeId ? { roomTypeId } : {}) } } } },
    select: {
      payments: { where: window.payments, select: { amountMinor: true } },
      refunds: { where: window.refunds, select: { amountMinor: true } },
      reservation: { select: { room: { select: { roomTypeId: true } } } },
    },
  });
}

function lodgingRevenue(orders: Awaited<ReturnType<typeof getLodgingReceipts>>) {
  return orders.reduce((total, order) => total + Number(
    order.payments.reduce((paid, payment) => paid + payment.amountMinor, 0n) -
    order.refunds.reduce((refunded, refund) => refunded + refund.amountMinor, 0n),
  ), 0);
}

export async function getHotelPerformance(range: DashboardRange = "today", roomTypeId?: string, from?: Date, to?: Date) {
  try {
    const session = await auth(); const sessionUserId = (session?.user as { id?: string } | undefined)?.id;
    const user = sessionUserId && sessionUserId !== "local-owner" ? await prisma.user.findUnique({ where: { id: sessionUserId }, select: { propertyId: true } }) : null;
    const propertyId = user?.propertyId ?? (await prisma.property.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } }))?.id;
    if (!propertyId) return { ...empty, connected: true };
    const bounds = dashboardBounds(range, from, to); const days = Math.max(1, Math.ceil((bounds.end.getTime() - bounds.start.getTime()) / DAY));
    const hotelOutlet = await prisma.outlet.findFirst({ where: { propertyId, type: "HOTEL" }, select: { id: true } });
    const roomTypes = await prisma.roomType.findMany({ where: { propertyId }, select: { id: true, name: true }, orderBy: { name: "asc" } });
    if (!hotelOutlet) return { ...empty, connected: true, roomTypes };
    const roomTypeWhere = roomTypeId ? { roomTypeId } : {};
    const today = dashboardBounds("today");
    const now = new Date();
    const [rooms, currentStays, previousStays, currentOrders, previousOrders, recentBookings, currentRoomBookings] = await Promise.all([
      prisma.room.findMany({ where: { outletId: hotelOutlet.id,number:{in:hotelRoomNumbers}, ...roomTypeWhere }, include: { roomType: { select: { id: true, name: true } } }, orderBy: { number: "asc" } }),
      prisma.reservation.findMany({ where: { room: { outletId: hotelOutlet.id,number:{in:hotelRoomNumbers}, ...roomTypeWhere }, status: { in: ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT"] }, checkInAt: { lt: bounds.end }, checkOutAt: { gt: bounds.start } }, include: { room: { include: { roomType: true } } } }),
      prisma.reservation.findMany({ where: { room: { outletId: hotelOutlet.id,number:{in:hotelRoomNumbers}, ...roomTypeWhere }, status: { in: ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT"] }, checkInAt: { lt: bounds.previousEnd }, checkOutAt: { gt: bounds.previousStart } }, select: { checkInAt: true, checkOutAt: true, status: true } }),
      getLodgingReceipts(hotelOutlet.id, bounds.start, bounds.end, roomTypeId),
      getLodgingReceipts(hotelOutlet.id, bounds.previousStart, bounds.previousEnd, roomTypeId),
      prisma.reservation.findMany({ where: { room: { outletId: hotelOutlet.id,number:{in:hotelRoomNumbers}, ...roomTypeWhere }, OR: [{ checkInAt: { gte: bounds.start, lt: bounds.end } }, { actualCheckInAt: { gte: bounds.start, lt: bounds.end } }, { actualCheckOutAt: { gte: bounds.start, lt: bounds.end } }] }, include: { guest: { select: { name: true } }, room: { include: { roomType: true } }, orders: { where: { serviceType: "LODGING", carWash: null, status: "COMPLETED" }, select: { totalMinor: true, refunds: { select: { amountMinor: true } } } } }, orderBy: { checkInAt: "desc" }, take: 10 }),
      prisma.reservation.findMany({ where: { room: { outletId: hotelOutlet.id, ...roomTypeWhere }, OR: [{ status: "CHECKED_IN" }, { status: { in: ["PENDING", "CONFIRMED"] }, checkInAt: { lt: today.end }, checkOutAt: { gt: now } }] }, select: { roomId: true, status: true } }),
    ]);
    const checkedInRooms = new Set(currentRoomBookings.filter(booking => booking.status === "CHECKED_IN").map(booking => booking.roomId));
    const reservedRooms = new Set(currentRoomBookings.map(booking => booking.roomId));
    const roomStatuses = rooms.map(room => room.status === "AVAILABLE" && reservedRooms.has(room.id)
      ? checkedInRooms.has(room.id) ? "OCCUPIED" : "RESERVED"
      : room.status);
    const revenue = lodgingRevenue(currentOrders); const previousRevenue = lodgingRevenue(previousOrders);
    const soldRoomNights = currentStays.reduce((sum, stay) => sum + roomNightsWithin(stay, bounds.start, bounds.end), 0); const previousSoldRoomNights = previousStays.reduce((sum, stay) => sum + roomNightsWithin(stay, bounds.previousStart, bounds.previousEnd), 0);
    const outOfService = rooms.filter((room) => room.status === "OUT_OF_SERVICE").length; const metrics = hotelMetricSummary({ roomRevenueMinor: revenue, soldRoomNights, totalRooms: rooms.length, outOfServiceRooms: outOfService, days });
    const previousDays = Math.max(1, Math.ceil((bounds.previousEnd.getTime() - bounds.previousStart.getTime()) / DAY)); const previousMetrics = hotelMetricSummary({ roomRevenueMinor: previousRevenue, soldRoomNights: previousSoldRoomNights, totalRooms: rooms.length, outOfServiceRooms: outOfService, days: previousDays });
    const trend = [];
    const monthly = days > 31;
    const available = Math.max(0, rooms.length - outOfService);
    for (let start = bounds.start; start < bounds.end;) {
      const local = new Date(start.getTime() + 3_600_000);
      const next = monthly
        ? Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 1) - 3_600_000
        : start.getTime() + DAY;
      const end = new Date(Math.min(next, bounds.end.getTime()));
      const occupied = currentStays.reduce((sum, stay) => sum + roomNightsWithin(stay, start, end), 0);
      const capacity = available * ((end.getTime() - start.getTime()) / DAY);
      trend.push({
        label: start.toLocaleDateString("en-NG", { year: "numeric", ...(monthly ? { month: "short" as const } : { day: "2-digit" as const, month: "2-digit" as const }), timeZone: "Africa/Lagos" }),
        occupancyPercent: capacity ? Number((occupied / capacity * 100).toFixed(1)) : 0,
      });
      start = end;
    }
    const roomTypePerformance = roomTypes.map((type) => { const typeRooms = rooms.filter((room) => room.roomType.id === type.id).length; const typeStays = currentStays.filter((stay) => stay.room.roomType.id === type.id); const typeOrders = currentOrders.filter((order) => order.reservation?.room.roomTypeId === type.id); return { id: type.id, name: type.name, rooms: typeRooms, percentage: rooms.length ? Number((typeRooms / rooms.length * 100).toFixed(1)) : 0, revenueMinor: lodgingRevenue(typeOrders), soldRoomNights: typeStays.reduce((sum, stay) => sum + roomNightsWithin(stay, bounds.start, bounds.end), 0) }; }).filter((type) => type.rooms > 0 || type.revenueMinor > 0);
    return { connected: true, roomTypes, occupancyPercent: metrics.occupancyPercent, previousOccupancyPercent: previousMetrics.occupancyPercent, occupancyChange: percentageChange(metrics.occupancyPercent, previousMetrics.occupancyPercent), roomRevenueMinor: revenue, previousRevenueMinor: previousRevenue, revenueChange: percentageChange(revenue, previousRevenue), soldRoomNights, previousSoldRoomNights, roomsSoldChange: soldRoomNights - previousSoldRoomNights, totalRooms: rooms.length, availableRoomNights: metrics.availableRoomNights, adrMinor: metrics.adrMinor, previousAdrMinor: previousMetrics.adrMinor, adrChange: percentageChange(metrics.adrMinor, previousMetrics.adrMinor), revParMinor: metrics.revParMinor, roomStatus: { occupied: roomStatuses.filter(status => status === "OCCUPIED").length, available: roomStatuses.filter(status => status === "AVAILABLE").length, reserved: roomStatuses.filter(status => status === "RESERVED").length, outOfService, cleaning: roomStatuses.filter(status => status === "CLEANING").length }, checkIns: currentStays.filter((stay) => stay.actualCheckInAt && stay.actualCheckInAt >= bounds.start && stay.actualCheckInAt < bounds.end).length, checkOuts: currentStays.filter((stay) => stay.actualCheckOutAt && stay.actualCheckOutAt >= bounds.start && stay.actualCheckOutAt < bounds.end).length, trend, roomTypePerformance, recentBookings: recentBookings.map((booking) => ({ id: booking.id, reference: booking.reference, guest: booking.guest.name, room: booking.room.number, roomType: booking.room.roomType.name, checkIn: booking.checkInAt.toISOString(), checkOut: booking.checkOutAt.toISOString(), status: booking.status, amountMinor: booking.orders.reduce((sum, order) => sum + Number(netOrderMinor(order)), 0) })) };
  } catch { return empty; }
}
