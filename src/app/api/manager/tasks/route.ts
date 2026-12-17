import { serviceLocationLabel } from "@/lib/service-location-label";
import {createHash} from "node:crypto";
import {NextResponse} from "next/server";
import {z} from "zod";
import {prisma} from "@/lib/prisma";
import {authorizationStatus,requireManagerOperationalAccess} from "@/lib/authorization";
import {assertManagerTaskPermission,safeTaskProjection} from "@/lib/operational-task-policy";

const types=["ORDER_FOLLOW_UP","KITCHEN_FOLLOW_UP","BAR_FOLLOW_UP","LOUNGE_FOLLOW_UP","HOUSEKEEPING","MAINTENANCE","ROOM_READINESS","GUEST_REQUEST","LAUNDRY_FOLLOW_UP","LAUNDRY_INCIDENT","HALL_SETUP","HALL_SERVICE"] as const;
const base=z.object({action:z.enum(["CREATE","PRIORITY","DUE","REASSIGN","CANCEL","REVIEW","REQUEST_EXPLANATION","SERVICE_HANDOVER"]),idempotencyKey:z.string().uuid(),taskId:z.string().optional(),expectedVersion:z.number().int().nonnegative().optional(),type:z.enum(types).optional(),title:z.string().trim().min(3).max(160).optional(),note:z.string().trim().max(1000).optional(),reason:z.string().trim().max(1000).optional(),serviceArea:z.string().trim().min(1).max(80).optional(),assignedDepartment:z.string().trim().max(80).optional().nullable(),assignedToId:z.string().optional().nullable(),priority:z.enum(["LOW","NORMAL","HIGH","URGENT"]).optional(),dueAt:z.string().datetime().optional().nullable(),orderId:z.string().optional(),orderItemId:z.string().optional(),reservationId:z.string().optional(),laundryOrderId:z.string().optional(),hallBookingId:z.string().optional(),roomId:z.string().optional(),receivingEmployeeId:z.string().optional()});
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const noStore={"Cache-Control":"private, no-store"};

