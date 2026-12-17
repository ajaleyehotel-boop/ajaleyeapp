import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { OwnerShell } from "@/components/OwnerShell";
import { authorizationStatus, requireOwnerFinancialAccess } from "@/lib/authorization";
import { OwnerConnectionRetry } from "@/components/OwnerConnectionRetry";
import {LivePortalUpdates} from "@/components/LivePortalUpdates";
import { PortalIdleSession } from "@/components/PortalIdleSession";

export default async function ProtectedOwnerLayout({ children }: { children: React.ReactNode }) {
  try {
    await requireOwnerFinancialAccess();
  } catch (error) {
    if (authorizationStatus(error)) redirect("/owner/login");
    return <OwnerConnectionRetry/>;
  }
  const savedTheme = (await cookies()).get("ajaleye-theme")?.value;
  const initialTheme = savedTheme === "light" ? "light" : "dark";
  return <PortalIdleSession portal="owner"><OwnerShell initialTheme={initialTheme}><LivePortalUpdates scope="owner"/>{children}</OwnerShell></PortalIdleSession>;
}
