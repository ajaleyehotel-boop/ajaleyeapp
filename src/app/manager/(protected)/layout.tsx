import { PortalIdleSession } from "@/components/PortalIdleSession";
import { prisma } from "@/lib/prisma";
import { pendingOrderCancellations } from "@/lib/pending-order-cancellations";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authorizationStatus, requireManagerOperationalAccess } from "@/lib/authorization";
import { OwnerConnectionRetry } from "@/components/OwnerConnectionRetry";
import { ManagerShell } from "@/components/ManagerShell";
import { ManagerTaskWorkspace } from "@/components/ManagerTaskWorkspace";
import {LivePortalUpdates} from "@/components/LivePortalUpdates";

export default async function ManagerLayout({children}:{children:React.ReactNode}){let user;try{user=await requireManagerOperationalAccess("manager")}catch(error){if(authorizationStatus(error))redirect("/manager/login");return <OwnerConnectionRetry/>}const [cookieStore, cancellations] = await Promise.all([
    cookies(),
    prisma.auditLog.groupBy({
      by: ["entityId"],
      where: { ...pendingOrderCancellations, propertyId: user.propertyId, entityId: { not: null } },
    }).catch(() => []),
  ]);
  const savedTheme=cookieStore.get("ajaleye-theme")?.value;return <PortalIdleSession portal="manager"><ManagerShell name={user.name} cancellationCount={cancellations.length} initialTheme={savedTheme==="light"?"light":"dark"}><LivePortalUpdates scope="manager"/><ManagerTaskWorkspace/>{children}</ManagerShell></PortalIdleSession>}
