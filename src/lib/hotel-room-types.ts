// Hotel inventory supplied by management. Counts are not bookable room records.
// Actual room numbers and nightly rates will be configured separately.
export const hotelRoomTypes = [
  { name: "Standard", count: 8 },
  { name: "Executive", count: 10 },
  { name: "Suite", count: 1 },
] as const;

export const hotelRoomNumbers = Array.from({ length: 19 }, (_, index) => String(101 + index));

export function hotelRoomTypeForNumber(number: string) {
  const value = Number(number);
  if (value >= 101 && value <= 108) return "Standard" as const;
  if (value >= 109 && value <= 118) return "Executive" as const;
  if (value === 119) return "Suite" as const;
  return null;
}
