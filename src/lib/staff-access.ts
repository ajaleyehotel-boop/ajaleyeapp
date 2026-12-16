import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";
import type { StaffSection } from "@/lib/staff-navigation";
import { isStaffTestAccess } from "@/lib/staff-rules";

export const getStaffContext=cache(async()=>{
  const session=await auth("staff");
  if((session as {accountCheckUnavailable?:boolean}|null)?.accountCheckUnavailable)throw Error("ACCOUNT_CHECK_UNAVAILABLE");const id=(session?.user as {id?:string}|undefined)?.id;
  if(!id||id==="local-owner")return null;
  const user=await prisma.user.findUnique({where:{id},select:{id:true,name:true,staffId:true,propertyId:true,active:true,role:true,permissions:true}});
  if(!user?.active||user.role!=="STAFF")return null;
  const host=(await headers()).get("host")??"";
  const preview=isStaffTestAccess(user.staffId,host,process.env.STAFF_DEVELOPMENT_PREVIEW,user.propertyId);
  // POS accounts are centres, never employee shifts. Read the account fresh, but
  // avoid unrelated employee-assignment and variance queries on every navigation.
  const isPos=user.permissions.includes("pos.login")&&["RCP-01","IBR-01","LNG-01"].includes(user.staffId??"");
  const isWash=user.staffId==="CWS-01"&&user.permissions.includes("car-wash.station");
  if(!isPos&&!isWash)return null;
  const stationNames: Record<string,string> = {"RCP-01":"Reception Station","IBR-01":"Bar Services Station","LNG-01":"Bar Services Station"};
  const allowed:StaffSection[]=isWash?["car-wash"]:["home","clarifications","daily-activity","profile","settings","pin-reset","new","orders","pos","debtors","indoor-bar"];
  if(user.staffId==="RCP-01")allowed.push("reception","laundry");
  return{
    user:{id:user.id,name:stationNames[user.staffId ?? ""] ?? user.name,staffId:user.staffId,propertyId:user.propertyId,permissions:user.permissions},
    hasPin:false,
    allowed,
    operationalAllowed:["home","clarifications","daily-activity","profile","settings","pin-reset","new"] as StaffSection[],
    preview,
    clarifications:0,
    shift:null,
  };
});
export type StaffContext=NonNullable<Awaited<ReturnType<typeof getStaffContext>>>;
export async function requireStaffSection(section:StaffSection){const context=await getStaffContext();if(!context)redirect("/staff/login");return{context,allowed:context.allowed.includes(section)}}
