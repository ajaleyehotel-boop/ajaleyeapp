import { jwtVerify } from "jose";
import { prisma } from "@/lib/prisma";
import type { StaffContext } from "@/lib/staff-access";

export async function staffTaskActor(context:StaffContext,body:{verificationToken:string;deviceId:string}){
 const {payload}=await jwtVerify(body.verificationToken,new TextEncoder().encode(process.env.AUTH_SECRET),{algorithms:["HS256"]});
 if(payload.purpose!=="TASK"||payload.posAccountId!==context.user.id||payload.propertyId!==context.user.propertyId||payload.deviceId!==body.deviceId||typeof payload.staffId!=="string"||typeof payload.pinVersion!=="number"||typeof payload.jti!=="string")throw Error("STAFF_VERIFICATION_REQUIRED");
 const user=await prisma.user.findUnique({where:{id:payload.staffId},include:{outlets:true}});
 if(!user?.active||user.role==="OWNER"||user.propertyId!==context.user.propertyId||user.permissions.includes("pos.login")||user.permissions.includes("kitchen.station")||user.transactionPinVersion!==payload.pinVersion||!user.permissions.some(p=>p==="*"||p==="task.execute")||!user.outlets.length)throw Error("STAFF_VERIFICATION_REQUIRED");
 return {user,outletIds:user.outlets.map(outlet=>outlet.outletId),verificationId:payload.jti};
}
