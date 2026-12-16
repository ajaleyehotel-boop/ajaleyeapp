import { RoomServiceDrinkQueue } from "@/components/RoomServiceDrinkQueue";
import { requireStaffSection } from "@/lib/staff-access";
import { getRedesignOrders,getServiceTables,getServiceStock } from "@/lib/staff-redesign";
import { LockedSection,StaffRedesignShell } from "@/components/StaffRedesignShell";
import { remainingData } from "@/lib/staff-remaining";
import { StaffServiceRedesign } from "@/components/StaffServiceRedesign";
export default async function Page(){const{context,allowed}=await requireStaffSection("indoor-bar");const[orders,tables,stock]=allowed?await Promise.all([getRedesignOrders(context,"service","BAR"),getServiceTables(context,"BAR"),getServiceStock(context,"BAR")]):[[],[],[]];const checkout=allowed&&context.allowed.includes("pos")?await remainingData("pos",context,false,orders.map(order=>order.id)):undefined;return <StaffRedesignShell context={context} title="Staff Operations" subtitle="Bar Services. Manage orders, service and payments.">{allowed?<><RoomServiceDrinkQueue propertyId={context.user.propertyId}/><StaffServiceRedesign kind="Bar Services" orders={orders} tables={tables} stock={stock} checkout={checkout}/></>:<LockedSection/>}</StaffRedesignShell>}
