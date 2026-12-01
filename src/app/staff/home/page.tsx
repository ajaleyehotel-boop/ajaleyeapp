import { requireStaffSection } from "@/lib/staff-access";
import { getRedesignOrders } from "@/lib/staff-redesign";
import { prisma } from "@/lib/prisma";
import { StaffRedesignShell } from "@/components/StaffRedesignShell";
import { StaffHomeRedesign } from "@/components/StaffRedesignUI";
export default async function Page(){
  const {context}=await requireStaffSection("home");
  const activityFilter={propertyId:context.user.propertyId,...(context.user.permissions.includes("pos.login")?{after:{path:["posAccountId"],equals:context.user.id}}:{userId:context.user.id}),...(context.shift?{createdAt:{gte:new Date(context.shift.startedAt)}}:{})};
  const [orders,activity,shiftActivity]=await Promise.all([
    context.allowed.includes("orders")?getRedesignOrders(context):Promise.resolve([]),
    prisma.auditLog.findMany({where:activityFilter,orderBy:{createdAt:"desc"},take:6,select:{id:true,description:true,createdAt:true}}),
    context.shift?prisma.auditLog.count({where:activityFilter}):Promise.resolve(0),
  ]);
  return <StaffRedesignShell context={context} title="Staff Operations" subtitle="Home. Personalized order-taking duty dashboard."><StaffHomeRedesign orders={orders} activity={activity.map(a=>({id:a.id,description:a.description,at:a.createdAt.toISOString()}))} clarifications={context.clarifications} canOrder={context.allowed.includes("new")} serviceArea={context.shift?.outlet.name} hasShift={Boolean(context.shift)} shiftActivity={shiftActivity}/></StaffRedesignShell>;
}
