export type StayWindow = { checkInAt: Date; checkOutAt: Date; status: string };

const DAY = 86_400_000;
const ELIGIBLE = new Set(["CONFIRMED", "CHECKED_IN", "CHECKED_OUT"]);

export function roomNightsWithin(stay: StayWindow, start: Date, end: Date) {
  if (!ELIGIBLE.has(stay.status)) return 0;
  const overlapStart = Math.max(stay.checkInAt.getTime(), start.getTime());
  const overlapEnd = Math.min(stay.checkOutAt.getTime(), end.getTime());
  return Math.max(0, Math.ceil((overlapEnd - overlapStart) / DAY));
}

export function hotelMetricSummary(input: { roomRevenueMinor: number; soldRoomNights: number; totalRooms: number; outOfServiceRooms: number; days: number }) {
  const availableRoomNights = Math.max(0, input.totalRooms - input.outOfServiceRooms) * Math.max(1, input.days);
  const occupancyPercent = availableRoomNights ? Number((input.soldRoomNights / availableRoomNights * 100).toFixed(1)) : 0;
  const adrMinor = input.soldRoomNights ? Math.round(input.roomRevenueMinor / input.soldRoomNights) : 0;
  const revParMinor = availableRoomNights ? Math.round(input.roomRevenueMinor / availableRoomNights) : 0;
  return { availableRoomNights, occupancyPercent, adrMinor, revParMinor };
}