export async function GET(request?: Request){try{
 const account=await requireManagerOperationalAccess("manager");
 const orderId=request?new URL(request.url).searchParams.get("orderId"):null;
 const [tasks,staff,orders,production,laundry,reservations,halls,rooms]=await Promise.all([
  prisma.operationalTask.findMany({
   where:{propertyId:account.propertyId,...(orderId?{orderId}:{})},orderBy:[{status:"asc"},{dueAt:"asc"},{createdAt:"desc"}],take:100,
   include:{assignedTo:{select:{id:true,name:true,staffId:true}},createdBy:{select:{id:true,name:true}},events:{orderBy:{createdAt:"asc"},take:30,include:{actor:{select:{name:true}}}}},
  }),
  prisma.user.findMany({where:{propertyId:account.propertyId,active:true,role:{in:["STAFF","MANAGER"]},NOT:{permissions:{hasSome:["pos.login","kitchen.station"]}},permissions:{hasSome:["*","task.execute"]},outlets:{some:{}}},select:{id:true,name:true,staffId:true,permissions:true,outlets:{select:{outlet:{select:{id:true,name:true,type:true}}},orderBy:{outlet:{name:"asc"}}}},orderBy:{name:"asc"}}),
  prisma.order.findMany({where:{outlet:{propertyId:account.propertyId},status:{notIn:["COMPLETED","CANCELLED"]}},take:40,orderBy:{createdAt:"desc"},select:{id:true,reference:true,outletId:true,serviceLocation:true}}),
  prisma.productionTicket.findMany({where:{propertyId:account.propertyId,status:{not:"COLLECTED"}},take:40,orderBy:{createdAt:"desc"},select:{id:true,reference:true,department:true,order:{select:{id:true,reference:true,outletId:true}}}}),
  prisma.laundryOrder.findMany({where:{propertyId:account.propertyId,status:{notIn:["DELIVERED","CANCELLED"]}},take:30,orderBy:{createdAt:"desc"},select:{id:true,reference:true}}),
  prisma.reservation.findMany({where:{room:{outlet:{propertyId:account.propertyId}},status:{in:["CONFIRMED","CHECKED_IN"]}},take:30,orderBy:{checkInAt:"asc"},select:{id:true,reference:true}}),
  prisma.hallBooking.findMany({where:{propertyId:account.propertyId,status:{in:["TENTATIVE","CONFIRMED"]}},take:30,orderBy:{startsAt:"asc"},select:{id:true,reference:true}}),
  prisma.room.findMany({where:{outlet:{propertyId:account.propertyId,type:"HOTEL"}},take:30,orderBy:{number:"asc"},select:{id:true,number:true,outletId:true}}),
 ]);
 const sources=[...orders.map(o=>({kind:"ORDER",id:o.id,reference:o.reference,serviceArea:o.outletId,label:o.serviceLocation??o.reference})),...production.map(p=>({kind:p.department,id:p.id,orderId:p.order?.id,reference:p.reference,serviceArea:p.order?.outletId??null,label:`${serviceLocationLabel(p.department)} · ${p.order?.reference??p.reference}`})),...rooms.map(x=>({kind:"ROOM",id:x.id,reference:`Room ${x.number}`,serviceArea:x.outletId,label:`Room ${x.number}`})),...laundry.map(x=>({kind:"LAUNDRY",id:x.id,reference:x.reference,serviceArea:null,label:x.reference})),...reservations.map(x=>({kind:"GUEST",id:x.id,reference:x.reference,serviceArea:null,label:x.reference})),...halls.map(x=>({kind:"HALL",id:x.id,reference:x.reference,serviceArea:null,label:x.reference}))];
 return NextResponse.json({permissions:Object.fromEntries(Object.entries({assign:"task.assign",priority:"task.priority",due:"task.due",reassign:"task.reassign",review:"task.review",explanation:"task.request_explanation",serviceHandover:"service.assign"}).map(([k,p])=>[k,account.role==="MANAGER"&&(account.permissions.includes("*")||account.permissions.includes(p))])),tasks:tasks.map(safeTaskProjection),staff:staff.map(s=>({id:s.id,name:s.name,staffId:s.staffId,outlets:s.outlets.map(assignment=>assignment.outlet)})),sources},{headers:noStore});
 }catch(error){return NextResponse.json({error:"Task workspace is unavailable."},{status:authorizationStatus(error)??500,headers:noStore})}}

