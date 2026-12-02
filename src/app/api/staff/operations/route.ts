import { serviceActor } from "@/lib/staff-service-actor";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getStaffContext } from "@/lib/staff-access";
import { isMoneyReceived } from "@/lib/accounting";
import {createHash} from "node:crypto";
import {completeDrinkProduction} from "@/lib/production-service";
import {detectOperationalDiscrepancies} from "@/lib/discrepancy-detector";
import {terminalRules} from "@/lib/staff-service-rules";
const count=z.number().int().min(0).max(9999);
const schema=z.object({eventId:z.string().uuid(),verificationToken:z.string().optional(),deviceId:z.string().optional(),orderId:z.string().optional(),itemId:z.string().optional(),productId:z.string().optional(),action:z.enum(["ACCEPT","PREPARE","READY","COLLECT","PRODUCTION","KITCHEN_ONLY","SERVE","DRINK_READY","NOTE","CANCEL","CORRECTION","HANDOVER","PAYMENT_POINT"]),text:z.string().trim().max(500).optional(),received:count.optional(),prepared:count.optional(),rejected:count.optional(),extras:count.optional(),remakes:count.optional(),waste:count.optional()});
export async function POST(request:Request){
 const c=await getStaffContext();if(!c)return NextResponse.json({error:"Sign in at your POS."},{status:403});
 const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Check the action details."},{status:400});const d=parsed.data;
 const kitchenAction=["ACCEPT","PREPARE","READY","COLLECT","PRODUCTION","KITCHEN_ONLY"].includes(d.action);
 if(kitchenAction)return NextResponse.json({error:"Kitchen production is available only in the dedicated Kitchen Station app."},{status:403});
 let actor:Awaited<ReturnType<typeof serviceActor>>;
 try{
  if(!c.user.permissions.includes("pos.login")||!d.verificationToken||!d.deviceId)throw Error("Verify the original ordering staff first.");
  actor=await serviceActor(c,{verificationToken:d.verificationToken,deviceId:d.deviceId},"ORDER");
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Verify staff."},{status:403})}
 const attribution=actor.attribution;
 const context=c;
 try{const result=await prisma.$transaction(async tx=>{
  const c=context;
  if(attribution.verificationId&&await tx.auditLog.findFirst({where:{propertyId:c.user.propertyId,after:{path:["verificationId"],equals:String(attribution.verificationId)}}}))throw Error("Verification already used. Verify staff again.");
  const operationHash=createHash("sha256").update(JSON.stringify({action:d.action,orderId:d.orderId??null,itemId:d.itemId??null,productId:d.productId??null,text:d.text??null,received:d.received??null,prepared:d.prepared??null,rejected:d.rejected??null,extras:d.extras??null,remakes:d.remakes??null,waste:d.waste??null})).digest("hex");const previous=await tx.auditLog.findUnique({where:{id:d.eventId}});if(previous){if(previous.userId!==actor.user.id||(previous.after as Record<string,unknown>|null)?.operationHash!==operationHash)throw Error("IDEMPOTENCY_KEY_REUSED");return{ok:true,duplicate:true}}
  const order=await tx.order.findFirst({where:{id:d.orderId,outlet:{propertyId:c.user.propertyId}},include:{items:true}});if(!order)throw Error("Order unavailable");
  const assignment=actor.user.outlets.find(item=>item.outletId===order.outletId);const terminal=terminalRules[c.user.staffId as keyof typeof terminalRules];
  if(order.staffId!==actor.user.id||!assignment)throw Error("This order is outside your assignment");
  if(!terminal||order.intendedPaymentPoint!==terminal.point)throw Error("Use the POS centre registered for this order.");
  if(["COMPLETED","CANCELLED","VOIDED"].includes(order.status)&&!["NOTE","CORRECTION"].includes(d.action))throw Error("Order is closed");
  let action=d.action as string;const description=d.text??d.action;
  if(d.action==="SERVE"){
   const stages=await tx.auditLog.findMany({where:{entityId:order.id,action:{in:["KITCHEN_STAGE","DRINK_READY"]}}});
   if(order.items.some(i=>i.destination==="KITCHEN")&&!stages.some(e=>e.action==="KITCHEN_STAGE"&&e.description==="COLLECTED"))throw Error("Kitchen must record collection before service");
   if(order.items.some(i=>i.destination!=="KITCHEN")&&!stages.some(e=>e.action==="DRINK_READY"))throw Error("Record drinks as prepared first");action="MARK_SERVED";
   const receipts=await tx.payment.findMany({where:{orderId:order.id},include:{refunds:true}});const refunds=await tx.refund.findMany({where:{orderId:order.id}});
   const received=receipts.filter(p=>isMoneyReceived(p.method,p.status)).reduce((s,p)=>s+Number(p.amountMinor)-p.refunds.reduce((v,r)=>v+Number(r.amountMinor),0),0);
   if(received>=Number(order.totalMinor)-refunds.reduce((s,r)=>s+Number(r.amountMinor),0))await tx.order.update({where:{id:order.id},data:{status:"COMPLETED",completedAt:new Date()}});
  }else if(d.action==="DRINK_READY"){
   const destination=assignment.outlet.type==="BAR"?"INDOOR_BAR":assignment.outlet.type==="LOUNGE"?"LOUNGE":null;
   if(!destination||terminal.type!==assignment.outlet.type||order.items.some(i=>i.destination!=="KITCHEN"&&i.destination!==destination))throw Error("Drinks preparation is outside your assigned service area");
   await completeDrinkProduction(tx,{id:actor.user.id,propertyId:c.user.propertyId,stationAccountId:c.user.id,deviceId:d.deviceId},{operationId:d.eventId,orderId:order.id,department:destination});
  }else if(d.action==="CANCEL"){if(!d.text)throw Error("A cancellation reason is required");action="REQUEST_CANCELLATION";
  }else if(["CORRECTION","HANDOVER","PAYMENT_POINT"].includes(d.action)){if(!d.text)throw Error("Enter the reason and requested change");action=`REQUEST_${d.action}`;
  }else if(d.action==="NOTE"&&!d.text)throw Error("Enter a note");
  await tx.auditLog.create({data:{id:d.eventId,propertyId:c.user.propertyId,userId:actor.user.id,module:"Staff Orders",action,status:action.startsWith("REQUEST_")?"Pending":"Success",entityType:"Order",entityId:order.id,description,after:{operationHash,action:d.action,text:d.text??null,received:d.received??null,prepared:d.prepared??null,rejected:d.rejected??null,extras:d.extras??null,remakes:d.remakes??null,waste:d.waste??null,itemId:d.itemId??null,...attribution,shiftId:null,terminal:c.user.staffId}}});
  if(action.startsWith("REQUEST_"))await tx.notification.create({data:{propertyId:c.user.propertyId,outletId:order.outletId,type:"APPROVAL",title:`${action.replaceAll("_"," ")}: ${order.reference}`,body:`${actor.user.name}: ${d.text}`,entityType:"OrderException",entityId:order.id}});
  return{ok:true};
 },{isolationLevel:"Serializable"});if(["PRODUCTION","KITCHEN_ONLY","READY","COLLECT","DRINK_READY","SERVE","CANCEL"].includes(d.action))await detectOperationalDiscrepancies(c.user.propertyId).catch(()=>undefined);return NextResponse.json(result)}catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Action could not be saved"},{status:400})}
}
