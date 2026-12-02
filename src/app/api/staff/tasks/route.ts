import {createHash} from "node:crypto";
import {NextResponse} from "next/server";
import {z} from "zod";
import {prisma} from "@/lib/prisma";
import {getStaffContext} from "@/lib/staff-access";
import {staffTaskActor} from "@/lib/staff-task-actor";
import {assertStaffTaskAccess,nextStaffTaskStatus,safeTaskProjection,taskDepartmentAuthorized} from "@/lib/operational-task-policy";

const schema=z.object({action:z.enum(["READ","ACKNOWLEDGE","START","COMPLETE","ADD_NOTE","ACCEPT_HANDOVER"]),taskId:z.string().optional(),assignmentId:z.string().optional(),expectedVersion:z.number().int().nonnegative().optional(),note:z.string().trim().max(1000).optional(),idempotencyKey:z.string().uuid().optional(),verificationToken:z.string(),deviceId:z.string()});
const digest=(body:unknown)=>createHash("sha256").update(JSON.stringify(body)).digest("hex");
const headers={"Cache-Control":"private, no-store"};

export async function POST(request:Request){try{
 const context=await getStaffContext();if(!context)return NextResponse.json({error:"Sign in at an authorized centre."},{status:403,headers});
 const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Check the task request."},{status:400,headers});const body=parsed.data;
 const actor=await staffTaskActor(context,body);
 if(body.action==="READ")return NextResponse.json(await read(actor.user.id,actor.user.propertyId,actor.outletIds,actor.user.permissions),{headers});
 if(!body.idempotencyKey||body.expectedVersion===undefined)return NextResponse.json({error:"Refresh the task and try again."},{status:400,headers});
 const payloadHash=digest({action:body.action,taskId:body.taskId,assignmentId:body.assignmentId,expectedVersion:body.expectedVersion,note:body.note??null});
 const result=await prisma.$transaction(async tx=>{
  if(body.action==="ACCEPT_HANDOVER"){
   if(!body.assignmentId)throw Error("HANDOVER_REQUIRED");
   const assignment=await tx.serviceAssignment.findFirst({where:{id:body.assignmentId,propertyId:actor.user.propertyId,receivingEmployeeId:actor.user.id},include:{order:{select:{outletId:true}}}});if(!assignment||!actor.outletIds.includes(assignment.order.outletId))throw Error("FORBIDDEN");
   if(assignment.acceptanceIdempotencyKey===body.idempotencyKey){if(assignment.acceptancePayloadHash!==payloadHash)throw Error("IDEMPOTENCY_CONFLICT");return {handover:{id:assignment.id,status:assignment.status}}}
   const claimed=await tx.serviceAssignment.updateMany({where:{id:assignment.id,status:"REQUESTED",version:body.expectedVersion,receivingEmployeeId:actor.user.id},data:{status:"ACCEPTED",acceptedAt:new Date(),acceptanceIdempotencyKey:body.idempotencyKey,acceptancePayloadHash:payloadHash,verificationRef:actor.verificationId,version:{increment:1}}});if(claimed.count!==1)throw Error("STALE_TASK");
   await tx.order.update({where:{id:assignment.orderId},data:{currentServiceEmployeeId:actor.user.id}});
   return {handover:{id:assignment.id,status:"ACCEPTED"}};
  }
  if(!body.taskId)throw Error("TASK_REQUIRED");
  const task=await tx.operationalTask.findFirst({where:{id:body.taskId,propertyId:actor.user.propertyId},include:{assignedTo:true}});if(!task)throw Error("FORBIDDEN");assertStaffTaskAccess(task,{id:actor.user.id,propertyId:actor.user.propertyId,outletIds:actor.outletIds,permissions:actor.user.permissions});
  const retry=await tx.operationalTaskEvent.findFirst({where:{actorId:actor.user.id,idempotencyKey:body.idempotencyKey}});if(retry){if(retry.payloadHash!==payloadHash)throw Error("IDEMPOTENCY_CONFLICT");if(task.assignedToId!==actor.user.id)throw Error("FORBIDDEN");return {task}}
  if(task.assignedToId&&task.assignedToId!==actor.user.id)throw Error("FORBIDDEN");
  const next=nextStaffTaskStatus(task.status,body.action as "ACKNOWLEDGE"|"START"|"COMPLETE"|"ADD_NOTE");
  if(body.action==="ADD_NOTE"&&!body.note)throw Error("NOTE_REQUIRED");
  const now=new Date();const data:Record<string,unknown>={version:{increment:1},...(body.action==="ACKNOWLEDGE"?{assignedToId:actor.user.id,status:next,acknowledgedAt:now}:{}),...(body.action==="START"?{status:next,startedAt:now}:{}),...(body.action==="COMPLETE"?{status:next,completedAt:now}:{})};
  const changed=await tx.operationalTask.updateMany({where:{id:task.id,version:body.expectedVersion,status:task.status,...(task.assignedToId?{assignedToId:actor.user.id}:{assignedToId:null})},data});if(changed.count!==1)throw Error("STALE_TASK");
  await tx.operationalTaskEvent.create({data:{taskId:task.id,actorId:actor.user.id,action:body.action,fromStatus:task.status,toStatus:next,note:body.note,idempotencyKey:body.idempotencyKey,payloadHash,verificationRef:actor.verificationId}});
  if(body.action==="COMPLETE"&&task.roomId&&["HOUSEKEEPING","MAINTENANCE","ROOM_READINESS"].includes(task.type)){
   const outcome=task.type==="ROOM_READINESS"?{readiness:"READY" as const,housekeepingStatus:"CLEAR",maintenanceStatus:"CLEAR"}:task.type==="HOUSEKEEPING"?{readiness:"INSPECTION_REQUIRED" as const,housekeepingStatus:"COMPLETED",maintenanceStatus:"CLEAR"}:{readiness:"INSPECTION_REQUIRED" as const,housekeepingStatus:"CLEAR",maintenanceStatus:"COMPLETED"};
   const state=await tx.roomServiceState.upsert({where:{roomId:task.roomId},create:{roomId:task.roomId,updatedById:actor.user.id,...outcome},update:{updatedById:actor.user.id,version:{increment:1},...outcome}});
   await tx.roomServiceEvent.create({data:{roomId:task.roomId,actorId:actor.user.id,taskId:task.id,readiness:state.readiness,housekeeping:state.housekeepingStatus,maintenance:state.maintenanceStatus,note:body.note,idempotencyKey:body.idempotencyKey!,payloadHash,verificationRef:actor.verificationId}});
  }
  if(body.action==="COMPLETE")await tx.notification.create({data:{propertyId:task.propertyId,userId:task.createdById,type:"SYSTEM",title:"Operational task completed",body:`Task ${task.id.slice(-8).toUpperCase()} is ready for review.`,entityType:"OperationalTask",entityId:task.id}});
  return {task:await tx.operationalTask.findUniqueOrThrow({where:{id:task.id}})};
 },{isolationLevel:"Serializable"});
 return NextResponse.json(result,{headers});
 }catch(error){const message=error instanceof Error?error.message:"";const status=["FORBIDDEN","STAFF_VERIFICATION_REQUIRED"].includes(message)?403:["STALE_TASK","IDEMPOTENCY_CONFLICT"].includes(message)?409:400;return NextResponse.json({error:status===403?"This task is not assigned to your verified service area.":status===409?"This task changed. Refresh and try again.":"The task action could not be recorded."},{status,headers})}}

