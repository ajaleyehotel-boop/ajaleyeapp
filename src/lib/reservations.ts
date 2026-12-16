import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { reservationDateFilter, type ReservationDateParams } from "@/lib/reservation-dates";
import { businessRangeBounds } from "@/lib/date-range";
import { lodgingNights,lodgingPaymentStatus,recordedLateCheckout } from "@/lib/lodging-amenities";
import { netOrderMinor } from "@/lib/accounting";
import { requireManagerOperationalAccess, requireOwnerFinancialAccess } from "@/lib/authorization";
import {hotelRoomNumbers} from "@/lib/hotel-room-types";

const pageSize = 100;

const empty = { connected: false, total: 0, page: 1, pages: 1, pageOffset: 0, inHouse: 0, arrivals: 0, departures: 0, occupancyPercent: 0, reservations: [] as { id: string; reference: string; guest: string; phone: string | null; room: string; roomType: string; checkIn: string; checkOut: string; actualCheckOut: string | null; lateCheckoutCharge: ReturnType<typeof recordedLateCheckout>; status: string; chargesMinor: number; lodgingPaidMinor:number; lodgingDueMinor:number }[], roomTypes: [] as { id: string; name: string }[], occupancy: [] as { name: string; total: number; occupied: number; available: number; percentage: number }[] };

export async function getReservationsOverview(filters: ReservationDateParams & { q?: string; status?: string; roomType?: string; page?: number } = {}, portal: "owner" | "manager" = "owner") {
  const account = portal === "owner" ? await requireOwnerFinancialAccess() : await requireManagerOperationalAccess("manager");
  try {
    const propertyId = account.propertyId;
    const hotel = await prisma.outlet.findFirst({ where: { propertyId, type: "HOTEL" }, select: { id: true } });
    const roomTypes = await prisma.roomType.findMany({ where: { propertyId }, select: { id: true, name: true }, orderBy: { name: "asc" } });
    if (!hotel) return { ...empty, connected: true, roomTypes };
    const now = new Date();
    const {start,end} = businessRangeBounds("today",undefined,undefined,now);
    const { checkInAt } = reservationDateFilter(filters,now);
    const validStatus = ["PENDING", "CONFIRMED", "CHECKED_OUT", "CANCELLED", "NO_SHOW"].includes(filters.status ?? "") ? filters.status : undefined;
    const validRoomType = roomTypes.some((type) => type.id === filters.roomType) ? filters.roomType : undefined;
    const where: Prisma.ReservationWhereInput = {
      checkInAt,
      room: { outletId: hotel.id, number: { in: hotelRoomNumbers }, ...(validRoomType ? { roomTypeId: validRoomType } : {}) },
      status: validStatus ? validStatus as Prisma.EnumReservationStatusFilter["equals"] : { not: "CHECKED_IN" },
      ...(filters.q ? { OR: [
        { reference: { contains: filters.q, mode: "insensitive" } },
        { guest: { name: { contains: filters.q, mode: "insensitive" } } },
        { guest: { phone: { contains: filters.q } } },
        { room: { number: { contains: filters.q } } },
      ] } : {}),
    };
    const [allRooms, allReservations, total] = await Promise.all([
      prisma.room.findMany({ where: { outletId: hotel.id, number: { in: hotelRoomNumbers } }, include: { roomType: true } }),
      prisma.reservation.findMany({ where: { room: { outletId: hotel.id, number: { in: hotelRoomNumbers } }, status: { in: ["CONFIRMED", "CHECKED_IN"] } }, select: { status: true, checkInAt: true, checkOutAt: true } }),
      prisma.reservation.count({ where }),
    ]);
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(pages, Math.max(1, filters.page ?? 1));
    const rows = total ? await prisma.reservation.findMany({
      where,
      include: {
        guest: { select: { name: true, phone: true } },
        room: { include: { roomType: true } },
        orders: { where: { OR:[{status:"COMPLETED"},{status:"OPEN",serviceType:"LODGING"}] },
          select: { status:true,serviceType:true,idempotencyKey:true,totalMinor:true,
            payments:{select:{method:true,status:true,amountMinor:true,refunds:{select:{amountMinor:true}}}},
            refunds:{select:{amountMinor:true}} } },
      },
      orderBy: [{ checkInAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize,
    }) : [];
    const inHouse = allReservations.filter((reservation) => reservation.status === "CHECKED_IN").length;
    const arrivals = allReservations.filter((reservation) => reservation.checkInAt >= start && reservation.checkInAt < end).length;
    const departures = allReservations.filter((reservation) => reservation.checkOutAt >= start && reservation.checkOutAt < end).length;
    const serviceable = allRooms.filter((room) => room.status !== "OUT_OF_SERVICE");
    const occupied = serviceable.filter((room) => room.status === "OCCUPIED").length;
    const occupancy = roomTypes.map((type) => { const rooms = serviceable.filter((room) => room.roomTypeId === type.id); const used = rooms.filter((room) => room.status === "OCCUPIED").length; return { name: type.name, total: rooms.length, occupied: used, available: rooms.filter((room) => room.status === "AVAILABLE").length, percentage: rooms.length ? Math.round(used / rooms.length * 100) : 0 }; });
    return { connected: true, total, page, pages, pageOffset: (page - 1) * pageSize, inHouse, arrivals, departures, occupancyPercent: serviceable.length ? Math.round(occupied / serviceable.length * 100) : 0, roomTypes, occupancy, reservations: rows.map((reservation) => { const lodging=lodgingPaymentStatus(reservation.orders); return ({ id: reservation.id, reference: reservation.reference, guest: reservation.guest.name, phone: reservation.guest.phone, room: reservation.room.number, roomType: reservation.room.roomType.name, checkIn: reservation.checkInAt.toISOString(), checkOut: reservation.checkOutAt.toISOString(), actualCheckOut: reservation.actualCheckOutAt?.toISOString()??null, lateCheckoutCharge: recordedLateCheckout(reservation.orders,reservation.id,reservation.checkOutAt,reservation.actualCheckOutAt), status: reservation.status, chargesMinor: reservation.orders.reduce((sum, order) => sum + Number(netOrderMinor(order)), 0),lodgingPaidMinor:Number(lodging.paidMinor),lodgingDueMinor:["PENDING","CONFIRMED"].includes(reservation.status)
      ?Math.max(0,Number((lodging.recorded?lodging.billedMinor:reservation.room.roomType.baseRateMinor*
        BigInt(lodgingNights(reservation.checkInAt,reservation.checkOutAt)))-lodging.paidMinor))
      :Math.max(0,Number(lodging.billedMinor-lodging.paidMinor)) }); }) };
  } catch { return empty; }
}
