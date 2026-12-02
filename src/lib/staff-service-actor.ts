import { canCollectOwnOrder } from "@/lib/staff-cash-policy";
import { jwtVerify } from "jose";
import { prisma } from "@/lib/prisma";
import type { StaffContext } from "@/lib/staff-access";
import { serviceRules,terminalRules,serviceDutyAllowed,type ServicePurpose } from "@/lib/staff-service-rules";
export async function serviceActor(context:StaffContext,body:{verificationToken:string;deviceId:string},purpose:ServicePurpose){
 const {payload}=await jwtVerify(body.verificationToken,new TextEncoder().encode(process.env.AUTH_SECRET),{algorithms:["HS256"]});
 if(payload.purpose!==purpose||payload.posAccountId!==context.user.id||payload.propertyId!==context.user.propertyId||payload.deviceId!==body.deviceId||typeof payload.staffId!=="string"||typeof payload.pinVersion!=="number"||!payload.jti)throw Error("Verify your staff ID and PIN again.");
 const user=await prisma.user.findUnique({where:{id:payload.staffId},include:{outlets:{include:{outlet:true}}}});
 if(!user?.active||user.role==="OWNER"||user.propertyId!==context.user.propertyId||user.permissions.includes("pos.login")||user.transactionPinVersion!==payload.pinVersion)throw Error("Staff account is not authorized.");
 const rule=serviceRules[purpose];const terminal=terminalRules[context.user.staffId as keyof typeof terminalRules];const permission=purpose==="PAYMENT"?terminal?.permission:rule.permission;
 if(purpose!=="PERSONAL"&&purpose!=="PAYMENT"&&!user.permissions.some(p=>p==="*"||p===permission))throw Error("This service is not assigned to you.");
 const shift=await prisma.shift.findFirst({where:{userId:user.id,endedAt:null,...(purpose!=="PERSONAL"?{id:String(payload.shiftId),startedAt:{gte:new Date(Date.now()-16*3600000)}}:{})},include:{outlet:true},orderBy:{startedAt:"desc"}});
 if(purpose!=="PERSONAL"&&(!shift||!user.outlets.some(o=>o.outletId===shift.outletId)||!serviceDutyAllowed(purpose,shift.duty)))throw Error("An active assignment for this service is required today.");
 if(purpose==="PAYMENT"&&!canCollectOwnOrder(user.permissions,shift,context.user.staffId))throw Error("Payment requires your assigned service shift at this registered POS.");
 return{user,shift,verificationId:payload.jti,attribution:{verificationId:payload.jti,shiftId:shift?.id??null,posAccountId:context.user.id,posTerminal:context.user.staffId,deviceId:body.deviceId}};
}
