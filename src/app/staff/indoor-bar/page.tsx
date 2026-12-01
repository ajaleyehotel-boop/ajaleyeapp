import { requireStaffSection } from "@/lib/staff-access";
import { getRedesignOrders,getServiceTables,getServiceStock } from "@/lib/staff-redesign";
import { LockedSection,StaffRedesignShell } from "@/components/StaffRedesignShell";
import { StaffServiceRedesign } from "@/components/StaffServiceRedesign";
export default async function Page(){const{context,allowed}=await requireStaffSection("indoor-bar");const[orders,tables,stock]=allowed?await Promise.all([getRedesignOrders(context,"service","BAR"),getServiceTables(context,"BAR"),getServiceStock(context,"BAR")]):[[],[],[]];return <StaffRedesignShell context={context} title="Staff Operations" subtitle="Indoor Bar Service. Manage orders and service without table numbers.">{allowed?<StaffServiceRedesign kind="Indoor Bar" orders={orders} tables={tables} stock={stock}/>:<LockedSection/>}</StaffRedesignShell>}
