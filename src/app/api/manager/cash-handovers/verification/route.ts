import {NextResponse} from "next/server";
import {compare} from "bcryptjs";
import {z} from "zod";
import {prisma} from "@/lib/prisma";
import {authorizationStatus,requireCashHandoverManager} from "@/lib/authorization";
import {issueManagerHandoverProof} from "@/lib/manager-handover-verification";
import {assertAssignedCashHandoverVerifier} from "@/lib/staff-cash-policy";

const schema=z.object({handoverId:z.string().min(1),password:z.string().min(8).max(128),deviceId:z.string().min(1).max(80)});const headers={"Cache-Control":"private, no-store"};
export async function POST(request:Request){let account;try{account=await requireCashHandoverManager()}catch(error){const status=authorizationStatus(error)??403;return NextResponse.json({error:status===401?"Unauthorized":"Forbidden"},{status,headers})}const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Verification failed."},{status:400,headers});const [user,assignment]=await Promise.all([prisma.user.findUnique({where:{id:account.id},select:{passwordHash:true,active:true}}),prisma.cashHandoverAssignment.findFirst({where:{handoverId:parsed.data.handoverId,managerId:account.id,propertyId:account.propertyId,status:"ACTIVE",handover:{status:{not:"RECEIVED"}}},select:{managerId:true,handover:{select:{cashierId:true}}}})]);if(!user?.active||!user.passwordHash||!assignment||!await compare(parsed.data.password,user.passwordHash))return NextResponse.json({error:"Verification failed."},{status:403,headers});try{assertAssignedCashHandoverVerifier(account.id,assignment.handover.cashierId,assignment.managerId);return NextResponse.json({token:await issueManagerHandoverProof(account,parsed.data.handoverId,parsed.data.deviceId),expiresIn:300},{headers})}catch{return NextResponse.json({error:"Verification failed."},{status:403,headers})}}
