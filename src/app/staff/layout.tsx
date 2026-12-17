import type { Metadata } from "next";
import "./staff-shell.css";
import "./staff-brand-fix.css";
import "./staff-new-order-shell.css";
import "./navigation-loading.css";
import { StaffWorkspaceProvider } from "@/components/StaffWorkspaceProvider";
import { StaffFoodReadyAlert } from "@/components/StaffFoodReadyAlert";
import {LivePortalUpdates} from "@/components/LivePortalUpdates";
export const metadata: Metadata = { title: "Ajaleye Staff Portal", manifest: "/staff.webmanifest" };
export default function StaffLayout({children}:{children:React.ReactNode}){return <StaffWorkspaceProvider><LivePortalUpdates scope="staff"/><StaffFoodReadyAlert/>{children}</StaffWorkspaceProvider>}
