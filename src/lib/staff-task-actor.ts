import { jwtVerify } from "jose";
import { prisma } from "@/lib/prisma";
import type { StaffContext } from "@/lib/staff-access";

export async function staffTaskActor(context:StaffContext,body:{verificationToken:string;deviceId:string}){
 const {payload}=await jwtVerify(body.verificationToken,new TextEncoder().encode(process.env.AUTH_SECRET),{algorithms:["HS256"]});
 if(payload.purpose!=="TASK"||payload.posAccountId!==context.user.id||payload.propertyId!==context.user.propertyId||payload.deviceId!==body.deviceId||typeof payload.staffId!=="string"||typeof payload.shiftId!=="string"||typeof payload.pinVersion!=="number"||typeof payload.jti!=="string")throw Error("STAFF_VERIFICATION_REQUIRED");
 const user=await prisma.user.findUnique({where:{id:payload.staffId},include:{outlets:true}});
 if(!user?.active||user.role==="OWNER"||user.propertyId!==context.user.propertyId||user.permissions.includes("pos.login")||user.transactionPinVersion!==payload.pinVersion||!user.permissions.some(p=>p==="*"||p==="task.execute"))throw Error("STAFF_VERIFICATION_REQUIRED");
 const shift=await prisma.shift.findFirst({where:{id:payload.shiftId,userId:user.id,endedAt:null,startedAt:{gte:new Date(Date.now()-16*3600000)}},include:{outlet:true}});
 if(!shift||!user.outlets.some(o=>o.outletId===shift.outletId))throw Error("ACTIVE_TASK_SHIFT_REQUIRED");
 return {user,shift,verificationId:payload.jti};
}
