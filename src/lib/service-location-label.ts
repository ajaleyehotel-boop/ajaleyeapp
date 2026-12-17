export const barServiceLabel = "Bar Services";
const barAliases = new Set(["BAR", "BAR_SERVICES", "MAIN_BAR", "INDOOR_BAR", "OUTDOOR_BAR", "LOUNGE"]);

export function isBarService(location: string | null | undefined) {
  return Boolean(location && barAliases.has(location.trim().toUpperCase().replace(/[\s-]+/g, "_")));
}

const labels: Record<string, string> = {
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
  if (isBarService(location)) return barServiceLabel;
  return Object.hasOwn(labels, location) ? labels[location] : location;
}

export function sharedBarOutlets<T extends { type: string; code?: string }>(outlets: T[]) {
  const bar = outlets.find(outlet => outlet.type === "BAR" && outlet.code === "BAR")
    ?? outlets.find(outlet => outlet.type === "BAR") ?? outlets.find(outlet => isBarService(outlet.type));
  return outlets.filter(outlet => !isBarService(outlet.type) || outlet === bar);
}

export function barServiceOutletOptions<T extends { id: string; name: string; type: string; code?: string }>(outlets: T[]) {
  return sharedBarOutlets(outlets).map(outlet => isBarService(outlet.type) ? { ...outlet, name: barServiceLabel } : outlet);
}
