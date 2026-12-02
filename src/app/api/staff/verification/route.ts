import { canCollectOwnOrder } from "@/lib/staff-cash-policy";
import { NextResponse } from "next/server";
import { SignJWT } from "jose";
import { z } from "zod";
import { getStaffContext } from "@/lib/staff-access";
import { serviceRules,terminalRules,serviceDutyAllowed } from "@/lib/staff-service-rules";
import { prisma } from "@/lib/prisma";
import { fourDigitPin, verifyStaffTransactionPin } from "@/lib/staff-pin";
const schema=z.object({staffId:z.string().trim().min(1).max(80),pin:z.string().regex(fourDigitPin),deviceId:z.string().min(1).max(80),purpose:z.enum(["ORDER","KITCHEN","RECEPTION","LAUNDRY","HALL","PAYMENT","PERSONAL","TASK"]).default("ORDER")});
const headers={"Cache-Control":"private, no-store"};
export async function POST(request:Request){
 const c=await getStaffContext();if(!c)return NextResponse.json({error:"Sign in at an authorized POS first."},{status:403,headers});
 const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Enter your staff ID and four-digit PIN."},{status:400,headers});
 const reception=parsed.data.purpose==="RECEPTION";const kitchen=parsed.data.purpose==="KITCHEN";const personal=parsed.data.purpose==="PERSONAL";const task=parsed.data.purpose==="TASK";const transactionOnly=parsed.data.purpose==="ORDER"||reception;const rule=serviceRules[parsed.data.purpose];const terminal=terminalRules[c.user.staffId as keyof typeof terminalRules];
 if(!c.allowed.includes(rule.section))return NextResponse.json({error:"This POS does not have access to the requested service."},{status:403,headers});
 const user=await prisma.user.findFirst({where:{staffId:parsed.data.staffId.toUpperCase(),propertyId:c.user.propertyId,active:true,role:{in:["STAFF","MANAGER"]}}});
 const now=new Date();if(user?.pinLockedUntil&&user.pinLockedUntil>now)return NextResponse.json({error:"Staff ID or PIN is incorrect or temporarily unavailable."},{status:429,headers});
 if(!user?.transactionPinHash||!await verifyStaffTransactionPin(user.id,parsed.data.pin,user.transactionPinHash)){
  if(user){const failures=(user.pinLockedUntil&&user.pinLockedUntil<=now?0:user.pinFailedAttempts)+1;await prisma.user.update({where:{id:user.id},data:{pinFailedAttempts:failures,pinLockedUntil:failures>=5?new Date(Date.now()+900000):null}})}
  return NextResponse.json({error:"Staff ID or PIN is incorrect or temporarily unavailable."},{status:403,headers});
 }
 if(user.permissions.includes("pos.login")||!(personal||parsed.data.purpose==="PAYMENT"||user.permissions.some(p=>["*",parsed.data.purpose==="PAYMENT"?(terminal?.permission??"payment.denied"):rule.permission].includes(p))))return NextResponse.json({error:"This staff member is not authorized for the requested service."},{status:403,headers});
 if(transactionOnly&&!await prisma.userOutlet.findFirst({where:{userId:user.id,...(reception?{outlet:{propertyId:user.propertyId,type:"HOTEL" as const}}:{})}}))return NextResponse.json({error:"This staff member is not assigned to the required service area."},{status:403,headers});
 const shift=transactionOnly?null:await prisma.shift.findFirst({where:{userId:user.id,endedAt:null,startedAt:{gte:new Date(Date.now()-16*3600000)},...(personal||task?{}:kitchen?{duty:"KITCHEN"}:{duty:{not:"KITCHEN"}})},include:{outlet:true},orderBy:{startedAt:"desc"}});
 const assignment=shift&&await prisma.userOutlet.findFirst({where:{userId:user.id,outletId:shift.outletId}});
 if(!personal&&!transactionOnly&&(!shift||!assignment))return NextResponse.json({error:"An active assignment for this service is required."},{status:403,headers});
 if(!personal&&!transactionOnly&&shift&&!serviceDutyAllowed(parsed.data.purpose,shift.duty))return NextResponse.json({error:"This service is not assigned to you."},{status:403,headers});
 if(parsed.data.purpose==="PAYMENT"&&!canCollectOwnOrder(user.permissions,shift,c.user.staffId))return NextResponse.json({error:"Your active service shift must be assigned to this exact POS and area."},{status:403,headers});
 await prisma.user.update({where:{id:user.id},data:{pinFailedAttempts:0,pinLockedUntil:null}});
 const token=await new SignJWT({purpose:parsed.data.purpose,staffId:user.id,shiftId:shift?.id??"",deviceId:parsed.data.deviceId,posAccountId:c.user.id,propertyId:c.user.propertyId,pinVersion:user.transactionPinVersion}).setProtectedHeader({alg:"HS256"}).setIssuedAt().setExpirationTime("10m").setJti(crypto.randomUUID()).sign(new TextEncoder().encode(process.env.AUTH_SECRET));
 return NextResponse.json({token,expiresAt:Date.now()+600000,staff:{id:user.id,name:user.name,staffId:user.staffId,shiftId:shift?.id??""}},{headers});
}
