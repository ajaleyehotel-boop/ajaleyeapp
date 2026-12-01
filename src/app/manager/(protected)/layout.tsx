import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireManagerOperationalAccess } from "@/lib/authorization";
import { ManagerShell } from "@/components/ManagerShell";
import { ManagerTaskWorkspace } from "@/components/ManagerTaskWorkspace";
import {LivePortalUpdates} from "@/components/LivePortalUpdates";

export default async function ManagerLayout({children}:{children:React.ReactNode}){let user;try{user=await requireManagerOperationalAccess()}catch{redirect("/manager/login")}const savedTheme=(await cookies()).get("ajaleye-theme")?.value;return <ManagerShell name={user.name} initialTheme={savedTheme==="light"?"light":"dark"}><LivePortalUpdates scope="manager"/>{children}<ManagerTaskWorkspace/></ManagerShell>}
