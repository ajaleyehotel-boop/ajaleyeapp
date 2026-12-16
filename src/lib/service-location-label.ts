const labels: Record<string, string> = {
  INDOOR_BAR: "Bar Services",
  OUTDOOR_BAR: "Bar Services",
  BAR: "Bar Services",
  LOUNGE: "Bar Services",
  WALK_IN: "Walk-in / Takeaway",
  ROOM: "Room service",
  ROOM_SERVICE: "Room service",
  DINE_IN: "Dine-in",
  CAR_WASH: "Car Wash",
  HALL: "Hall event",
  KITCHEN: "Kitchen",
  RECEPTION: "Reception",
};

export function serviceLocationLabel(location: string | null | undefined, fallback = "Walk-in") {
  if (!location) return fallback;
  return Object.hasOwn(labels, location) ? labels[location] : location;
}
