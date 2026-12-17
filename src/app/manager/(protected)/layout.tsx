import { PortalIdleSession } from "@/components/PortalIdleSession";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authorizationStatus, requireManagerOperationalAccess } from "@/lib/authorization";
import { OwnerConnectionRetry } from "@/components/OwnerConnectionRetry";
import { ManagerShell } from "@/components/ManagerShell";
import { ManagerTaskWorkspace } from "@/components/ManagerTaskWorkspace";
import {LivePortalUpdates} from "@/components/LivePortalUpdates";

export default async function ManagerLayout({children}:{children:React.ReactNode}){let user;try{user=await requireManagerOperationalAccess("manager")}catch(error){if(authorizationStatus(error))redirect("/manager/login");return <OwnerConnectionRetry/>}const savedTheme=(await cookies()).get("ajaleye-theme")?.value;return <PortalIdleSession portal="manager"><ManagerShell name={user.name} initialTheme={savedTheme==="light"?"light":"dark"}><LivePortalUpdates scope="manager"/><ManagerTaskWorkspace/>{children}</ManagerShell></PortalIdleSession>}