async function read(userId:string,propertyId:string,outletIds:string[],permissions:string[]){
 const [tasks,handovers]=await Promise.all([
  prisma.operationalTask.findMany({where:{propertyId,serviceArea:{in:outletIds},status:{notIn:["CANCELLED"]},OR:[{assignedToId:userId},{assignedToId:null,assignedDepartment:{not:null}}]},orderBy:[{priority:"desc"},{dueAt:"asc"}],take:50,include:{assignedTo:{select:{id:true,name:true,staffId:true}},createdBy:{select:{id:true,name:true}},events:{orderBy:{createdAt:"asc"},take:30,include:{actor:{select:{name:true}}}}}}),
  prisma.serviceAssignment.findMany({where:{propertyId,receivingEmployeeId:userId,status:"REQUESTED",order:{outletId:{in:outletIds}}},select:{id:true,status:true,reason:true,version:true,createdAt:true,order:{select:{id:true,reference:true,serviceLocation:true}}},orderBy:{createdAt:"desc"}}),
 ]);
 return {tasks:tasks.filter(t=>taskDepartmentAuthorized(t.assignedDepartment,permissions)).map(safeTaskProjection),handovers:handovers.map(h=>({id:h.id,status:h.status,reason:h.reason,version:h.version,createdAt:h.createdAt.toISOString(),order:h.order}))};
}
