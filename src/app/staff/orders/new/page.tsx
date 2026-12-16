import { requireStaffSection } from "@/lib/staff-access";
import { getNewStaffOrderData } from "@/lib/new-staff-order";
import { LockedSection,StaffRedesignShell } from "@/components/StaffRedesignShell";
import { StaffNewOrderRedesign } from "@/components/StaffNewOrderRedesign";
export default async function Page(){const{context,allowed}=await requireStaffSection("new");const data=allowed?await getNewStaffOrderData():null;return <StaffRedesignShell context={context} title="Staff Operations" subtitle="Manage orders, service delivery and daily operations.">{allowed&&data?<StaffNewOrderRedesign context={context} products={data.products} rooms={data.roomOptions} tables={data.tables}/>:<LockedSection/>}</StaffRedesignShell>}
