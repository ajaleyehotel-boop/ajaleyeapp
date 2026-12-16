import "server-only";
import type { Prisma } from "@prisma/client";
import { requireOwnerFinancialAccess } from "@/lib/authorization";
import { actorLabel,managerChanges } from "@/lib/manager-activity";
import { prisma } from "@/lib/prisma";
import { businessRangeBounds, type BusinessRange } from "@/lib/date-range";

export const auditPageSize = 5;

type AuditRow = { id:string; at:string; userId:string|null; user:string; module:string; action:string; reference:string; description:string; status:string; ipAddress:string; before:unknown; after:unknown; hash:string|null; previousHash:string|null };
const empty={connected:false,total:0,users:0,critical:0,failed:0,page:1,pages:1,rows:[] as AuditRow[],selected:null as AuditRow|null,userOptions:[] as {id:string;name:string}[],modules:[] as string[],statuses:[] as string[],moduleSummary:[] as {name:string;count:number;percentage:number}[],activeUsers:[] as {id:string;name:string;count:number;percentage:number}[]};
export type AuditFilters = {
 range?:string; q?:string; module?:string; user?:string; status?:string; page?:string; selected?:string;
 actor?:string; entity?:string;
};

export async function getAuditData(filters:AuditFilters){try{
 const {propertyId}=await requireOwnerFinancialAccess();
 const allowed:BusinessRange[]=["today","yesterday","week","month","year"];
 const range=allowed.includes(filters.range as BusinessRange)?filters.range as BusinessRange:"month";
 const bounds=businessRangeBounds(range);
 const requestedPage=Number(filters.page);
 const page=Number.isSafeInteger(requestedPage)&&requestedPage>0?requestedPage:1,take=auditPageSize;
 const base:Prisma.AuditLogWhereInput={propertyId,
   ...(filters.range==="all"?{}:{createdAt:{gte:bounds.start,lt:bounds.end}}),
 };
 const scope:Prisma.AuditLogWhereInput={...base,...(filters.actor==="manager"?managerChanges:{}),
   ...(filters.entity?{entityId:filters.entity}:{})};
 const where:Prisma.AuditLogWhereInput={AND:[scope,{
   ...(filters.module?{module:filters.module}:{}),...(filters.user?{userId:filters.user}:{}),
   ...(filters.status?{status:filters.status}:{}),
   ...(filters.q?{OR:[{description:{contains:filters.q,mode:"insensitive"}},{action:{contains:filters.q,mode:"insensitive"}},
     {entityId:{contains:filters.q,mode:"insensitive"}}]}:{})
 }]};
 const userSelect={id:true,name:true,role:true} as const;
 const[logs,count,all,users]=await Promise.all([
   prisma.auditLog.findMany({where,include:{user:{select:userSelect}},orderBy:[{createdAt:"desc"},{id:"desc"}],skip:(page-1)*take,take}),
   prisma.auditLog.count({where}),
   prisma.auditLog.findMany({where:scope,include:{user:{select:userSelect}},orderBy:{createdAt:"desc"},take:5000}),
   prisma.user.findMany({where:{propertyId},select:{id:true,name:true},orderBy:{name:"asc"}})
 ]);
 const row=(item:typeof logs[number]):AuditRow=>({id:item.id,at:item.createdAt.toISOString(),userId:item.userId,
   user:actorLabel(item.actorName??item.user?.name??null,item.actorRole??item.user?.role??null),
   module:item.module,action:item.action,reference:item.entityId??"—",description:item.description,status:item.status,
   ipAddress:item.ipAddress??"Not recorded",before:item.before,after:item.after,hash:item.hash,previousHash:item.previousHash});
 const rows=logs.map(row);
 const selectedRecord=filters.selected?await prisma.auditLog.findFirst({where:{id:filters.selected,propertyId},include:{user:{select:userSelect}}}):logs[0];
 const moduleMap=new Map<string,number>(),userMap=new Map<string,{id:string;name:string;count:number}>();for(const item of all){moduleMap.set(item.module,(moduleMap.get(item.module)??0)+1);if(item.user){const current=userMap.get(item.user.id)??{id:item.user.id,name:item.user.name,count:0};current.count++;userMap.set(item.user.id,current)}}const total=all.length;
 return{connected:true,total,users:new Set(all.map(item=>item.userId).filter(Boolean)).size,critical:all.filter(item=>/APPROV|REFUND|VOID|ADJUST|REJECT|FAILED|BLOCKED/i.test(`${item.action} ${item.status}`)).length,failed:all.filter(item=>/FAILED|BLOCKED|REJECTED|DENIED/i.test(item.status)).length,page,pages:Math.max(1,Math.ceil(count/take)),rows,selected:selectedRecord?row(selectedRecord):null,userOptions:users,modules:[...new Set(all.map(item=>item.module))].sort(),statuses:[...new Set(all.map(item=>item.status))].sort(),moduleSummary:[...moduleMap].map(([name,value])=>({name,count:value,percentage:total?Number((value/total*100).toFixed(1)):0})).sort((a,b)=>b.count-a.count),activeUsers:[...userMap.values()].map(item=>({...item,percentage:total?Number((item.count/total*100).toFixed(1)):0})).sort((a,b)=>b.count-a.count).slice(0,5)};
 }catch{return empty}}
