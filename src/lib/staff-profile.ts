import "server-only";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";
import { DUTIES } from "@/lib/staff-shift";

const permissionLabels: Record<string,string> = { "order.create":"Create orders", "order.view_assigned":"View assigned orders", "order.cancel_request":"Request cancellation", "payment.reception":"Take reception payments", "payment.indoor_bar":"Take indoor bar payments", "payment.lounge":"Take lounge payments", "kitchen.record_production":"Record kitchen production", "shift.open":"Open own shift", "shift.close":"Close own shift", "variance.explain":"Submit clarification" };

export async function getStaffProfile(){
  const session=await auth("staff");const userId=(session?.user as {id?:string}|undefined)?.id;
  if(!userId||userId==="local-owner")return null;
  const user=await prisma.user.findUnique({where:{id:userId},select:{id:true,name:true,email:true,staffId:true,role:true,active:true,permissions:true,lastLoginAt:true,outlets:{select:{outlet:{select:{id:true,name:true,type:true,code:true}}}},shifts:{where:{endedAt:null},orderBy:{startedAt:"desc"},take:1,select:{id:true,duty:true,terminalId:true,startedAt:true,outlet:{select:{id:true,name:true}}}}}});
  if(!user?.active||user.role==="OWNER")return null;
  const wildcard=user.permissions.includes("*");
  const duties=DUTIES.filter(item=>wildcard||user.permissions.includes(item.permission)).map(item=>({id:item.id,label:item.label}));
  const permissions=wildcard?["Full operational access"]:user.permissions.map(value=>permissionLabels[value]??value.replaceAll("."," ").replaceAll("_"," "));
  return {user:{id:user.id,name:user.name,email:user.email,staffId:user.staffId,role:user.role,lastLoginAt:user.lastLoginAt?.toISOString()??null},duties,permissions,outlets:user.outlets.map(item=>item.outlet),activeShift:user.shifts[0]?{...user.shifts[0],startedAt:user.shifts[0].startedAt.toISOString()}:null};
}
