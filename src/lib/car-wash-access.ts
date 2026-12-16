import "server-only";

import { AuthorizationError, requireManagerOperationalAccess, requireOwnerFinancialAccess } from "@/lib/authorization";
import { getStaffContext } from "@/lib/staff-access";
import type { CarWashPortal } from "@/lib/car-wash-policy";

export async function carWashAccess(portal: CarWashPortal) {
  if (portal === "staff") {
    const context = await getStaffContext();
    if (!context) throw new AuthorizationError("UNAUTHENTICATED");
    if (!context.allowed.includes("car-wash")) throw new AuthorizationError("FORBIDDEN");
    return { propertyId: context.user.propertyId, staffContext: context, managerId: null };
  }

  const account = portal === "owner"
    ? await requireOwnerFinancialAccess()
    : await requireManagerOperationalAccess("manager");
  return { propertyId: account.propertyId, managerId: account.id, staffContext: null, managementRole: account.role };
}
