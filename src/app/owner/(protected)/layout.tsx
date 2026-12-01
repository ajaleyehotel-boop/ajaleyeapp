import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { OwnerShell } from "@/components/OwnerShell";
import { requireOwnerFinancialAccess } from "@/lib/authorization";
import {LivePortalUpdates} from "@/components/LivePortalUpdates";

export default async function ProtectedOwnerLayout({ children }: { children: React.ReactNode }) {
  try { await requireOwnerFinancialAccess(); } catch { redirect("/owner/login"); }
  const savedTheme = (await cookies()).get("ajaleye-theme")?.value;
  const initialTheme = savedTheme === "light" ? "light" : "dark";
  return <OwnerShell initialTheme={initialTheme}><LivePortalUpdates scope="owner-operational"/><LivePortalUpdates scope="owner-financial"/>{children}</OwnerShell>;
}
