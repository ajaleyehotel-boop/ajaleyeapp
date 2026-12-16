import { requireStaffSection } from "@/lib/staff-access";
import { getRedesignOrders } from "@/lib/staff-redesign";
import { LockedSection,StaffRedesignShell } from "@/components/StaffRedesignShell";
import { StaffOrdersRedesign } from "@/components/StaffRedesignUI";
import { remainingData } from "@/lib/staff-remaining";
export default async function Page(){const{context,allowed}=await requireStaffSection("orders");const orders=allowed?await getRedesignOrders(context,"pos"):[];const checkout=allowed?await remainingData("pos",context,false,orders.filter(order=>!order.awaitingForward).map(order=>order.id)):undefined;return <StaffRedesignShell context={context} title="Orders" subtitle="Track staff orders, production progress and payment status.">{allowed?<StaffOrdersRedesign orders={orders} checkout={checkout} canForwardGuestOrders={context.allowed.includes("reception")}/>:<LockedSection/>}</StaffRedesignShell>}
