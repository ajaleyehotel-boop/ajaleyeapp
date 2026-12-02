import "server-only";
import { prisma } from "@/lib/prisma";
import { businessRangeBounds } from "@/lib/date-range";
import { operationalActionLabel, safeOperationalMetadata, safeOperationalSummary } from "@/lib/manager-safe-data";

export type ManagerAuditEvent={id:string;eventId:string;at:string;user:string;staffId:string;module:string;action:string;reference:string;description:string;status:string;entityType:string|null;before:unknown;after:unknown;integrity:string};
export type ManagerAuditData={connected:boolean;asOf:number;events:ManagerAuditEvent[];activeStaff:number;totalToday:number;sensitive:number;blocked:number;users:string[];modules:string[]};
const empty:ManagerAuditData={connected:false,asOf:0,events:[],activeStaff:0,totalToday:0,sensitive:0,blocked:0,users:[],modules:[]};

export async function getManagerAuditData(userId:string):Promise<ManagerAuditData>{
 try{
  const user=userId==="local-owner"
   ?await prisma.user.findFirst({where:{role:"OWNER",active:true},select:{propertyId:true},orderBy:{createdAt:"asc"}})
   :await prisma.user.findFirst({where:{id:userId,active:true,role:{in:["OWNER","MANAGER"]}},select:{propertyId:true}});
  if(!user)return empty;
  const today=businessRangeBounds("today");
  const restrictedModules=[{module:{contains:"Authentication",mode:"insensitive" as const}},{module:{contains:"Finance",mode:"insensitive" as const}},{module:{contains:"Accounting",mode:"insensitive" as const}},{action:{contains:"REFUND",mode:"insensitive" as const}}];
  const[logs,activeStaff,totalToday]=await Promise.all([
   prisma.auditLog.findMany({where:{propertyId:user.propertyId,NOT:restrictedModules},select:{id:true,createdAt:true,module:true,action:true,status:true,entityId:true,entityType:true,before:true,after:true,user:{select:{name:true,staffId:true,role:true}}},orderBy:{createdAt:"desc"},take:500}),
   prisma.user.count({where:{propertyId:user.propertyId,active:true,role:{in:["STAFF","MANAGER"]},NOT:{permissions:{hasSome:["pos.login","kitchen.station"]}}}}),
   prisma.auditLog.count({where:{propertyId:user.propertyId,createdAt:{gte:today.start,lt:today.end},NOT:restrictedModules}}),
  ]);
  const events=logs.map((event,index)=>({
   id:event.id,eventId:`EVT${String(logs.length-index).padStart(4,"0")}`,at:event.createdAt.toISOString(),
   user:event.user?.role==="OWNER"?"Authorized Owner":event.user?.name??"System",
   staffId:event.user?.role==="OWNER"?"Owner":event.user?.staffId??"—",module:event.module,
   action:operationalActionLabel(event.action),reference:event.entityId??"—",description:safeOperationalSummary(event),
   status:/fail|block|denied|reject/i.test(event.status)?"Blocked":"Success",entityType:event.entityType,
   before:safeOperationalMetadata(event.before),after:safeOperationalMetadata(event.after),integrity:"Recorded",
  }));
  return{connected:true,asOf:Date.now(),events,activeStaff,totalToday,sensitive:events.filter(event=>/adjust|handover|approv|clarif|production|cancel/i.test(event.action)).length,blocked:events.filter(event=>event.status==="Blocked").length,users:[...new Set(events.map(event=>event.user))],modules:[...new Set(events.map(event=>event.module))]};
 }catch{return empty}
}
