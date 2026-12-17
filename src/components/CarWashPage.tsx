import { redirect } from "next/navigation";
import { CarWashPortal } from "@/components/CarWashPortal";
import { PortalIdleSession } from "@/components/PortalIdleSession";
import { authorizationStatus } from "@/lib/authorization";
import { carWashAccess } from "@/lib/car-wash-access";
import { getCarWashData, type CarWashData } from "@/lib/car-wash-data";
import type { CarWashPortal as Portal } from "@/lib/car-wash-policy";

export async function CarWashPage({ portal, showHandover }: { portal: Portal; showHandover?: boolean }) {
  let data: CarWashData | null;
  let cacheScope: string | undefined;
  let canManageStock = false;
  try {
    const { propertyId, managerId, managementRole } = await carWashAccess(portal);
    canManageStock = portal === "manager" && managementRole === "MANAGER";
    if (managerId) cacheScope = `${propertyId}:${managerId}`;
    data = await getCarWashData(propertyId, !!managerId, "today");
  } catch (error) {
    if (authorizationStatus(error)) redirect(portal === "staff" ? "/car-wash/login" : `/${portal}/login`);
    data = null;
  }
  const register = <CarWashPortal showHandover={showHandover} portal={portal} initial={data} cacheScope={cacheScope} canManageStock={canManageStock}/>;
  return portal === "staff" ? <PortalIdleSession portal="car-wash">{register}</PortalIdleSession> : register;
}
