// Hotel inventory supplied by management. Counts are not bookable room records.
// Actual room numbers and nightly rates will be configured separately.
export const hotelRoomTypes = [
  { name: "Standard", count: 8 },
  { name: "Executive", count: 10 },
  { name: "Suite", count: 1 },
] as const;
