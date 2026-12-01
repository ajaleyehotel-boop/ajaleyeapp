import { canCollectOwnOrder } from "@/lib/staff-cash-policy";
import { NextResponse } from "next/server";
import { compare } from "bcryptjs";
import { SignJWT } from "jose";
import { z } from "zod";
import { getStaffContext } from "@/lib/staff-access";
import { serviceRules,terminalRules,serviceDutyAllowed } from "@/lib/staff-service-rules";
import { prisma } from "@/lib/prisma";
const schema=z.object({staffId:z.string().trim().min(1).max(80),password:z.string().min(1).max(128),deviceId:z.string().min(1).max(80),purpose:z.enum(["ORDER","KITCHEN","RECEPTION","LAUNDRY","HALL","PAYMENT","PERSONAL","TASK"]).default("ORDER")});
export async function POST(request:Request){
 const c=await getStaffContext();if(!c)return NextResponse.json({error:"Sign in at an authorized POS first."},{status:403});
 const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Enter your staff ID and password."},{status:400});
 const reception=parsed.data.purpose==="RECEPTION";const kitchen=parsed.data.purpose==="KITCHEN";const personal=parsed.data.purpose==="PERSONAL";const task=parsed.data.purpose==="TASK";const transactionOnly=parsed.data.purpose==="ORDER"||reception;const rule=serviceRules[parsed.data.purpose];const terminal=terminalRules[c.user.staffId as keyof typeof terminalRules];
 if(!c.allowed.includes(rule.section))return NextResponse.json({error:"This POS does not have access to the requested service."},{status:403});
 const user=await prisma.user.findFirst({where:{staffId:parsed.data.staffId,propertyId:c.user.propertyId,active:true,role:{in:["STAFF","MANAGER"]}}});
 if(user?.lockedUntil&&user.lockedUntil>new Date())return NextResponse.json({error:"Verification is temporarily locked. Try again later."},{status:429});
 if(!user?.passwordHash||!await compare(parsed.data.password,user.passwordHash)){
  if(user)await prisma.user.update({where:{id:user.id},data:{failedLogins:{increment:1},...(user.failedLogins>=4?{lockedUntil:new Date(Date.now()+900000)}:{})}});
  return NextResponse.json({error:"Staff ID or password is incorrect."},{status:403});
 }
 if(user.permissions.includes("pos.login")||!(personal||parsed.data.purpose==="PAYMENT"||user.permissions.some(p=>["*",parsed.data.purpose==="PAYMENT"?(terminal?.permission??"payment.denied"):rule.permission].includes(p))))return NextResponse.json({error:"This staff member is not authorized for the requested service."},{status:403});
 if(transactionOnly&&!await prisma.userOutlet.findFirst({where:{userId:user.id,...(reception?{outlet:{propertyId:user.propertyId,type:"HOTEL" as const}}:{})}}))return NextResponse.json({error:"This staff member is not assigned to the required service area."},{status:403});
 const shift=transactionOnly?null:await prisma.shift.findFirst({where:{userId:user.id,endedAt:null,startedAt:{gte:new Date(Date.now()-16*3600000)},...(personal||task?{}:kitchen?{duty:"KITCHEN"}:{duty:{not:"KITCHEN"}})},include:{outlet:true},orderBy:{startedAt:"desc"}});
 const assignment=shift&&await prisma.userOutlet.findFirst({where:{userId:user.id,outletId:shift.outletId}});
 if(!personal&&!transactionOnly&&(!shift||!assignment))return NextResponse.json({error:"An active assignment for this service is required."},{status:403});
 if(!personal&&!transactionOnly&&shift&&!serviceDutyAllowed(parsed.data.purpose,shift.duty))return NextResponse.json({error:"This service is not assigned to you."},{status:403});
 if(parsed.data.purpose==="PAYMENT"&&!canCollectOwnOrder(user.permissions,shift,c.user.staffId))return NextResponse.json({error:"Your active service shift must be assigned to this exact POS and area."},{status:403});
 await prisma.user.update({where:{id:user.id},data:{failedLogins:0,lockedUntil:null}});
 const token=await new SignJWT({purpose:parsed.data.purpose,staffId:user.id,shiftId:shift?.id??"",deviceId:parsed.data.deviceId,posAccountId:c.user.id,propertyId:c.user.propertyId}).setProtectedHeader({alg:"HS256"}).setIssuedAt().setExpirationTime("10m").setJti(crypto.randomUUID()).sign(new TextEncoder().encode(process.env.AUTH_SECRET));
 return NextResponse.json({token,expiresAt:Date.now()+600000,staff:{id:user.id,name:user.name,staffId:user.staffId,shiftId:shift?.id??""}});
}