export async function POST(request:Request){try{
 const account=await requireManagerOperationalAccess("manager");const parsed=base.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Check the task details."},{status:400,headers:noStore});const body=parsed.data;assertManagerTaskPermission(account,body.action);if(body.action==="CREATE"&&body.priority&&body.priority!=="NORMAL")assertManagerTaskPermission(account,"PRIORITY");if(body.action==="CREATE"&&body.dueAt)assertManagerTaskPermission(account,"DUE");
 const payloadHash=hash(body);
 const result=await prisma.$transaction(async tx=>{
  const retry=await tx.operationalTaskEvent.findFirst({
   where:{actorId:account.id,idempotencyKey:body.idempotencyKey},
   include:{task:{include:{assignedTo:{select:{id:true,name:true,staffId:true}},createdBy:{select:{id:true,name:true}},events:{orderBy:{createdAt:"asc"},include:{actor:{select:{name:true}}}}}}},
  });
  if(retry){if(retry.payloadHash!==payloadHash)throw Error("IDEMPOTENCY_CONFLICT");return retry.task}
  if(body.action==="CREATE"){
   if(!body.type||!body.title||!body.serviceArea||(!body.assignedToId&&!body.assignedDepartment))throw Error("TASK_DETAILS_REQUIRED");
   // The existing generic task drawer uses its orderId slot for untyped source
   // IDs. Resolve a room source on the server before any ownership check/write.
   if(body.type==="ROOM_READINESS"&&body.orderId){body.roomId=body.orderId;body.orderId=undefined}
   if(body.assignedToId)await assertEligible(tx,account.propertyId,body.assignedToId,body.serviceArea);
   await assertSources(tx,account.propertyId,body);
   const task=await tx.operationalTask.create({data:{propertyId:account.propertyId,type:body.type,status:body.assignedToId?"ASSIGNED":"OPEN",title:body.title,note:body.note,serviceArea:body.serviceArea,assignedDepartment:body.assignedDepartment||null,assignedToId:body.assignedToId||null,createdById:account.id,priority:body.priority??"NORMAL",dueAt:body.dueAt?new Date(body.dueAt):null,orderId:body.orderId,orderItemId:body.orderItemId,reservationId:body.reservationId,laundryOrderId:body.laundryOrderId,hallBookingId:body.hallBookingId,roomId:body.roomId}});
   await tx.operationalTaskEvent.create({data:{taskId:task.id,actorId:account.id,action:"ASSIGNED",toStatus:task.status,note:body.note,idempotencyKey:body.idempotencyKey,payloadHash}});
   if(body.assignedToId)await safeNotice(tx,account.propertyId,body.assignedToId,task.id,"Operational task assigned",`Task ${task.id.slice(-8).toUpperCase()} requires acknowledgement.`);
   await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Operational Tasks",action:"CREATE_TASK",status:"Success",entityType:"OperationalTask",entityId:task.id,description:`Created task ${task.title}`,after:{status:task.status}}});
   return tx.operationalTask.findUniqueOrThrow({where:{id:task.id},include:{assignedTo:{select:{id:true,name:true,staffId:true}},createdBy:{select:{id:true,name:true}},events:{orderBy:{createdAt:"asc"},include:{actor:{select:{name:true}}}}}});
  }
  if(body.action==="SERVICE_HANDOVER"){
   if(!body.orderId||!body.receivingEmployeeId||!body.reason)throw Error("HANDOVER_DETAILS_REQUIRED");
   const order=await tx.order.findFirst({where:{id:body.orderId,outlet:{propertyId:account.propertyId}},select:{id:true,staffId:true,currentServiceEmployeeId:true,outletId:true}});if(!order)throw Error("FORBIDDEN");
   await assertEligible(tx,account.propertyId,body.receivingEmployeeId,order.outletId);
   const existing=await tx.serviceAssignment.findUnique({where:{requestedById_idempotencyKey:{requestedById:account.id,idempotencyKey:body.idempotencyKey}}});if(existing){if(existing.payloadHash!==payloadHash)throw Error("IDEMPOTENCY_CONFLICT");return existing}
   const assignment=await tx.serviceAssignment.create({data:{propertyId:account.propertyId,orderId:order.id,previousEmployeeId:order.currentServiceEmployeeId??order.staffId,receivingEmployeeId:body.receivingEmployeeId,requestedById:account.id,approvedById:account.id,reason:body.reason,idempotencyKey:body.idempotencyKey,payloadHash}});
   await safeNotice(tx,account.propertyId,body.receivingEmployeeId,assignment.id,"Service handover requested",`A service handover requires your acceptance.`);return assignment;
  }
  if(!body.taskId||body.expectedVersion===undefined)throw Error("TASK_VERSION_REQUIRED");
  const task=await tx.operationalTask.findFirst({where:{id:body.taskId,propertyId:account.propertyId}});if(!task)throw Error("FORBIDDEN");
  const data:Record<string,unknown>={version:{increment:1}};const action=body.action;const note=body.reason??body.note??null;
  if(body.action==="PRIORITY"){if(!body.priority)throw Error("TASK_DETAILS_REQUIRED");data.priority=body.priority}
  if(body.action==="DUE")data.dueAt=body.dueAt?new Date(body.dueAt):null;
  if(body.action==="REASSIGN"){if(!body.reason||(!body.assignedToId&&!body.assignedDepartment)||["COMPLETED","CANCELLED"].includes(task.status))throw Error("REASSIGNMENT_DENIED");if(body.assignedToId)await assertEligible(tx,account.propertyId,body.assignedToId,body.serviceArea??task.serviceArea);data.assignedToId=body.assignedToId??null;data.assignedDepartment=body.assignedDepartment??null;data.serviceArea=body.serviceArea??task.serviceArea;data.status=body.assignedToId?"ASSIGNED":"OPEN";data.acknowledgedAt=null;data.startedAt=null}
  if(body.action==="CANCEL"){if(!body.reason||["COMPLETED","CANCELLED"].includes(task.status))throw Error("CANCELLATION_DENIED");data.status="CANCELLED";data.cancelledAt=new Date();data.cancellationReason=body.reason}
  if(body.action==="REVIEW"){if(task.status!=="COMPLETED")throw Error("REVIEW_DENIED");data.reviewedAt=new Date()}
  if(body.action==="REQUEST_EXPLANATION"){if(!body.note)throw Error("EXPLANATION_DETAILS_REQUIRED")}
  const changed=await tx.operationalTask.updateMany({where:{id:task.id,propertyId:account.propertyId,version:body.expectedVersion},data});if(changed.count!==1)throw Error("STALE_TASK");
  const updated=await tx.operationalTask.findUniqueOrThrow({where:{id:task.id}});
  await tx.operationalTaskEvent.create({data:{taskId:task.id,actorId:account.id,action,fromStatus:task.status,toStatus:updated.status,note,idempotencyKey:body.idempotencyKey,payloadHash}});
  if(updated.assignedToId)await safeNotice(tx,account.propertyId,updated.assignedToId,updated.id,"Operational task updated",`Task ${updated.id.slice(-8).toUpperCase()} has an operational update.`);
  await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Operational Tasks",action,status:"Success",entityType:"OperationalTask",entityId:task.id,description:`Updated task ${task.title}`,before:{status:task.status},after:{status:updated.status}}});
  return tx.operationalTask.findUniqueOrThrow({where:{id:task.id},include:{assignedTo:{select:{id:true,name:true,staffId:true}},createdBy:{select:{id:true,name:true}},events:{orderBy:{createdAt:"asc"},include:{actor:{select:{name:true}}}}}});
 },{isolationLevel:"Serializable"});
 return NextResponse.json({task:"type" in result&&"title" in result?safeTaskProjection(result as never):undefined,serviceAssignment:"receivingEmployeeId" in result?{id:result.id,status:result.status}:undefined},{headers:noStore});
 }catch(error){const message=error instanceof Error?error.message:"";const status=authorizationStatus(error)??(message==="FORBIDDEN"?403:["STALE_TASK","IDEMPOTENCY_CONFLICT"].includes(message)?409:400);return NextResponse.json({error:status===409?"This task changed. Refresh and try again.":status===403?"You are not authorized for this task action.":"The task action could not be recorded."},{status,headers:noStore})}}

