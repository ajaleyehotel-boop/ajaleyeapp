import "server-only";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";

const empty = { connected: false, bookedEvents: 0, bookingValueMinor: 0, receivedMinor: 0, outstandingMinor: 0, halls: [] as { id: string; name: string; capacity: number | null; rentalRateMinor: number | null }[], bookings: [] as { id: string; reference: string; eventName: string; clientName: string; hall: string; startsAt: string; endsAt: string; bookingMinor: number; receivedMinor: number; balanceMinor: number; status: string }[], bookedDays: [] as number[] };

export async function getHallOverview(month?: string, q?: string, hallId?: string) {
  try {
    const session = await auth();
    const userId = (session?.user as { id?: string } | undefined)?.id;
    const user = userId && userId !== "local-owner" ? await prisma.user.findUnique({ where: { id: userId }, select: { propertyId: true } }) : null;
    const propertyId = user?.propertyId ?? (await prisma.property.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } }))?.id;
    if (!propertyId) return { ...empty, connected: true };
    const parsedMonth = /^\d{4}-\d{2}$/.test(month ?? "") ? month! : new Date().toISOString().slice(0, 7);
    const start = new Date(`${parsedMonth}-01T00:00:00.000Z`);
    const end = new Date(start); end.setUTCMonth(end.getUTCMonth() + 1);
    const halls = await prisma.hall.findMany({ where: { propertyId, active: true }, select: { id: true, name: true, capacity: true, rentalRateMinor: true }, orderBy: { name: "asc" } });
    const selectedHall = hallId && halls.some((hall) => hall.id === hallId) ? hallId : undefined;
    const bookings = await prisma.hallBooking.findMany({ where: { propertyId, startsAt: { gte: start, lt: end }, status: { not: "CANCELLED" }, ...(selectedHall ? { hallId: selectedHall } : {}), ...(q ? { OR: [{ eventName: { contains: q, mode: "insensitive" } }, { clientName: { contains: q, mode: "insensitive" } }, { reference: { contains: q, mode: "insensitive" } }] } : {}) }, include: { hall: { select: { name: true } }, payments: { select: { amountMinor: true } } }, orderBy: { startsAt: "asc" } });
    const rows = bookings.map((booking) => { const receivedMinor = booking.payments.reduce((sum, payment) => sum + Number(payment.amountMinor), 0); const bookingMinor = Number(booking.bookingMinor); return { id: booking.id, reference: booking.reference, eventName: booking.eventName, clientName: booking.clientName, hall: booking.hall.name, startsAt: booking.startsAt.toISOString(), endsAt: booking.endsAt.toISOString(), bookingMinor, receivedMinor, balanceMinor: Math.max(0, bookingMinor - receivedMinor), status: booking.status }; });
    const bookingValueMinor = rows.reduce((sum, booking) => sum + booking.bookingMinor, 0);
    const receivedMinor = rows.reduce((sum, booking) => sum + booking.receivedMinor, 0);
    return { connected: true, halls: halls.map((hall) => ({ ...hall, rentalRateMinor: hall.rentalRateMinor === null ? null : Number(hall.rentalRateMinor) })), bookings: rows, bookedEvents: rows.length, bookingValueMinor, receivedMinor, outstandingMinor: Math.max(0, bookingValueMinor - receivedMinor), bookedDays: [...new Set(rows.map((booking) => new Date(booking.startsAt).getUTCDate()))] };
  } catch { return empty; }
}
