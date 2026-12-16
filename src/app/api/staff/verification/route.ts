import { NextResponse } from "next/server";
import { SignJWT } from "jose";
import { z } from "zod";
import { getStaffContext } from "@/lib/staff-access";
import { canCoverServiceLocations,staffMayPerformService,serviceAssignmentAllowed,serviceRules } from "@/lib/staff-service-rules";
import { prisma } from "@/lib/prisma";
import { fourDigitPin } from "@/lib/staff-pin";
import { verifyStaffPinAttempt } from "@/lib/staff-pin-attempt";
const schema=z.object({staffId:z.string().trim().min(1).max(80),pin:z.string().regex(fourDigitPin),deviceId:z.string().min(1).max(80),purpose:z.enum(["ORDER","KITCHEN","RECEPTION","LAUNDRY","CAR_WASH","PAYMENT","PERSONAL","TASK"]).default("ORDER")});
const headers={"Cache-Control":"private, no-store"};
export async function POST(request:Request){
 const c=await getStaffContext();if(!c)return NextResponse.json({error:"Sign in at an authorized POS first."},{status:403,headers});
 const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Enter your staff ID and four-digit PIN."},{status:400,headers});
 if(parsed.data.purpose==="KITCHEN")return NextResponse.json({error:"Kitchen production is available only in the dedicated Kitchen Station app."},{status:403,headers});
 const personal=parsed.data.purpose==="PERSONAL";const rule=serviceRules[parsed.data.purpose];
 if(!c.allowed.includes(rule.section))return NextResponse.json({error:"This POS does not have access to the requested service."},{status:403,headers});
 const user=await prisma.user.findFirst({where:{staffId:parsed.data.staffId.toUpperCase(),propertyId:c.user.propertyId,active:true,role:{in:["STAFF","MANAGER"]}}});
 if(!user)return NextResponse.json({error:"Staff ID or PIN is incorrect or temporarily unavailable."},{status:403,headers});
 const pinResult=await verifyStaffPinAttempt(user.id,parsed.data.pin);if(pinResult.status!=="VALID")return NextResponse.json({error:"Staff ID or PIN is incorrect or temporarily unavailable."},{status:pinResult.status==="LOCKED"?429:403,headers});
 if(!staffMayPerformService(user,parsed.data.purpose,c.user.staffId))return NextResponse.json({error:"This staff member is not authorized for the requested service."},{status:403,headers});
 const flexible=parsed.data.purpose!=="TASK"&&canCoverServiceLocations(user);
 const assignments=personal||flexible?[]:await prisma.userOutlet.findMany({where:{userId:user.id},select:{outletId:true,outlet:{select:{type:true}}}});
 if(!flexible&&!serviceAssignmentAllowed(parsed.data.purpose,assignments))return NextResponse.json({error:"This staff member is not assigned to the required service area."},{status:403,headers});
 const token=await new SignJWT({purpose:parsed.data.purpose,staffId:user.id,shiftId:"",deviceId:parsed.data.deviceId,posAccountId:c.user.id,propertyId:c.user.propertyId,pinVersion:pinResult.pinVersion}).setProtectedHeader({alg:"HS256"}).setIssuedAt().setExpirationTime("10m").setJti(crypto.randomUUID()).sign(new TextEncoder().encode(process.env.AUTH_SECRET));
 return NextResponse.json({token,expiresAt:Date.now()+600000,staff:{id:user.id,name:user.name,staffId:user.staffId,shiftId:""}},{headers});
}
