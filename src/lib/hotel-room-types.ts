export const hotelRoomNumbers = [...Array.from({ length: 19 }, (_, index) => String(101 + index)), "Suite"];

export function roomDisplayLabel(number: string, displayName?: string | null) {
  return displayName || (/^\d+$/.test(number) ? `Room ${number}` : number);
}
export const defaultRoomRatesMinor = { Standard: 1_000_000, Executive: 2_000_000, Suite: 5_000_000 } as const;

export function hotelRoomTypeForNumber(number: string) {
  if (!hotelRoomNumbers.includes(number)) return null;
  const value = Number(number);
  if ((value >= 101 && value <= 105) || (value >= 110 && value <= 115)) return "Executive" as const;
  if (value === 119 || number === "Suite") return "Suite" as const;
  return "Standard" as const;
}

export const hotelRoomTypes = (["Standard", "Executive", "Suite"] as const).map(name => ({
  name,
  count: hotelRoomNumbers.filter(number => hotelRoomTypeForNumber(number) === name).length,
}));
