import "server-only";
export { stayPin, verifiesStay } from "./room-service-stay-pin";

import { restrictedStationPermissions } from "@/lib/staff-service-rules";

import { guestOrderSource } from "@/lib/room-service-routing";
export { guestOrderSource };
export const roomServiceEmployee = {
  active: true,
  role: "STAFF" as const,
  transactionPinHash: { not: null },
  NOT: { permissions: { hasSome: restrictedStationPermissions } },
};
