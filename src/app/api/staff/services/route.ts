import { claimStationOrder, stationSubmittedOrder } from "@/lib/staff-station-order";
import { terminalRules } from "@/lib/staff-service-rules";
import { assertOrderCollector } from "@/lib/staff-cash-policy";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getStaffContext } from "@/lib/staff-access";
import { pendingGuestOrder } from "@/lib/room-service-routing";
import { canCoverServiceLocations } from "@/lib/staff-service-rules";
import { serviceActor } from "@/lib/staff-service-actor";
import { laundryNextStage } from "@/lib/staff-service-rules";
import { staffPaymentLabels, staffPaymentMethods } from "@/lib/staff-payment-method";
import { orderBalance } from "@/lib/accounting";
const schema=z.object({verificationToken:z.string().min(1),deviceId:z.string().min(1).max(80),purpose:z.enum(["LAUNDRY","PAYMENT"]),action:z.enum(["CREATE","COUNT","STAGE","INCIDENT","NOTE","REQUEST","PAY","MARK_UNPAID"]),id:z.string().optional(),method:z.enum(staffPaymentMethods).optional(),terminalReference:z.string().trim().regex(/^(?:[A-Za-z0-9-]{4,80})?$/).transform(value=>value||undefined).optional(),transferReference:z.string().trim().max(100).transform(value=>value||undefined).optional(),confirmed:z.boolean().optional(),customerName:z.string().trim().min(2).max(120).optional(),customerEmail:z.email().max(180).optional(),promisedDate:z.iso.date().optional(),phone:z.string().trim().max(30).optional(),text:z.string().trim().max(1000).optional(),items:z.string().trim().max(500).optional(),service:z.enum(["WASHING","IRONING","WASH_AND_IRON","DRY_CLEAN"]).optional(),due:z.string().datetime().optional(),rateId:z.string().optional(),quantity:z.number().int().positive().max(999).optional(),guest:z.string().trim().max(120).optional(),room:z.string().trim().max(40).optional(),amount:z.number().int().positive().max(10000000000).optional(),tendered:z.number().int().nonnegative().max(10000000000).optional()});
const lagosDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" });
export async function POST(request:Request){
 const c=await getStaffContext();if(!c)return NextResponse.json({error:"Sign in at your POS centre."},{status:403});
 const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Check the service details."},{status:400});const d=parsed.data;
 if(!c.allowed.includes(d.purpose==="LAUNDRY"?"laundry":"pos"))return NextResponse.json({error:"Service is not accessible at this centre."},{status:403});
 let actor;try{actor=await serviceActor(c,d,d.purpose)}catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Verify staff again."},{status:403})}
 try{const result=await prisma.$transaction(async tx=>{
  if(await tx.auditLog.findFirst({where:{propertyId:c.user.propertyId,after:{path:["verificationId"],equals:actor.verificationId}}}))throw Error("Verification already used. Refresh records and verify again.");
  let entityId=d.id??"";const entityType=d.purpose==="LAUNDRY"?"LaundryOrder":"Order";let description=d.text??d.action;let receipt=null;let orderCompleted=false;let debtRecorded=false;
  if(d.purpose==="LAUNDRY"){
   if(d.action==="CREATE"){
    if(!d.rateId||!d.quantity||!d.due||!d.guest)throw Error("Select a configured laundry item, quantity, guest reference and due time.");const rate=await tx.laundryServiceRate.findFirst({where:{id:d.rateId,propertyId:c.user.propertyId,active:true,...(d.service?{service:d.service}:{})}});if(!rate)throw Error("Laundry creation requires an active configured service price.");const amount=rate.unitPriceMinor*BigInt(d.quantity);const order=await tx.laundryOrder.create({data:{reference:`LND-${crypto.randomUUID().slice(0,8).toUpperCase()}`,propertyId:c.user.propertyId,guestName:d.guest,roomNumber:d.room||null,itemSummary:`${d.quantity} × ${rate.itemName}`,service:rate.service,amountMinor:amount,dueAt:new Date(d.due),items:{create:{serviceRateId:rate.id,itemNameSnapshot:rate.itemName,quantity:d.quantity,unitPriceMinor:rate.unitPriceMinor,totalMinor:amount}}}});await tx.laundryEvent.create({data:{laundryOrderId:order.id,actorId:actor.user.id,type:"RECEIVED",itemCount:d.quantity,idempotencyKey:actor.verificationId,payloadHash:crypto.randomUUID(),verificationRef:actor.verificationId}});entityId=order.id;description=`${order.reference}: laundry received and counted by ${actor.user.name}`;
   }else{
   const order=await tx.laundryOrder.findFirst({where:{id:d.id,propertyId:c.user.propertyId}});if(!order)throw Error("Select a laundry order.");entityId=order.id;
   if(d.action==="COUNT"){if(!d.quantity)throw Error("Enter the independently confirmed item count.");if(await tx.laundryEvent.findFirst({where:{laundryOrderId:order.id,type:"ITEM_COUNT_CONFIRMED"}}))throw Error("Item count is already confirmed. Record any difference as an incident.");await tx.laundryEvent.create({data:{laundryOrderId:order.id,actorId:actor.user.id,type:"ITEM_COUNT_CONFIRMED",itemCount:d.quantity,idempotencyKey:actor.verificationId,payloadHash:String(d.quantity),verificationRef:actor.verificationId}});description=`${order.reference}: item count independently confirmed`;}
   else if(d.action==="STAGE"){if(order.status==="RECEIVED"&&!await tx.laundryEvent.findFirst({where:{laundryOrderId:order.id,type:"ITEM_COUNT_CONFIRMED"}}))throw Error("Confirm the received item count before processing.");const next=laundryNextStage(order.status,order.service);if(!next)throw Error("This order has no next processing stage.");if(next==="DELIVERED"&&order.paymentStatus!=="PAID")throw Error("Unpaid release requires management approval and payment at Reception POS.");const changed=await tx.laundryOrder.updateMany({where:{id:order.id,version:order.version,status:order.status},data:{status:next as "WASHING"|"IRONING"|"READY"|"DELIVERED",version:{increment:1},...(next==="DELIVERED"?{deliveredAt:new Date()}:{})}});if(changed.count!==1)throw Error("Laundry record changed. Refresh and retry.");const eventType=next==="READY"?"READY":next==="DELIVERED"?"DELIVERED":"PROCESSING_STARTED";await tx.laundryEvent.create({data:{laundryOrderId:order.id,actorId:actor.user.id,type:eventType,idempotencyKey:actor.verificationId,payloadHash:next,verificationRef:actor.verificationId}});description=`${order.reference}: ${order.status} → ${next}`;}
   else if(!d.text||d.text.length<5)throw Error("Provide the incident, note or request details.");else if(d.action==="INCIDENT")await tx.laundryEvent.create({data:{laundryOrderId:order.id,actorId:actor.user.id,type:"INCIDENT",note:d.text,idempotencyKey:actor.verificationId,payloadHash:d.text,verificationRef:actor.verificationId}});
   }
  }else{
   if(!d.id||!["PAY","MARK_UNPAID"].includes(d.action))throw Error("Choose an order and payment outcome.");
   const order=await tx.order.findFirst({where:{id:d.id,serviceType:{not:"CAR_WASH"},outlet:{propertyId:c.user.propertyId},status:{notIn:["DRAFT","VOIDED","CANCELLED"]},OR:[{originDevice:null},{NOT:pendingGuestOrder}]},include:{payments:{include:{refunds:true}},refunds:true,debt:true,staff:{select:{name:true}}}});if(!order)throw Error("Order is not routed to this POS.");
   if(order.serviceType==="LODGING"&&order.status==="OPEN")throw Error("Record lodging instalments under Reception / Rooms.");
   if (order.staffId !== actor.user.id) {
    const point = terminalRules[c.user.staffId as keyof typeof terminalRules]?.point;
    const stationCanCollect = order.staffId === c.user.id || order.intendedPaymentPoint === point ||
      (point && point !== "RECEPTION" && ["INDOOR_BAR", "LOUNGE"].includes(order.intendedPaymentPoint ?? ""));
    if (!stationCanCollect || !await stationSubmittedOrder(tx, c.user.propertyId, order.id, order.staffId)) {
     assertOrderCollector(order.staffId,actor.user.id);
    }
    if (order.currentServiceEmployeeId) assertOrderCollector(order.currentServiceEmployeeId, actor.user.id);
    else await claimStationOrder(tx, order.id, order.staffId, actor.user.id);
   }
   if(!canCoverServiceLocations(actor.user)&&!actor.user.outlets.some(assignment=>assignment.outletId===order.outletId))throw Error("This order is outside your assigned service area.");
   const orderId = order.id;
   entityId=orderId;
   const balance=Number(orderBalance(order));
   if(balance<=0)throw Error("This order has no outstanding balance.");
   async function saveDebt() {
    if(!d.customerName||!d.phone||d.phone.replace(/\D/g,"").length<7||!/^[+0-9()\s-]+$/.test(d.phone)||!d.promisedDate||d.promisedDate<lagosDate.format(new Date()))throw Error("Enter a customer name, valid phone number and a promised payment date of today or later.");
    const details={customerName:d.customerName,phone:d.phone,email:d.customerEmail??null,promisedDate:new Date(`${d.promisedDate}T00:00:00Z`)};
    await tx.orderDebt.upsert({where:{orderId},create:{orderId,...details},update:details});
    debtRecorded=true;
   }
   if(d.action==="MARK_UNPAID"){
    await saveDebt();
    description=`Outstanding balance recorded for ${order.reference} by ${actor.user.name}`;
   }else{
    const method=d.method??"CASH";
    const amount=d.amount;
    if(!amount||amount<=0||!Number.isSafeInteger(amount)||amount>balance||amount>10_000_000_000)throw Error("Enter an amount within the actual outstanding balance.");
    if(method==="CASH"&&d.tendered!==undefined&&d.tendered<amount)throw Error("Cash tendered must cover this payment allocation.");
    if(method==="POS_CARD"&&!d.confirmed)throw Error("Confirm that the terminal approved the charge.");
    if(method==="BANK_TRANSFER"&&!d.confirmed)throw Error("Confirm the credit in the hotel bank account.");
    const reference=(method==="BANK_TRANSFER"?d.transferReference:method==="POS_CARD"?d.terminalReference:undefined)?.toUpperCase();
    if(reference&&await tx.payment.findFirst({where:{terminalReference:reference,outlet:{propertyId:c.user.propertyId}},select:{id:true}})){
     throw Error("This payment reference has already been recorded.");
    }
    if(order.payments.some(payment=>payment.method==="POS_CARD"&&payment.status==="PENDING"))throw Error("Resolve the pending card payment before recording another payment for this order.");
    if(method==="BANK_TRANSFER"&&order.payments.some(payment=>payment.method==="BANK_TRANSFER"&&payment.status==="PENDING"))throw Error("Resolve the pending transfer before recording another payment for this order.");
    if (amount < balance && !order.debt) await saveDebt();
    const now=new Date();
    const payment=await tx.payment.create({data:{
     reference:`RCP-${crypto.randomUUID().slice(0,8).toUpperCase()}`,idempotencyKey:actor.verificationId,
     orderId:order.id,outletId:order.outletId,staffId:actor.user.id,shiftId:null,method,
     status:method==="CASH"?"RECORDED":"VERIFIED",amountMinor:amount,
     ...(method!=="CASH"?{terminalReference:reference,verifiedAt:now}:{}),
    }});
    if(balance===amount&&order.status!=="COMPLETED"&&await tx.auditLog.findFirst({
     where:{propertyId:c.user.propertyId,entityType:"Order",entityId:order.id,action:"MARK_SERVED"},
     select:{id:true},
    })){
     await tx.order.update({where:{id:order.id},data:{status:"COMPLETED",completedAt:now}});
     orderCompleted=true;
    }
    description=`${staffPaymentLabels[method]} receipt ${payment.reference} for ${order.reference} by ${actor.user.name}`;
    receipt={reference:payment.reference,order:order.reference,originalStaff:order.staff.name,cashier:actor.user.name,terminal:c.user.staffId,shift:null,method,amount:amount,previousBalance:balance,balance:balance-amount,tendered:method==="CASH"?(d.tendered??amount):amount,change:method==="CASH"?(d.tendered??amount)-amount:0,at:payment.createdAt.toISOString()};
   }
  }
  const review=["INCIDENT","REQUEST"].includes(d.action);await tx.auditLog.create({data:{propertyId:c.user.propertyId,userId:actor.user.id,module:`Staff ${d.purpose}`,action:`${d.purpose}_${d.action}`,status:review?"Pending Review":"Success",entityType,entityId,description,after:{...actor.attribution,text:d.text??null,...(receipt?{receipt,debtRecorded}:{})}}});
  if(review)await tx.notification.create({data:{propertyId:c.user.propertyId,type:"APPROVAL",title:`${d.purpose} ${d.action.toLowerCase()} requires review`,body:description,entityType,entityId}});
  return{ok:true,receipt,orderCompleted};
 },{isolationLevel:"Serializable"});return NextResponse.json(result)}catch(e){
  if(e&&typeof e==="object"&&"code" in e&&e.code==="P2034")return NextResponse.json({error:"The order changed while saving. Refresh and verify again."},{status:409});
  if(e&&typeof e==="object"&&"code" in e&&e.code==="P2002")return NextResponse.json({error:"This payment reference or verification was already recorded. Refresh the order before retrying."},{status:409});
  return NextResponse.json({error:e instanceof Error?e.message:"The service action could not be recorded."},{status:400});
 }
}
