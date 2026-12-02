import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";
import type { StaffSection } from "@/lib/staff-navigation";
import { isStaffTestAccess } from "@/lib/staff-rules";

export const getStaffContext=cache(async()=>{
  const session=await auth();const id=(session?.user as {id?:string}|undefined)?.id;
  if(!id||id==="local-owner")return null;
  const user=await prisma.user.findUnique({where:{id},select:{id:true,name:true,staffId:true,propertyId:true,active:true,role:true,permissions:true}});
  if(!user?.active||user.role==="OWNER")return null;
  const host=(await headers()).get("host")??"";
  const preview=isStaffTestAccess(user.staffId,host,process.env.STAFF_DEVELOPMENT_PREVIEW,user.propertyId);
  // POS accounts are centres, never employee shifts. Read the account fresh, but
  // avoid unrelated employee-assignment and variance queries on every navigation.
  const isPos=user.permissions.includes("pos.login")&&["RCP-01","IBR-01","LNG-01"].includes(user.staffId??"");
  if(!isPos)return null;
  const allowed:StaffSection[]=["home","clarifications","profile","settings","pin-reset","new","orders","pos"];
  if(user.staffId==="RCP-01")allowed.push("reception","laundry","hall","debtors");
  if(user.staffId==="IBR-01")allowed.push("indoor-bar");
  if(user.staffId==="LNG-01")allowed.push("lounge");
  if(preview)for(const section of ["indoor-bar","lounge"] as const)if(!allowed.includes(section))allowed.push(section);
  return{
    user:{id:user.id,name:user.name,staffId:user.staffId,propertyId:user.propertyId,permissions:user.permissions},
    hasPin:false,
    allowed,
    operationalAllowed:["home","clarifications","profile","settings","pin-reset","new"] as StaffSection[],
    preview,
    clarifications:0,
    shift:null,
  };
});
export type StaffContext=NonNullable<Awaited<ReturnType<typeof getStaffContext>>>;
export async function requireStaffSection(section:StaffSection){const context=await getStaffContext();if(!context)redirect("/staff/login");return{context,allowed:context.allowed.includes(section)}}
