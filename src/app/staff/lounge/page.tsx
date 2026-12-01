import { requireStaffSection } from "@/lib/staff-access";
import { getRedesignOrders,getServiceTables,getServiceStock } from "@/lib/staff-redesign";
import { LockedSection,StaffRedesignShell } from "@/components/StaffRedesignShell";
import { StaffServiceRedesign } from "@/components/StaffServiceRedesign";
export default async function Page(){const{context,allowed}=await requireStaffSection("lounge");const[orders,tables,stock]=allowed?await Promise.all([getRedesignOrders(context,"service","LOUNGE"),getServiceTables(context,"LOUNGE"),getServiceStock(context,"LOUNGE")]):[[],[],[]];return <StaffRedesignShell context={context} title="Staff Operations" subtitle="Lounge Service. Deliver exceptional guest experiences.">{allowed?<StaffServiceRedesign kind="Lounge" orders={orders} tables={tables} stock={stock}/>:<LockedSection/>}</StaffRedesignShell>}
