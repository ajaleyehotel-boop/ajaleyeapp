import { requireStaffSection } from "@/lib/staff-access";
import { getRedesignOrders } from "@/lib/staff-redesign";
import { prisma } from "@/lib/prisma";
import { StaffRedesignShell } from "@/components/StaffRedesignShell";
import { StaffHomeRedesign } from "@/components/StaffRedesignUI";
export default async function Page(){
  const {context}=await requireStaffSection("home");
  const activityFilter={propertyId:context.user.propertyId,after:{path:["posAccountId"],equals:context.user.id}};
  const [orders,activity]=await Promise.all([
    context.allowed.includes("orders")?getRedesignOrders(context):Promise.resolve([]),
    prisma.auditLog.findMany({where:activityFilter,orderBy:{createdAt:"desc"},take:6,select:{id:true,description:true,createdAt:true}}),
  ]);
  return <StaffRedesignShell context={context} title="Staff Operations" subtitle="Shared POS centre. Every protected action verifies an individual staff member."><StaffHomeRedesign orders={orders} activity={activity.map(a=>({id:a.id,description:a.description,at:a.createdAt.toISOString()}))} clarifications={context.clarifications} canOrder={context.allowed.includes("new")} serviceArea={context.user.name}/></StaffRedesignShell>;
}