type Tx=Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
async function assertEligible(tx:Tx,propertyId:string,userId:string,serviceArea:string){const employee=await tx.user.findFirst({where:{id:userId,propertyId,active:true,role:{in:["STAFF","MANAGER"]},NOT:{permissions:{hasSome:["pos.login","kitchen.station"]}},permissions:{hasSome:["*","task.execute"]},outlets:{some:{outletId:serviceArea}}},select:{id:true}});if(!employee)throw Error("INELIGIBLE_ASSIGNEE")}
async function assertSources(tx:Tx,propertyId:string,body:z.infer<typeof base>){if(body.orderId&&!await tx.order.findFirst({where:{id:body.orderId,outlet:{propertyId}},select:{id:true}}))throw Error("FORBIDDEN");if(body.orderItemId&&!await tx.orderItem.findFirst({where:{id:body.orderItemId,order:{outlet:{propertyId}},...(body.orderId?{orderId:body.orderId}:{})},select:{id:true}}))throw Error("FORBIDDEN");if(body.reservationId&&!await tx.reservation.findFirst({where:{id:body.reservationId,room:{outlet:{propertyId}}},select:{id:true}}))throw Error("FORBIDDEN");if(body.laundryOrderId&&!await tx.laundryOrder.findFirst({where:{id:body.laundryOrderId,propertyId},select:{id:true}}))throw Error("FORBIDDEN");if(body.hallBookingId&&!await tx.hallBooking.findFirst({where:{id:body.hallBookingId,propertyId},select:{id:true}}))throw Error("FORBIDDEN");if(body.roomId&&!await tx.room.findFirst({where:{id:body.roomId,outlet:{propertyId}},select:{id:true}}))throw Error("FORBIDDEN")}
async function safeNotice(tx:Tx,propertyId:string,userId:string,entityId:string,title:string,body:string){await tx.notification.create({data:{propertyId,userId,type:"SYSTEM",title,body,entityType:"OperationalTask",entityId}})}
