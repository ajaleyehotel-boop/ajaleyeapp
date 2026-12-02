import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";
import { businessRangeBounds } from "@/lib/date-range";
import type { StaffSection } from "@/lib/staff-navigation";
import { isStaffTestAccess } from "@/lib/staff-rules";

export const getStaffContext=cache(async()=>{
  const session=await auth();const id=(session?.user as {id?:string}|undefined)?.id;
  if(!id||id==="local-owner")return null;
  const user=await prisma.user.findUnique({where:{id},select:{id:true,name:true,staffId:true,propertyId:true,active:true,role:true,permissions:true,quickPinHash:true}});
  if(!user?.active||user.role==="OWNER")return null;
  const host=(await headers()).get("host")??"";
  const preview=isStaffTestAccess(user.staffId,host,process.env.STAFF_DEVELOPMENT_PREVIEW,user.propertyId);
  // POS accounts are centres, never employee shifts. Read the account fresh, but
  // avoid unrelated employee-assignment and variance queries on every navigation.
  const isPos=user.permissions.includes("pos.login")&&["RCP-01","IBR-01","LNG-01"].includes(user.staffId??"");
  if(!isPos)return null;
  if(isPos){const allowed:StaffSection[]=["home","clarifications","shift","profile","settings","pin-reset","new","orders","pos"];if(user.staffId==="RCP-01")allowed.push("reception","laundry","hall","debtors","kitchen");if(user.staffId==="IBR-01")allowed.push("indoor-bar");if(user.staffId==="LNG-01")allowed.push("lounge");if(preview)for(const section of ["kitchen","indoor-bar","lounge"] as const)if(!allowed.includes(section))allowed.push(section);return{user:{id:user.id,name:user.name,staffId:user.staffId,propertyId:user.propertyId,permissions:user.permissions},hasPin:false,allowed,operationalAllowed:["home","clarifications","shift","profile","settings","pin-reset","new"] as StaffSection[],preview,clarifications:0,shift:null};}
  const today=businessRangeBounds("today");
  const[shift,assignments,clarifications]=await Promise.all([
    prisma.shift.findFirst({where:{userId:id,endedAt:null},include:{outlet:{select:{id:true,name:true,type:true,code:true}}},orderBy:{startedAt:"desc"}}),
    prisma.userOutlet.findMany({where:{userId:id},select:{outletId:true}}),
    prisma.varianceCase.count({where:{OR:[{salesStaffId:id},{kitchenStaffId:id}],status:{in:["PENDING_REVIEW","RESPONSE_SUBMITTED"]}}}),
  ]);
  const has=(permission:string)=>user.permissions.includes("*")||user.permissions.includes(permission);
  const assigned=!!shift&&shift.startedAt>=new Date(Math.min(today.start.getTime(),Date.now()-16*60*60*1000))&&assignments.some(x=>x.outletId===shift.outletId);
  const allowed:StaffSection[]=["home","clarifications","shift","profile","settings"];
  if(assigned){
    if(has("order.create")&&shift.duty!=="KITCHEN")allowed.push("new","orders");
    if(has("kitchen.record_production")&&shift.duty==="KITCHEN")allowed.push("kitchen");
    if(shift.outlet.type==="BAR"&&(has("order.create")||has("bar.serve"))&&shift.duty!=="KITCHEN")allowed.push("indoor-bar");
    if(shift.outlet.type==="LOUNGE"&&(has("order.create")||has("lounge.serve"))&&shift.duty!=="KITCHEN")allowed.push("lounge");
    if(shift.outlet.type==="HOTEL"&&has("reservation.manage")&&shift.duty!=="KITCHEN")allowed.push("reception");
  }
  const operationalAllowed=[...allowed];
  const posAccount=user.permissions.includes("pos.login")&&["RCP-01","IBR-01","LNG-01"].includes(user.staffId??"");
  if(posAccount){allowed.push("new","orders");operationalAllowed.push("new");}
  if(posAccount&&user.staffId==="RCP-01")allowed.push("reception");
  if(posAccount){allowed.push("pos");if(user.staffId==="RCP-01")allowed.push("laundry","hall","debtors");}
  if(assigned){if(has("laundry.manage"))allowed.push("laundry");if(has("hall.manage"))allowed.push("hall");if(has("debtor.view"))allowed.push("debtors");if(shift.duty.endsWith("_POS")||has("order.create"))allowed.push("pos");}
  if(preview)for(const section of ["new","orders","kitchen","indoor-bar","lounge","reception"] as const)if(!allowed.includes(section))allowed.push(section);
  return {user:{id:user.id,name:user.name,staffId:user.staffId,propertyId:user.propertyId,permissions:user.permissions},hasPin:!!user.quickPinHash,allowed,operationalAllowed,preview,clarifications,shift:shift&&(!preview||assigned)?{id:shift.id,duty:shift.duty,outlet:shift.outlet,terminalId:shift.terminalId,startedAt:shift.startedAt.toISOString()}:null};
});
export type StaffContext=NonNullable<Awaited<ReturnType<typeof getStaffContext>>>;
export async function requireStaffSection(section:StaffSection){const context=await getStaffContext();if(!context)redirect("/staff/login");return{context,allowed:context.allowed.includes(section)}}
