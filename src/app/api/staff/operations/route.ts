import { serviceActor } from "@/lib/staff-service-actor";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getStaffContext } from "@/lib/staff-access";
import { isMoneyReceived } from "@/lib/accounting";
import {createHash} from "node:crypto";
import {completeDrinkProduction,recordItemProduction,recordKitchenOnlyProduction,transitionProductionTicket} from "@/lib/production-service";
import {detectOperationalDiscrepancies} from "@/lib/discrepancy-detector";
const count=z.number().int().min(0).max(9999);
const schema=z.object({eventId:z.string().uuid(),verificationToken:z.string().optional(),deviceId:z.string().optional(),orderId:z.string().optional(),itemId:z.string().optional(),productId:z.string().optional(),action:z.enum(["ACCEPT","PREPARE","READY","COLLECT","PRODUCTION","KITCHEN_ONLY","SERVE","DRINK_READY","NOTE","CANCEL","CORRECTION","HANDOVER","PAYMENT_POINT"]),text:z.string().trim().max(500).optional(),received:count.optional(),prepared:count.optional(),rejected:count.optional(),extras:count.optional(),remakes:count.optional(),waste:count.optional()});
export async function POST(request:Request){
 let c=await getStaffContext();if(!c)return NextResponse.json({error:"Sign in at your POS."},{status:403});
 const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Check the action details."},{status:400});const d=parsed.data;
 let attribution:Record<string,unknown>={};
 const kitchenAction=["ACCEPT","PREPARE","READY","COLLECT","PRODUCTION","KITCHEN_ONLY"].includes(d.action);
 const verifiedPurpose=d.action==="SERVE"?"ORDER":kitchenAction?"KITCHEN":null;
 if(verifiedPurpose&&c.user.permissions.includes("pos.login")){
  try{
   if(!d.verificationToken||!d.deviceId)throw Error(verifiedPurpose==="KITCHEN"?"Verify the assigned Kitchen employee first.":"Verify the original ordering staff first.");
   const actor=await serviceActor(c,{verificationToken:d.verificationToken,deviceId:d.deviceId},verifiedPurpose);
   if(!actor.shift)throw Error("An active shift is required.");
   attribution=actor.attribution;
   c={...c,user:{id:actor.user.id,name:actor.user.name,staffId:actor.user.staffId,propertyId:actor.user.propertyId,permissions:actor.user.permissions},operationalAllowed:[verifiedPurpose==="KITCHEN"?"kitchen":"orders"],shift:{id:actor.shift.id,duty:actor.shift.duty,terminalId:actor.shift.terminalId,startedAt:actor.shift.startedAt.toISOString(),outlet:actor.shift.outlet}};
  }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Verify staff."},{status:403})}
 }
 if(!c.shift)return NextResponse.json({error:"An active assigned shift is required."},{status:403});
 const context=c;
 try{const result=await prisma.$transaction(async tx=>{
  const c=context;
  if(attribution.verificationId&&await tx.auditLog.findFirst({where:{propertyId:c.user.propertyId,after:{path:["verificationId"],equals:String(attribution.verificationId)}}}))throw Error("Verification already used. Verify staff again.");
  if(d.action==="SERVE"&&!await tx.shift.findFirst({where:{id:c.shift!.id,userId:c.user.id,endedAt:null}}))throw Error("This shift has ended.");
  const operationHash=createHash("sha256").update(JSON.stringify({action:d.action,orderId:d.orderId??null,itemId:d.itemId??null,productId:d.productId??null,text:d.text??null,received:d.received??null,prepared:d.prepared??null,rejected:d.rejected??null,extras:d.extras??null,remakes:d.remakes??null,waste:d.waste??null})).digest("hex");const previous=await tx.auditLog.findUnique({where:{id:d.eventId}});if(previous){if(previous.userId!==c.user.id||(previous.after as Record<string,unknown>|null)?.operationHash!==operationHash)throw Error("IDEMPOTENCY_KEY_REUSED");return{ok:true,duplicate:true}}
  const kitchen=["ACCEPT","PREPARE","READY","COLLECT","PRODUCTION","KITCHEN_ONLY"].includes(d.action);
  if(kitchen&&!c.operationalAllowed.includes("kitchen"))throw Error("Kitchen duty required");
  if(d.action==="KITCHEN_ONLY"){
   if(!d.text||!d.prepared||!d.productId)throw Error("Select an item, quantity and reason");
   const product=await tx.product.findFirst({where:{id:d.productId,propertyId:c.user.propertyId,active:true,productionClass:"FOOD"}});if(!product)throw Error("Select a configured food item");
   const production=await recordKitchenOnlyProduction(tx,{id:c.user.id,propertyId:c.user.propertyId,shiftId:c.shift!.id},{operationId:d.eventId,productId:product.id,quantity:d.prepared,reason:d.text});
   await tx.auditLog.create({data:{id:d.eventId,propertyId:c.user.propertyId,userId:c.user.id,module:"Kitchen",action:"KITCHEN_ONLY_PRODUCTION",status:"Pending Review",entityType:"ProductionTicket",entityId:production.ticketId,description:"Kitchen-only production recorded for review.",after:{operationHash,productId:product.id,quantity:d.prepared,shiftId:c.shift!.id,terminal:c.shift!.terminalId,productionEventId:production.eventId}}});
   await tx.notification.create({data:{propertyId:c.user.propertyId,type:"APPROVAL",title:"Kitchen-only production requires review",body:"A kitchen-only production record requires review.",entityType:"KitchenProduction",entityId:d.eventId}});return{ok:true};
  }
  const order=await tx.order.findFirst({where:{id:d.orderId,outlet:{propertyId:c.user.propertyId}},include:{items:true}});if(!order)throw Error("Order unavailable");
  if(!kitchen&&!(order.staffId===c.user.id&&c.operationalAllowed.includes("orders"))&&!(order.outletId===c.shift!.outlet.id&&(c.operationalAllowed.includes("indoor-bar")||c.operationalAllowed.includes("lounge"))))throw Error("This order is outside your assignment");
  if(["COMPLETED","CANCELLED","VOIDED"].includes(order.status)&&!["NOTE","CORRECTION"].includes(d.action))throw Error("Order is closed");
  let action=d.action as string,description=d.text??d.action;
  if(d.action==="PRODUCTION"){
   const item=order.items.find(i=>i.id===d.itemId&&i.destination==="KITCHEN");if(!item)throw Error("Select a kitchen item");
   if([d.received,d.prepared,d.rejected,d.extras,d.remakes,d.waste].some(v=>v===undefined))throw Error("Enter all production quantities");
   if((d.rejected!+d.extras!+d.remakes!+d.waste!>0||d.prepared!>Number(item.quantity))&&!d.text)throw Error("A reason is required for production exceptions");
   await recordItemProduction(tx,{id:c.user.id,propertyId:c.user.propertyId,shiftId:c.shift!.id},{operationId:d.eventId,orderId:order.id,itemId:item.id,department:"KITCHEN",values:{received:d.received!,prepared:d.prepared!,rejected:d.rejected!,extra:d.extras!,remake:d.remakes!,waste:d.waste!},reason:d.text});action="RECORD_PRODUCTION";description=`Production recorded for ${order.reference}`;
  }else if(["ACCEPT","PREPARE","READY","COLLECT"].includes(d.action)){
   description=d.action==="ACCEPT"?"ACCEPTED":d.action==="PREPARE"?"PREPARING":d.action==="READY"?"READY":"COLLECTED";await transitionProductionTicket(tx,{id:c.user.id,propertyId:c.user.propertyId,shiftId:c.shift!.id},{operationId:d.eventId,orderId:order.id,department:"KITCHEN",next:description as "ACCEPTED"|"PREPARING"|"READY"|"COLLECTED"});action="KITCHEN_STAGE";
  }else if(d.action==="SERVE"){
   if(order.staffId!==c.user.id)throw Error("Only the staff member who opened this order can mark it served.");
   const stages=await tx.auditLog.findMany({where:{entityId:order.id,action:{in:["KITCHEN_STAGE","DRINK_READY"]}}});
   if(order.items.some(i=>i.destination==="KITCHEN")&&!stages.some(e=>e.action==="KITCHEN_STAGE"&&e.description==="COLLECTED"))throw Error("Kitchen must record collection before service");
   if(order.items.some(i=>i.destination!=="KITCHEN")&&!stages.some(e=>e.action==="DRINK_READY"))throw Error("Record drinks as prepared first");action="MARK_SERVED";
   const receipts=await tx.payment.findMany({where:{orderId:order.id},include:{refunds:true}});const refunds=await tx.refund.findMany({where:{orderId:order.id}});
   const received=receipts.filter(p=>isMoneyReceived(p.method,p.status)).reduce((s,p)=>s+Number(p.amountMinor)-p.refunds.reduce((v,r)=>v+Number(r.amountMinor),0),0);
   if(received>=Number(order.totalMinor)-refunds.reduce((s,r)=>s+Number(r.amountMinor),0))await tx.order.update({where:{id:order.id},data:{status:"COMPLETED",completedAt:new Date()}});
  }else if(d.action==="DRINK_READY"){
   const destination=c.operationalAllowed.includes("indoor-bar")?"INDOOR_BAR":c.operationalAllowed.includes("lounge")?"LOUNGE":null;
   if(!destination||order.items.some(i=>i.destination!=="KITCHEN"&&i.destination!==destination))throw Error("Drinks preparation is outside your assigned service area");
   await completeDrinkProduction(tx,{id:c.user.id,propertyId:c.user.propertyId,shiftId:c.shift!.id},{operationId:d.eventId,orderId:order.id,department:destination});
  }else if(d.action==="CANCEL"){if(!d.text)throw Error("A cancellation reason is required");action="REQUEST_CANCELLATION";
  }else if(["CORRECTION","HANDOVER","PAYMENT_POINT"].includes(d.action)){if(!d.text)throw Error("Enter the reason and requested change");action=`REQUEST_${d.action}`;
  }else if(d.action==="NOTE"&&!d.text)throw Error("Enter a note");
  await tx.auditLog.create({data:{id:d.eventId,propertyId:c.user.propertyId,userId:c.user.id,module:kitchen?"Kitchen":"Staff Orders",action,status:action.startsWith("REQUEST_")?"Pending":"Success",entityType:"Order",entityId:order.id,description,after:{operationHash,action:d.action,text:d.text??null,received:d.received??null,prepared:d.prepared??null,rejected:d.rejected??null,extras:d.extras??null,remakes:d.remakes??null,waste:d.waste??null,itemId:d.itemId??null,...attribution,shiftId:c.shift!.id,terminal:c.shift!.terminalId}}});
  if(action.startsWith("REQUEST_"))await tx.notification.create({data:{propertyId:c.user.propertyId,outletId:order.outletId,type:"APPROVAL",title:`${action.replaceAll("_"," ")}: ${order.reference}`,body:`${c.user.name}: ${d.text}`,entityType:"OrderException",entityId:order.id}});
  return{ok:true};
 },{isolationLevel:"Serializable"});if(["PRODUCTION","KITCHEN_ONLY","READY","COLLECT","DRINK_READY","SERVE","CANCEL"].includes(d.action))await detectOperationalDiscrepancies(c.user.propertyId).catch(()=>undefined);return NextResponse.json(result)}catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Action could not be saved"},{status:400})}
}
