export const assetConditions = ["Usable", "Damaged", "Under repair"] as const;
export const assetLocations = ["Kitchen", "Reception", "Hall", "Hotel", "Housekeeping Store", "Restaurant", "Bar", "Laundry"] as const;

export function assetLocationLabel(location: string) {
  return ["rooms", "hotel"].includes(location.trim().toLowerCase()) ? "Hotel" : location;
}

export type AssetEntry = {
  id: string;
  assetId: string;
  version: number;
  location: string;
  condition: string;
  quantity: number;
  asset: { archivedAt: string | null; name: string; category: string | null; unit: string; tag: string | null; notes: string | null };
};
export type AssetHistory = {
  id: string;
  actorName: string;
  kind: string;
  fromLocation: string | null;
  toLocation: string;
  fromCondition: string | null;
  toCondition: string;
  quantity: number;
  beforeCount: number | null;
  afterCount: number | null;
  reason: string | null;
  createdAt: string;
};
