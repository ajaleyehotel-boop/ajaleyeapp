import { requireStaffSection } from "@/lib/staff-access";
import { getRedesignOrders } from "@/lib/staff-redesign";
import { prisma } from "@/lib/prisma";
import { LockedSection,StaffRedesignShell } from "@/components/StaffRedesignShell";
import { StaffKitchenRedesign } from "@/components/StaffKitchenRedesign";
export default async function Page(){const{context,allowed}=await requireStaffSection("kitchen");const orders=allowed?await getRedesignOrders(context,"kitchen"):[];const products=allowed?await prisma.product.findMany({where:{propertyId:context.user.propertyId,active:true,productionClass:"FOOD"},select:{id:true,name:true}}):[];const kitchenShiftId=context.shift?.duty==="KITCHEN"&&(context.user.permissions.includes("*")||context.user.permissions.includes("kitchen.record_production"))?context.shift.id:undefined;return <StaffRedesignShell context={context} title="Kitchen Board" subtitle="Monitor and manage all kitchen production.">{allowed?<StaffKitchenRedesign shiftId={kitchenShiftId} orders={orders} products={products}/>:<LockedSection/>}</StaffRedesignShell>}
