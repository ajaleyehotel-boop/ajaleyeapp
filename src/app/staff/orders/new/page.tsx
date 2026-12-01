import { requireStaffSection } from "@/lib/staff-access";
import { getNewStaffOrderData } from "@/lib/new-staff-order";
import { prisma } from "@/lib/prisma";
import { LockedSection,StaffRedesignShell } from "@/components/StaffRedesignShell";
import { StaffNewOrderRedesign } from "@/components/StaffNewOrderRedesign";
export default async function Page(){const{context,allowed}=await requireStaffSection("new");const data=allowed?await getNewStaffOrderData():null;const halls=allowed?await prisma.hallBooking.findMany({where:{propertyId:context.user.propertyId,status:"CONFIRMED"},select:{id:true,eventName:true}}):[];return <StaffRedesignShell context={context} title="Staff Operations" subtitle="Manage orders, service delivery and daily operations.">{allowed&&data?<StaffNewOrderRedesign context={context} products={data.products} tables={data.tables as {id:string;name:string;outlet:{type:string}}[]} rooms={data.rooms} halls={halls}/>:<LockedSection/>}</StaffRedesignShell>}
