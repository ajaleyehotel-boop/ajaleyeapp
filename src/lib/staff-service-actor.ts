import { jwtVerify } from "jose";
import { prisma } from "@/lib/prisma";
import type { StaffContext } from "@/lib/staff-access";
import { canCoverServiceLocations,staffMayPerformService,serviceAssignmentAllowed,type ServicePurpose } from "@/lib/staff-service-rules";
export async function serviceActor(context:StaffContext,body:{verificationToken:string;deviceId:string},purpose:ServicePurpose){
 const {payload}=await jwtVerify(body.verificationToken,new TextEncoder().encode(process.env.AUTH_SECRET),{algorithms:["HS256"]});
 if(payload.purpose!==purpose||payload.posAccountId!==context.user.id||payload.propertyId!==context.user.propertyId||payload.deviceId!==body.deviceId||typeof payload.staffId!=="string"||typeof payload.pinVersion!=="number"||!payload.jti)throw Error("Verify your staff ID and PIN again.");
 const user=await prisma.user.findUnique({where:{id:payload.staffId},include:{outlets:{include:{outlet:true}}}});
 if(!user?.active||user.role==="OWNER"||user.propertyId!==context.user.propertyId||user.permissions.includes("pos.login")||user.permissions.includes("kitchen.station")||user.transactionPinVersion!==payload.pinVersion)throw Error("Staff account is not authorized.");
 const flexible=purpose!=="TASK"&&canCoverServiceLocations(user);
 if(!staffMayPerformService(user,purpose,context.user.staffId)||(!flexible&&!serviceAssignmentAllowed(purpose,user.outlets)))throw Error("This service is not assigned to you.");
 // A legacy active row may still be displayed in the read-only personal summary.
 // It is never consulted for authorization or attached to a new service write.
 const shift=purpose==="PERSONAL"?await prisma.shift.findFirst({where:{userId:user.id,endedAt:null},include:{outlet:true}}):null;
 return{user,shift,verificationId:payload.jti,attribution:{verificationId:payload.jti,shiftId:null,posAccountId:context.user.id,posTerminal:context.user.staffId,deviceId:body.deviceId}};
}
