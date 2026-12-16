import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getStaffContext } from "@/lib/staff-access";
import { serviceActor } from "@/lib/staff-service-actor";
import { guestOrderSource,pendingGuestOrder } from "@/lib/room-service-routing";
import { emitOperationalEvent } from "@/lib/operational-events";
import { prisma } from "@/lib/prisma";

const requestSchema=z.object({orderId:z.string().min(1).max(80),verificationToken:z.string().min(1),deviceId:z.string().min(1).max(80)});
const departmentsSchema=z.array(z.enum(["KITCHEN","INDOOR_BAR"])).min(1);

export async function POST(request:Request){
 const context=await getStaffContext();
 if(!context?.allowed.includes("reception"))return Response.json({error:"Open Staff Orders at Reception."},{status:403});
 const parsed=requestSchema.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return Response.json({error:"Select an order and verify your Staff ID and PIN."},{status:400});
 const {orderId}=parsed.data;
 let actor;
 try{actor=await serviceActor(context,parsed.data,"RECEPTION")}
 catch{return Response.json({error:"Verify your Reception staff ID and PIN again."},{status:403})}

 const propertyId=context.user.propertyId;
 try{
  return await prisma.$transaction(async tx=>{
   const order=await tx.order.findFirst({
    where:{id:orderId,originDevice:guestOrderSource,intendedPaymentPoint:"RECEPTION",outlet:{propertyId,type:"HOTEL"}},
    select:{reference:true,status:true,staffId:true,items:{select:{destination:true}},productionTickets:{select:{id:true},take:1}},
   });
   if(!order||["DRAFT","CANCELLED","VOIDED","COMPLETED"].includes(order.status))return Response.json({error:"This room order is unavailable."},{status:404});
   if(order.productionTickets.length)return Response.json({forwarded:true});
   if(order.status!=="OPEN"||!order.items.length)return Response.json({error:"This room order cannot be forwarded."},{status:409});
   if(await tx.auditLog.findFirst({where:{propertyId,after:{path:["verificationId"],equals:actor.verificationId}},select:{id:true}})){
    return Response.json({error:"This verification has already been used. Verify again."},{status:409});
   }
   const destinations=departmentsSchema.safeParse([...new Set(order.items.map(item=>item.destination))]);
   if(!destinations.success)return Response.json({error:"This room order has an invalid production destination."},{status:409});
   const departments=destinations.data;
   await tx.order.update({
    where:{id:orderId,...pendingGuestOrder},
    data:{
     staffId:actor.user.id,
     status:departments.includes("KITCHEN")?"SENT_TO_KITCHEN":"OPEN",
     productionTickets:{create:departments.map(department=>({propertyId,department,reference:`PRD-${randomUUID().slice(0,10).toUpperCase()}`}))},
    },
   });
   await tx.auditLog.create({data:{
    propertyId,userId:actor.user.id,module:"Room Service",action:"FORWARD_GUEST_ORDER",status:"Success",
    entityType:"Order",entityId:orderId,description:`Forwarded ${order.reference} to ${departments.join(", ")}`,
    after:{...actor.attribution,previousAssignedEmployeeId:order.staffId},
   }});
   await emitOperationalEvent(tx,{propertyId,audience:"STAFF",entityType:"Order",entityId:orderId,eventType:"GUEST_ORDER_FORWARDED",recordVersion:1,targetDepartment:"RECEPTION"});
   return Response.json({forwarded:true});
  },{isolationLevel:"Serializable"});
 }catch{
  return Response.json({error:"Couldn’t confirm the order was forwarded. Refresh the queue and retry if it is still waiting."},{status:503});
 }
}
