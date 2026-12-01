import "./staff-shell.css";
import "./staff-brand-fix.css";
import "./staff-new-order-shell.css";
import "./navigation-loading.css";
import { StaffWorkspaceProvider } from "@/components/StaffWorkspaceProvider";
import {LivePortalUpdates} from "@/components/LivePortalUpdates";
export default function StaffLayout({children}:{children:React.ReactNode}){return <StaffWorkspaceProvider><LivePortalUpdates scope="staff"/>{children}</StaffWorkspaceProvider>}
