import "server-only";
import {prisma} from "@/lib/prisma";
import type {AuthorizedAccount} from "@/lib/authorization";
import type {StaffContext} from "@/lib/staff-access";

export const EVENT_BATCH_LIMIT=100;
export const EVENT_REPLAY_DAYS=7;

export type SafeOperationalEvent={id:string;cursor:string;entityType:string;entityReference:string;eventType:string;recordVersion:number;committedAt:string};

const safe=(row:{id:string;sequence:bigint;entityType:string;entityId:string;eventType:string;recordVersion:number;committedAt:Date}):SafeOperationalEvent=>({id:row.id,cursor:row.sequence.toString(),entityType:row.entityType,entityReference:row.entityId,eventType:row.eventType,recordVersion:row.recordVersion,committedAt:row.committedAt.toISOString()});
const cursorValue=(value:string|null)=>value&&/^\d+$/.test(value)?BigInt(value):null;

async function page(where:Record<string,unknown>,rawCursor:string|null){
  const cursor=cursorValue(rawCursor);
  const oldest=cursor===null?null:await prisma.operationalEvent.findFirst({where,orderBy:{sequence:"asc"},select:{sequence:true}});
  if(cursor===null||(oldest&&cursor<oldest.sequence-1n)){
    const latest=await prisma.operationalEvent.findFirst({where,orderBy:{sequence:"desc"},select:{sequence:true}});
    return{events:[] as SafeOperationalEvent[],cursor:(latest?.sequence??0n).toString(),resetRequired:true,hasMore:false};
  }
  const rows=await prisma.operationalEvent.findMany({where:{AND:[where,{sequence:{gt:cursor}}]},orderBy:{sequence:"asc"},take:EVENT_BATCH_LIMIT+1,select:{id:true,sequence:true,entityType:true,entityId:true,eventType:true,recordVersion:true,committedAt:true}});
  const hasMore=rows.length>EVENT_BATCH_LIMIT;const visible=rows.slice(0,EVENT_BATCH_LIMIT);
  return{events:visible.map(safe),cursor:(visible.at(-1)?.sequence??cursor).toString(),resetRequired:false,hasMore};
}

export async function managerEventPage(account:AuthorizedAccount,cursor:string|null){
  const allowed=account.permissions.includes("*")?undefined:account.permissions;
  const permissionScope=allowed?{OR:[{requiredPermission:null},{requiredPermission:{in:allowed}}]}:{};
  return page({propertyId:account.propertyId,audience:"MANAGER",AND:[permissionScope,{OR:[{targetEmployeeId:null},{targetEmployeeId:account.id}]}]},cursor);
}

export async function staffEventPage(context:StaffContext,cursor:string|null){
  const broadcast={targetEmployeeId:null,targetOutletId:null,targetDepartment:null};
  const assignments=await prisma.userOutlet.findMany({where:{userId:context.user.id},select:{outletId:true,outlet:{select:{type:true}}}});
  const outletIds=assignments.map(row=>row.outletId);
  const departments=[...new Set([
    ...assignments.map(row=>row.outlet.type),
    ...(context.user.staffId==="IBR-01"?["INDOOR_BAR"]:context.user.staffId==="RCP-01"?["RECEPTION"]:[]),
  ])];
  return page({propertyId:context.user.propertyId,audience:"STAFF",OR:[
    broadcast,
    {targetEmployeeId:context.user.id},
    ...(outletIds.length?[{targetEmployeeId:null,targetOutletId:{in:outletIds}}]:[]),
    ...(departments.length?[{targetEmployeeId:null,targetDepartment:{in:departments}}]:[]),
  ]},cursor);
}

export async function kitchenEventPage(context:{station:{id:string;propertyId:string}},cursor:string|null){
  const broadcast={targetEmployeeId:null,targetOutletId:null,targetDepartment:null};
  return page({propertyId:context.station.propertyId,audience:"STAFF",OR:[broadcast,{targetEmployeeId:context.station.id},{targetEmployeeId:null,targetDepartment:"KITCHEN"}]},cursor);
}

export async function ownerEventPage(account:AuthorizedAccount,cursor:string|null,financial:boolean | "all"){
  const audience = financial === "all"
    ? { in: ["OWNER_OPERATIONAL", "OWNER_FINANCIAL"] }
    : financial ? "OWNER_FINANCIAL" : "OWNER_OPERATIONAL";
  return page({propertyId:account.propertyId,audience},cursor);
}
