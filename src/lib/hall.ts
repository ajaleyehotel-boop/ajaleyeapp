import "server-only";
import { requireOwnerFinancialAccess } from "@/lib/authorization";
import { hallBlocksDates, hallIsBooked, type HallDayBlock } from "@/lib/hall-availability";
import { actorLabel } from "@/lib/manager-activity";
import { prisma } from "@/lib/prisma";

export type HallBookingRecord = {
  id: string;
  reference: string;
  eventName: string;
  clientName: string;
  clientPhone?: string | null;
  clientEmail?: string | null;
  hallId: string;
  hall: string;
  startsAt: string;
  endsAt: string;
  bookingMinor: number;
  receivedMinor: number;
  balanceMinor: number;
  version: number;
  lastModifiedBy?: string;
  status: string;
  payments: { reference: string; amountMinor: number; receivedAt: string; paymentTimeRecorded: boolean }[];
};

type Hall = { id: string; name: string; capacity: number | null; rentalRateMinor: number | null };
const empty = { connected: false, bookedEvents: 0, bookingValueMinor: 0, receivedMinor: 0, outstandingMinor: 0, halls: [] as Hall[], bookings: [] as HallBookingRecord[], bookedDays: [] as number[], blocked: [] as HallDayBlock[] };

export async function getHallOverview(month: string) {
  try {
    const { propertyId } = await requireOwnerFinancialAccess();
    const start = new Date(`${month}-01T00:00:00+01:00`);
    const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
    const end = new Date(start.getTime() + days * 86_400_000);
    const [halls, bookings] = await Promise.all([
      prisma.hall.findMany({
        where: { propertyId, active: true },
        select: { id: true, name: true, capacity: true, rentalRateMinor: true },
        orderBy: { name: "asc" },
      }),
      prisma.hallBooking.findMany({
        where: { propertyId },
        include: {
          hall: { select: { name: true } },
          events: { take:1, orderBy:[{createdAt:"desc"},{id:"desc"}], select:{actor:{select:{name:true,role:true}}} },
          payments: {
            select: { reference: true, amountMinor: true, receivedAt: true, paymentTimeRecorded: true },
            orderBy: [{ receivedAt: "asc" }, { reference: "asc" }],
          },
        },
        orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      }),
    ]);
    const rows: HallBookingRecord[] = bookings.map(booking => {
      const receivedMinor = booking.payments.reduce((sum, payment) => sum + Number(payment.amountMinor), 0);
      const bookingMinor = Number(booking.bookingMinor);
      return {
        id: booking.id, reference: booking.reference, eventName: booking.eventName, clientName: booking.clientName,
        clientPhone: booking.clientPhone, clientEmail: booking.clientEmail,
        hall: booking.hall.name, hallId: booking.hallId, startsAt: booking.startsAt.toISOString(), endsAt: booking.endsAt.toISOString(),
        bookingMinor, receivedMinor, balanceMinor: Math.max(0, bookingMinor - receivedMinor), status: booking.status,
        version: booking.version,
        lastModifiedBy: actorLabel(booking.events[0]?.actor.name??null,booking.events[0]?.actor.role??null),
        payments: booking.payments.map(payment => ({ ...payment, amountMinor: Number(payment.amountMinor), receivedAt: payment.receivedAt.toISOString() })),
      };
    });
    const monthly = rows.filter(booking => {
      const timestamp = Date.parse(booking.startsAt);
      return booking.status !== "CANCELLED" && timestamp >= start.getTime() && timestamp < end.getTime();
    });
    const now = new Date();
    const blocked = bookings.filter(booking => hallBlocksDates(booking, now)).map(booking => ({
      startsAt: booking.startsAt.toISOString(), endsAt: booking.endsAt.toISOString(),
    }));
    return {
      connected: true,
      halls: halls.map(hall => ({ ...hall, rentalRateMinor: hall.rentalRateMinor === null ? null : Number(hall.rentalRateMinor) })),
      bookings: rows,
      bookedEvents: monthly.length,
      bookingValueMinor: monthly.reduce((sum, booking) => sum + booking.bookingMinor, 0),
      receivedMinor: monthly.reduce((sum, booking) => sum + booking.receivedMinor, 0),
      outstandingMinor: monthly.reduce((sum, booking) => sum + booking.balanceMinor, 0),
      blocked,
      bookedDays: Array.from({ length: days }, (_, index) => index + 1).filter(date => {
        const dayStart = new Date(start.getTime() + (date - 1) * 86_400_000);
        return hallIsBooked(dayStart, new Date(dayStart.getTime() + 86_400_000), blocked);
      }),
    };
  } catch {
    return empty;
  }
}
