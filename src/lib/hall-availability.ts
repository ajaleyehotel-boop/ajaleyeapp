import type { Prisma } from "@prisma/client";

const hour = 3_600_000;
const day = 24 * hour;
const bookedStatuses = ["CONFIRMED", "COMPLETED"] as const;
export const hallBookedMessage = "The hall is already booked or on hold for at least one of those dates.";

export type HallDayBlock = { startsAt: string; endsAt: string };

export function hallDayRange(start: Date, end: Date) {
  const first = Math.floor((start.getTime() + hour) / day) * day - hour;
  const afterLast = Math.ceil((end.getTime() + hour) / day) * day - hour;
  return { start: new Date(first), end: new Date(afterLast) };
}

export function hallDateKey(date: Date) {
  return new Date(date.getTime() + hour).toISOString().slice(0, 10);
}

export function hallDailyWindow(date: string, days: number) {
  const start = new Date(`${date}T00:00:00+01:00`);
  const end = new Date(start.getTime() + days * day);
  if (!Number.isSafeInteger(days) || days < 1 || !Number.isFinite(end.getTime()) || !Number.isFinite(start.getTime()) || hallDateKey(start) !== date) return null;
  return { start, end };
}

export function hallDaysBooked(start: Date, end: Date) {
  const range = hallDayRange(start, end);
  return Math.round((range.end.getTime() - range.start.getTime()) / day);
}

export function hallIsBooked(startsAt: Date, endsAt: Date, booked: HallDayBlock[]) {
  const days = hallDayRange(startsAt, endsAt);
  return booked.some(slot => Date.parse(slot.startsAt) < days.end.getTime() && Date.parse(slot.endsAt) > days.start.getTime());
}

export function hallBlocksDates(booking: { status: string; holdExpiresAt: Date | null }, now: Date) {
  return bookedStatuses.some(status => status === booking.status) ||
    (booking.status === "TENTATIVE" && !!booking.holdExpiresAt && booking.holdExpiresAt > now);
}

export async function ensureHallDatesAvailable(
  tx: Prisma.TransactionClient, hallId: string, startsAt: Date, endsAt: Date, ignoreId?: string,
) {
  const dates = hallDayRange(startsAt, endsAt);
  const booking = await tx.hallBooking.findFirst({
    where: {
      hallId,
      ...(ignoreId ? { id: { not: ignoreId } } : {}),
      startsAt: { lt: dates.end },
      endsAt: { gt: dates.start },
      OR: [
        { status: { in: [...bookedStatuses] } },
        { status: "TENTATIVE", holdExpiresAt: { gt: new Date() } },
      ],
    },
    select: { id: true },
  });
  if (booking) throw new Error(hallBookedMessage);
}
