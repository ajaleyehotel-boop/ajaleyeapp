import "server-only";
import { prisma } from "@/lib/prisma";
import { netOrderMinor } from "@/lib/accounting";
import { requireOwnerFinancialAccess } from "@/lib/authorization";
import {hotelRoomNumbers} from "@/lib/hotel-room-types";

const empty = { connected: false, inHouse: 0, arrivals: 0, departures: 0, occupancyPercent: 0, reservations: [] as { id: string; reference: string; guest: string; phone: string | null; room: string; roomType: string; checkIn: string; checkOut: string; status: string; chargesMinor: number }[], roomTypes: [] as { id: string; name: string }[], occupancy: [] as { name: string; total: number; occupied: number; available: number; percentage: number }[] };

export async function getReservationsOverview(filters: { q?: string; status?: string; roomType?: string } = {}) {
  const owner = await requireOwnerFinancialAccess();
  try {
    const propertyId = owner.propertyId;
    const hotel = await prisma.outlet.findFirst({ where: { propertyId, type: "HOTEL" }, select: { id: true } });
    const roomTypes = await prisma.roomType.findMany({ where: { propertyId }, select: { id: true, name: true }, orderBy: { name: "asc" } });
    if (!hotel) return { ...empty, connected: true, roomTypes };
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const end = new Date(start); end.setDate(end.getDate() + 1);
    const validStatus = ["PENDING", "CONFIRMED", "CHECKED_IN", "CHECKED_OUT", "CANCELLED", "NO_SHOW"].includes(filters.status ?? "") ? filters.status : undefined;
    const validRoomType = roomTypes.some((type) => type.id === filters.roomType) ? filters.roomType : undefined;
    const [allRooms, allReservations, rows] = await Promise.all([
      prisma.room.findMany({ where: { outletId: hotel.id,number:{in:hotelRoomNumbers} }, include: { roomType: true } }),
      prisma.reservation.findMany({ where: { room: { outletId: hotel.id,number:{in:hotelRoomNumbers} }, status: { in: ["CONFIRMED", "CHECKED_IN"] } }, select: { status: true, checkInAt: true, checkOutAt: true } }),
      prisma.reservation.findMany({ where: { room: { outletId: hotel.id,number:{in:hotelRoomNumbers}, ...(validRoomType ? { roomTypeId: validRoomType } : {}) }, ...(validStatus ? { status: validStatus as "PENDING" | "CONFIRMED" | "CHECKED_IN" | "CHECKED_OUT" | "CANCELLED" | "NO_SHOW" } : {}), ...(filters.q ? { OR: [{ reference: { contains: filters.q, mode: "insensitive" } }, { guest: { name: { contains: filters.q, mode: "insensitive" } } }, { guest: { phone: { contains: filters.q } } }, { room: { number: { contains: filters.q } } }] } : {}) }, include: { guest: { select: { name: true, phone: true } }, room: { include: { roomType: true } }, orders: { where: { status: "COMPLETED" }, select: { totalMinor: true, refunds: { select: { amountMinor: true } } } } }, orderBy: { checkInAt: "desc" }, take: 100 }),
    ]);
    const inHouse = allReservations.filter((reservation) => reservation.status === "CHECKED_IN").length;
    const arrivals = allReservations.filter((reservation) => reservation.checkInAt >= start && reservation.checkInAt < end).length;
    const departures = allReservations.filter((reservation) => reservation.checkOutAt >= start && reservation.checkOutAt < end).length;
    const serviceable = allRooms.filter((room) => room.status !== "OUT_OF_SERVICE");
    const occupied = serviceable.filter((room) => room.status === "OCCUPIED").length;
    const occupancy = roomTypes.map((type) => { const rooms = serviceable.filter((room) => room.roomTypeId === type.id); const used = rooms.filter((room) => room.status === "OCCUPIED").length; return { name: type.name, total: rooms.length, occupied: used, available: rooms.filter((room) => room.status === "AVAILABLE").length, percentage: rooms.length ? Math.round(used / rooms.length * 100) : 0 }; });
    return { connected: true, inHouse, arrivals, departures, occupancyPercent: serviceable.length ? Math.round(occupied / serviceable.length * 100) : 0, roomTypes, occupancy, reservations: rows.map((reservation) => ({ id: reservation.id, reference: reservation.reference, guest: reservation.guest.name, phone: reservation.guest.phone, room: reservation.room.number, roomType: reservation.room.roomType.name, checkIn: reservation.checkInAt.toISOString(), checkOut: reservation.checkOutAt.toISOString(), status: reservation.status, chargesMinor: reservation.orders.reduce((sum, order) => sum + Number(netOrderMinor(order)), 0) })) };
  } catch { return empty; }
}
