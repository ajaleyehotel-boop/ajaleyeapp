import { requireStaffSection } from "@/lib/staff-access";
import { getRedesignOrders } from "@/lib/staff-redesign";
import { LockedSection,StaffRedesignShell } from "@/components/StaffRedesignShell";
import { StaffOrdersRedesign } from "@/components/StaffRedesignUI";
export default async function Page(){const{context,allowed}=await requireStaffSection("orders");const orders=allowed?await getRedesignOrders(context,context.user.permissions.includes("pos.login")?"pos":"mine"):[];return <StaffRedesignShell context={context} title="Orders" subtitle="Track staff orders, production progress and payment status.">{allowed?<StaffOrdersRedesign orders={orders}/>:<LockedSection/>}</StaffRedesignShell>}
