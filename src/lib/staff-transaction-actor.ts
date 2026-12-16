import { jwtVerify } from "jose";
import type { StaffContext } from "@/lib/staff-access";
import { prisma } from "@/lib/prisma";
import { canCoverServiceLocations, serviceAssignmentAllowed, staffMayPerformService } from "@/lib/staff-service-rules";

/** A POS session is not an employee authorization. Recheck both at every write. */
export async function verifiedReceptionActor(context:StaffContext,token:string,deviceId:string){
 const {payload}=await jwtVerify(token,new TextEncoder().encode(process.env.AUTH_SECRET),{algorithms:["HS256"]});
 if(payload.purpose!=="RECEPTION"||typeof payload.staffId!=="string"||typeof payload.pinVersion!=="number"||!payload.jti||payload.posAccountId!==context.user.id||payload.propertyId!==context.user.propertyId||payload.deviceId!==deviceId)throw Error("STAFF_VERIFICATION_REQUIRED");
 const user=await prisma.user.findUnique({where:{id:payload.staffId},include:{outlets:{include:{outlet:true}}}});
 if(!user?.active||user.role==="OWNER"||user.propertyId!==context.user.propertyId||user.permissions.includes("pos.login")||user.transactionPinVersion!==payload.pinVersion||!staffMayPerformService(user,"RECEPTION",context.user.staffId)||(!canCoverServiceLocations(user)&&!serviceAssignmentAllowed("RECEPTION",user.outlets)))throw Error("STAFF_VERIFICATION_REQUIRED");
 return{user,verificationId:payload.jti};
}
