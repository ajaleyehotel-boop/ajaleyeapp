import { randomUUID } from "node:crypto";
import { allocateRoomServicePin, stayPin } from "@/lib/room-service-stay-pin";
import type { Prisma, ReservationStatus, RoomStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getStaffContext } from "@/lib/staff-access";
import { prisma } from "@/lib/prisma";
import { verifiedReceptionActor } from "@/lib/staff-transaction-actor";
import { orderBalance, isMoneyReceived } from "@/lib/accounting";
import { issueLodgingAmenities, lateCheckoutBalance, lateCheckoutPrefix, lateCheckoutRate, lodgingNights, lodgingPaymentStatus, recordLodgingReceipt, recordPaidLodging, refundableReservationPayments, scheduledCheckout } from "@/lib/lodging-amenities";
import { canCoverServiceLocations, staffMayPerformService } from "@/lib/staff-service-rules";
import { staffPaymentMethods } from "@/lib/staff-payment-method";
import { nairaAmountSchema,reservationDepositsSchema } from "@/lib/reservation-deposits";
import { capitalizePersonName } from "@/lib/person-name";
import { orderDateKey } from "@/lib/staff-order-view";
const paymentDetails=z.object({
 lodgers:z.coerce.number().int().min(1).max(100),
 expectedTotalMinor:z.coerce.number().int().safe().positive(),
 method:z.enum(staffPaymentMethods),transferReference:z.string().trim().max(100).transform(value=>value||undefined).optional(),confirmed:z.literal("on"),
 cardReference:z.string().trim().regex(/^(?:[A-Za-z0-9-]{4,80})?$/).transform(value=>value||undefined).optional(),
});
const walkInPayment=paymentDetails.extend({amountNaira:nairaAmountSchema.optional()});
const cancelBooking=z.object({
 action:z.literal("CANCEL"),reservationId:z.string().min(1),reason:z.string().trim().min(1).max(500),
 expectedRefundMinor:z.number().int().safe().nonnegative().optional(),
 refundConfirmed:z.boolean().optional(),refundReference:z.string().trim().max(100).optional(),
});
const nightsField=z.coerce.number().int().min(1).max(365);
const lodgingPayment=paymentDetails.extend({
 action:z.literal("PAY_LODGING"),reservationId:z.string().min(1),checkInNow:z.boolean().optional(),
 amountNaira:nairaAmountSchema.optional(),
});
const extensionPayment=paymentDetails.extend({action:z.literal("EXTEND_STAY"),reservationId:z.string().min(1),additionalNights:nightsField,expectedCheckoutAt:z.iso.datetime()});
const latePayment=paymentDetails.omit({lodgers:true}).extend({action:z.literal("PAY_LATE_CHECKOUT"),reservationId:z.string().min(1)});

const checkoutCredit=z.object({
 action:z.literal("CHECK_OUT_ON_CREDIT"),reservationId:z.string().min(1),
 customerName:z.string().trim().min(2).max(120),phone:z.string().trim().max(30)
  .refine(value=>/^[+0-9()\s-]+$/.test(value)&&value.replace(/\D/g,"").length>=7),
 dueDate:z.string().date(),reason:z.enum(["REGULAR","ACQUAINTANCE"]),
 expectedBalanceMinor:z.number().int().safe().positive(),
});
const roomPayment=paymentDetails.omit({lodgers:true}).extend({
 action:z.literal("PAY_ROOM_CHARGE"),reservationId:z.string().min(1),orderId:z.string().min(1),
 amountNaira:nairaAmountSchema.refine(amount=>amount>0n),
});

const schema=z.discriminatedUnion("action",[z.object({action:z.literal("OUTSTANDING"),reservationId:z.string().min(1),reason:z.string().trim().min(1).max(120),dueDate:z.string().date(),notes:z.string().trim().max(500).optional()}),z.object({action:z.literal("CREATE"),name:z.string().trim().min(2).max(120),phone:z.string().trim().min(7).max(30),roomId:z.string().min(1).optional(),roomIds:z.array(z.string().min(1)).nonempty().optional(),checkIn:z.string().date(),checkOut:z.string().date(),nights:nightsField.optional(),checkInNow:z.boolean().optional(),payment:walkInPayment.optional(),deposits:reservationDepositsSchema.optional()}),z.object({action:z.enum(["CHECK_IN","CHECK_OUT","ASSIGN_ROOM","SHOW_ROOM_PIN"]),reservationId:z.string().min(1),roomId:z.string().optional(),reason:z.string().trim().max(500).optional()})]);
async function markCheckedIn(
 tx: Prisma.TransactionClient,
 propertyId: string,
 reservation: { id: string; version: number; status: ReservationStatus; roomServiceStaffId?: string | null },
 room: { id: string; version: number; status: RoomStatus },
 staffId?: string,
) {
 const { nonce, pin } = await allocateRoomServicePin(tx, propertyId, reservation.id, room.id);
 const { roomServiceStaffId, ...where } = reservation;
 if ((await tx.reservation.updateMany({ where, data: {
  status: "CHECKED_IN", actualCheckInAt: new Date(), roomServicePinNonce: nonce,
  roomServiceStaffId: roomServiceStaffId || staffId, roomServicePinFailures: 0,
  roomServicePinLockedUntil: null, version: { increment: 1 },
 } })).count !== 1) throw Error("Reservation changed. Refresh and try again.");
 if ((await tx.room.updateMany({ where: room, data: { status: "OCCUPIED", version: { increment: 1 } } })).count !== 1) {
  throw Error("Room state changed. Refresh and try again.");
 }
 return pin;
}

export async function POST(request:Request){
 const c=await getStaffContext();if(!c?.allowed.includes("reception"))return NextResponse.json({error:"Sign in at an authorized Reception station."},{status:403});
 const body=await request.json().catch(()=>null);
 const verification=z.object({verificationToken:z.string().min(1),deviceId:z.string().min(1).max(80)}).safeParse(body);
 if(!verification.success)return NextResponse.json({error:"Enter your staff ID and four-digit PIN before accessing booking actions."},{status:403});
 const parsed=z.union([schema,lodgingPayment,extensionPayment,latePayment,cancelBooking,checkoutCredit,roomPayment]).safeParse(body);if(!parsed.success)return NextResponse.json({error:"Check the reservation and payment details."},{status:400});const d=parsed.data;
 let actor:Awaited<ReturnType<typeof verifiedReceptionActor>>;try{actor=await verifiedReceptionActor(c,verification.data.verificationToken,verification.data.deviceId)}catch{return NextResponse.json({error:"Staff verification expired or is not authorized for Reception. Verify your ID and PIN again."},{status:403})}
 if((d.action==="CHECK_OUT_ON_CREDIT"||d.action==="PAY_ROOM_CHARGE"||d.action==="PAY_LODGING"||d.action==="EXTEND_STAY"||d.action==="PAY_LATE_CHECKOUT"||(d.action==="CREATE"))&&(c.user.staffId!=="RCP-01"||!staffMayPerformService(actor.user,"PAYMENT",c.user.staffId)))return NextResponse.json({error:"Use the Reception station and verify an employee authorized to record payments."},{status:403});
 const attribution={verificationId:actor.verificationId,posAccountId:c.user.id,posTerminal:c.user.staffId,deviceId:verification.data.deviceId,shiftId:null};
 const propertyId=c.user.propertyId;
 const roomServiceStaffId=canCoverServiceLocations(actor.user)&&actor.user.transactionPinHash?actor.user.id:undefined;
 try{const result=await prisma.$transaction(async tx=>{
 if(d.action==="SHOW_ROOM_PIN"||d.action==="CHECK_IN"||"checkInNow" in d&&d.checkInNow){
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`room-service-pin:${propertyId}`}))`;
 }
 if(await tx.auditLog.findFirst({where:{propertyId:c.user.propertyId,after:{path:["verificationId"],equals:actor.verificationId}}}))throw Error("Staff verification has already been used. Refresh records, then verify again for a new action.");
 async function approvedPaymentReference(payment: Pick<z.infer<typeof paymentDetails>, "method" | "cardReference" | "transferReference">) {
  const reference = (payment.method === "BANK_TRANSFER" ? payment.transferReference : payment.method === "POS_CARD" ? payment.cardReference : undefined)?.toUpperCase();
  if (reference && await tx.payment.findFirst({ where: { terminalReference: reference, outlet: { propertyId } }, select: { id: true } })) {
   throw Error("This payment reference has already been recorded.");
  }
  return reference;
 }
 async function saveLodgingPayment(payment:z.infer<typeof paymentDetails>,booking:{id:string;reference:string;guestId:string;checkInAt:Date;checkOutAt:Date},room:{outletId:string;roomType:{baseRateMinor:bigint}},extensionFrom?:Date,installment?:Parameters<typeof recordPaidLodging>[1]["installment"],issueOnPartial=false){
  const start=extensionFrom?scheduledCheckout(orderDateKey(extensionFrom.toISOString()),0):booking.checkInAt;
  const nights=lodgingNights(start,booking.checkOutAt);
  const nightlyRate=room.roomType.baseRateMinor;
  if((installment?.billedMinor??nightlyRate*BigInt(nights))!==BigInt(payment.expectedTotalMinor))throw Error("The lodging rate or dates changed. Refresh and confirm the updated total.");
  const paymentReference=await approvedPaymentReference(payment);
  const paid=await recordPaidLodging(tx,{
   reservationId:booking.id,reference:booking.reference,propertyId,outletId:room.outletId,guestId:booking.guestId,
   staffId:actor.user.id,nights,lodgers:payment.lodgers,nightlyRate,method:payment.method,paymentReference,extensionFrom,installment,issueOnPartial,
  });
  await tx.auditLog.create({data:{propertyId,userId:actor.user.id,module:"Reservations",action:"RECORD_LODGING_PAYMENT",status:"Success",entityType:"Order",entityId:paid.id,description:`Recorded lodging payment for ${booking.reference}`,after:{...attribution,lodgers:payment.lodgers,units:paid.units,amountMinor:paid.totalMinor,remainingMinor:paid.remainingMinor??0,missingSupplies:paid.missingSupplies??[]}}});
  return paid;
 }
 if(d.action==="CREATE"){
  if(d.checkInNow&&!d.payment)throw Error("Record a lodging payment before check-in.");
  if(!d.checkInNow&&!d.deposits)throw Error("Record a payment for each room before saving the reservation.");
  const now=new Date();
  if(d.checkInNow&&d.checkIn!==orderDateKey(now.toISOString()))throw Error("Use today’s date for immediate check-in.");
  const start=new Date(`${d.checkIn}T14:00:00+01:00`);
  const end=d.nights?scheduledCheckout(d.checkIn,d.nights):new Date(`${d.checkOut}T12:00:00+01:00`);
  if(end<=start||orderDateKey(end.toISOString())!==d.checkOut)throw Error("Check the number of nights and checkout date.");
  const requestedRooms=d.roomIds??(d.roomId?[d.roomId]:[]);
  const roomIds=[...new Set(requestedRooms)];
  if(!roomIds.length||roomIds.length!==requestedRooms.length||d.checkInNow&&roomIds.length!==1)
   throw Error("Select valid rooms for this reservation.");
  const roomScope={outlet:{propertyId,type:"HOTEL" as const},status:d.checkInNow?"AVAILABLE" as const:{not:"OUT_OF_SERVICE" as const}};
  const rooms=roomIds.length===1
   ?[await tx.room.findFirst({where:{id:roomIds[0],...roomScope},include:{roomType:true}})].filter(room=>room!==null)
   :await tx.room.findMany({where:{id:{in:roomIds},...roomScope},include:{roomType:true},orderBy:{number:"asc"}});
  if(rooms.length!==roomIds.length)throw Error(d.checkInNow?"Select a room ready for check-in.":"One of the selected rooms is unavailable.");
  const occupiedRoom=rooms.find(room=>room.status==="OCCUPIED");
  if(occupiedRoom)throw Error(`Room ${occupiedRoom.number} is occupied and cannot be reserved.`);
  const occupancyStart=d.checkInNow&&now<start?now:start;
  const conflict=await tx.reservation.findFirst({
   where:{roomId:roomIds.length===1?roomIds[0]:{in:roomIds},status:{in:["PENDING","CONFIRMED","CHECKED_IN"]},checkInAt:{lt:end},checkOutAt:{gt:occupancyStart}},
   select:{roomId:true},
  });
  if(conflict){
   const unavailable=rooms.find(room=>room.id===conflict.roomId);
   throw Error(unavailable?`Room ${unavailable.number} is already reserved for the selected dates.`:"A selected room is already reserved for the selected dates.");
  }
  const deposits=new Map(d.deposits?.rooms.map(deposit=>[deposit.roomId,deposit]));
  const stayNights=lodgingNights(start,end);
  if(!d.checkInNow&&(!d.deposits||deposits.size!==rooms.length||deposits.size!==d.deposits.rooms.length||
    rooms.some(room=>{
      const deposit=deposits.get(room.id);
      const total=room.roomType.baseRateMinor*BigInt(stayNights);
      return !deposit||BigInt(deposit.expectedTotalMinor)!==total||deposit.amountNaira>total;
    })))throw Error("Enter a payment for each room up to its current lodging total.");
  const guest=await tx.guest.create({data:{propertyId,name:d.name,phone:d.phone}});
  const created=[];
  let missingSupplies:string[]=[];
  let lodgingBalanceMinor=0;
  let pin: string | null = null;
  for(const room of rooms){
   const r=await tx.reservation.create({data:{reference:`RES-${crypto.randomUUID().slice(0,8).toUpperCase()}`,roomId:room.id,guestId:guest.id,status:"CONFIRMED",checkInAt:start,checkOutAt:end}});
   if(d.checkInNow&&d.payment){
    const total=room.roomType.baseRateMinor*BigInt(stayNights);
    const amountMinor=d.payment.amountNaira??total;
    if(amountMinor<=0n||amountMinor>total)throw Error("Enter a positive payment up to the lodging total.");
    const paid=await saveLodgingPayment(d.payment,r,room,undefined,{
     amountMinor,billedMinor:total,remainingMinor:total,verificationId:actor.verificationId,
    },true);
    missingSupplies=paid.missingSupplies??[];
    lodgingBalanceMinor=paid.remainingMinor??0;
    pin=await markCheckedIn(tx,propertyId,{id:r.id,version:r.version,status:"CONFIRMED"},{id:room.id,version:room.version,status:"AVAILABLE"},roomServiceStaffId);
   }else if(d.deposits){
    const deposit=deposits.get(room.id)!;
    const total=BigInt(deposit.expectedTotalMinor);
    const paid=await saveLodgingPayment({method:d.deposits.method,confirmed:"on",lodgers:deposit.lodgers,
      expectedTotalMinor:deposit.expectedTotalMinor},r,room,undefined,{amountMinor:deposit.amountNaira,
      billedMinor:total,remainingMinor:total,verificationId:actor.verificationId});
    missingSupplies.push(...paid.missingSupplies??[]);
   }
   await tx.auditLog.create({data:{propertyId,userId:actor.user.id,module:"Reservations",action:d.checkInNow?"CHECK_IN":"CREATE_RESERVATION",status:"Success",entityType:"Reservation",entityId:r.id,description:`${d.checkInNow?"Checked in":"Created"} ${r.reference} for Room ${room.number} by ${actor.user.name}`,after:attribution}});
   created.push({id:r.id,roomId:room.id});
  }
  return{...created[0],roomCount:created.length,missingSupplies,roomServicePin:pin,remainingMinor:lodgingBalanceMinor};

 }
 const r=await tx.reservation.findFirst({where:{id:d.reservationId,room:{outlet:{propertyId:c.user.propertyId,type:"HOTEL"}}},include:{room:{include:{roomType:true}},orders:{include:{payments:{include:{refunds:true}},refunds:true,debt:true}}}});if(!r)throw Error("Reservation unavailable");
 if(d.action==="SHOW_ROOM_PIN"){
  if(r.status!=="CHECKED_IN"||r.actualCheckOutAt)throw Error("This guest is no longer checked in.");
  if(!canCoverServiceLocations(actor.user)&&!actor.user.outlets.some(assignment=>assignment.outletId===r.room.outletId))
   throw Error("This room is outside your assigned hotel.");
  const existingPin=stayPin(r);
  const newPin=existingPin?null:await allocateRoomServicePin(tx,propertyId,r.id,r.roomId);
  if(newPin||!r.roomServiceStaffId&&roomServiceStaffId){
   const updated=await tx.reservation.updateMany({
    where:{id:r.id,status:"CHECKED_IN",actualCheckOutAt:null,version:r.version},
    data:{
     ...(newPin?{roomServicePinNonce:newPin.nonce,roomServicePinFailures:0,roomServicePinLockedUntil:null}:{}),
     roomServiceStaffId:r.roomServiceStaffId??roomServiceStaffId,version:{increment:1},
    },
   });
   if(updated.count!==1)throw Error("The stay changed. Refresh and try again.");
  }
  await tx.auditLog.create({data:{
   propertyId,userId:actor.user.id,module:"Reservations",action:"SHOW_ROOM_PIN",status:"Success",entityType:"Reservation",
   entityId:r.id,description:`Viewed room-service PIN for ${r.reference}`,after:attribution,
  }});
  return{reservationId:r.id,roomServicePin:existingPin??newPin?.pin};
 }
 let pin: string | null = null;
 let missingCheckInSupplies:string[]=[];
 const bookingReady=(r.status==="CONFIRMED"||r.status==="PENDING")&&(r.room.status==="AVAILABLE"||r.room.status==="RESERVED");
 if(d.action==="PAY_ROOM_CHARGE"){
  const order=r.orders.find(order=>order.id===d.orderId&&order.serviceType!=="CAR_WASH"
   &&(order.serviceType!=="LODGING"||order.debt)
   &&!["DRAFT","VOIDED","CANCELLED"].includes(order.status));
  if(!order||(r.status!=="CHECKED_IN"&&!(r.status==="CHECKED_OUT"&&order.debt)))throw Error("This charge is unavailable for payment.");
  const balance=orderBalance(order);
  if(balance!==BigInt(d.expectedTotalMinor)||d.amountNaira>balance)throw Error("The balance changed. Refresh and check the amount due.");
  if(order.payments.some(payment=>payment.status==="PENDING"))throw Error("Resolve the pending payment before recording another.");
  const paymentReference=await approvedPaymentReference(d);
  const now=new Date();
  await tx.payment.create({data:{
   reference:`RCP-${randomUUID().slice(0,8).toUpperCase()}`,idempotencyKey:actor.verificationId,
   orderId:order.id,outletId:order.outletId,staffId:actor.user.id,method:d.method,
   status:d.method==="CASH"?"RECORDED":"VERIFIED",amountMinor:d.amountNaira,
   terminalReference:paymentReference,verifiedAt:d.method==="CASH"?undefined:now,
  }});
  if(d.amountNaira===balance&&order.status!=="COMPLETED"&&(order.serviceType==="LODGING"||await tx.auditLog.findFirst({
   where:{propertyId,entityId:order.id,entityType:"Order",action:"MARK_SERVED"},select:{id:true},
  })))await tx.order.update({where:{id:order.id},data:{status:"COMPLETED",completedAt:now}});
  await tx.auditLog.create({data:{propertyId,userId:actor.user.id,module:"Reservations",action:"RECORD_ROOM_CHARGE_PAYMENT",status:"Success",entityType:"Order",entityId:order.id,description:`Recorded payment for ${order.reference}`,after:{...attribution,amountMinor:Number(d.amountNaira)}}});
  return {ok:true};
 }
 if(d.action==="PAY_LODGING"){
  if(!["PENDING","CONFIRMED","CHECKED_IN"].includes(r.status)||(!canCoverServiceLocations(actor.user)&&!actor.user.outlets.some(item=>item.outletId===r.room.outletId&&item.outlet.type==="HOTEL")))throw Error("Select a current reservation at your assigned hotel.");
  if(d.checkInNow&&!bookingReady)throw Error("Choose a pending or confirmed reservation with a room ready for check-in.");
  const baseOrder=r.orders.find(order=>order.idempotencyKey===`lodging-payment:${r.id}`&&
    (order.status==="OPEN"||order.status==="COMPLETED"));
  const billedMinor=baseOrder?.totalMinor??r.room.roomType.baseRateMinor*BigInt(lodgingNights(r.checkInAt,r.checkOutAt));
  const remainingMinor=billedMinor-(baseOrder?lodgingPaymentStatus([baseOrder]).paidMinor:0n);
  if(remainingMinor<=0n)throw Error("The lodging bill has already been paid.");
  const amountMinor=d.amountNaira??remainingMinor;
  if(amountMinor<=0n||amountMinor>remainingMinor)throw Error("Enter a positive payment up to the remaining balance.");
  const paid=await saveLodgingPayment(d,r,r.room,undefined,{amountMinor,billedMinor,remainingMinor,
   verificationId:actor.verificationId,...(baseOrder?{existingOrder:{id:baseOrder.id,reference:baseOrder.reference}}:{})},d.checkInNow);
  if(d.checkInNow&&bookingReady){
   pin=await markCheckedIn(tx,propertyId,{id:r.id,version:r.version,status:r.status,roomServiceStaffId:r.roomServiceStaffId},{id:r.roomId,version:r.room.version,status:r.room.status},roomServiceStaffId);
   await tx.auditLog.create({data:{propertyId:c.user.propertyId,userId:actor.user.id,module:"Reservations",action:"CHECK_IN",status:"Success",entityType:"Reservation",entityId:r.id,description:`Checked in ${r.reference} after lodging payment`,after:attribution}});
  }
  return {...paid,roomServicePin:pin,reservationId:r.id,roomId:r.roomId};
 }
 if(d.action==="EXTEND_STAY"){
  if(r.status!=="CHECKED_IN"||r.room.status!=="OCCUPIED")throw Error("Select an occupied room with a checked-in guest.");
  if(r.checkOutAt.toISOString()!==d.expectedCheckoutAt)throw Error("The checkout date already changed. Refresh the stay before recording another extension.");
  const end=scheduledCheckout(orderDateKey(r.checkOutAt.toISOString()),d.additionalNights);
  if(end<=new Date())throw Error("Add enough nights to reach a future checkout.");
  if(await tx.reservation.findFirst({where:{
   id:{not:r.id},roomId:r.roomId,status:{in:["PENDING","CONFIRMED","CHECKED_IN"]},
   checkInAt:{lt:end},checkOutAt:{gt:r.checkOutAt},
  },select:{id:true}}))throw Error("This room is booked during the requested extension.");
  const paid=await saveLodgingPayment(d,{...r,checkOutAt:end},r.room,r.checkOutAt);
  if((await tx.reservation.updateMany({where:{id:r.id,version:r.version,status:"CHECKED_IN"},data:{checkOutAt:end,version:{increment:1}}})).count!==1)throw Error("Reservation changed. Refresh and try again.");
  await tx.auditLog.create({data:{propertyId:c.user.propertyId,userId:actor.user.id,module:"Reservations",action:"EXTEND_STAY",status:"Success",entityType:"Reservation",entityId:r.id,description:`Extended ${r.reference} by ${d.additionalNights} paid night(s)`,after:{...attribution,checkOutAt:end.toISOString(),additionalNights:d.additionalNights}}});
  return{ok:true,missingSupplies:paid.missingSupplies};
 }
 if(d.action==="OUTSTANDING"){
  const posted=r.orders.filter(o=>!["CANCELLED","VOIDED"].includes(o.status));
  const charges=posted.reduce((s,o)=>s+Number(o.totalMinor)-o.refunds.reduce((v,f)=>v+Number(f.amountMinor),0),0);
  const paid=posted.flatMap(o=>o.payments).filter(p=>isMoneyReceived(p.method,p.status)).reduce((s,p)=>s+Number(p.amountMinor)-p.refunds.reduce((v,f)=>v+Number(f.amountMinor),0),0);
  const amountMinor=Math.max(0,charges-paid);if(!amountMinor)throw Error("There is no outstanding posted balance to review");
  const guest=await tx.guest.findUnique({where:{id:r.guestId}});
  if(!guest?.phone)throw Error("A contact number is required before submitting an outstanding balance");
  const duplicate=await tx.notification.findFirst({where:{propertyId:c.user.propertyId,entityType:"OutstandingBalanceRequest",entityId:r.id,readAt:null}});
  if(duplicate)throw Error("An outstanding balance request is already awaiting management review");
  await tx.notification.create({data:{propertyId:c.user.propertyId,type:"APPROVAL",title:`Outstanding balance: ${r.reference}`,body:`${guest.name} · ${guest.phone} · NGN ${(amountMinor/100).toFixed(2)} · Due ${d.dueDate} · ${d.reason}. ${d.notes??""} Requested by ${actor.user.name}. No debt or write-off has been created.`,entityType:"OutstandingBalanceRequest",entityId:r.id}});
  await tx.auditLog.create({data:{propertyId:c.user.propertyId,userId:actor.user.id,module:"Reservations",action:"REQUEST_OUTSTANDING_BALANCE",status:"Pending",entityType:"Reservation",entityId:r.id,description:`Outstanding balance review requested for ${r.reference}`,after:{amountMinor,reason:d.reason,dueDate:d.dueDate,notes:d.notes??null,...attribution}}});
  return{ok:true};
 }
 if(d.action==="ASSIGN_ROOM"){
  if(!["CONFIRMED","PENDING"].includes(r.status)||!d.roomId)throw Error("Choose a pending or confirmed reservation and an available room.");
  const room=await tx.room.findFirst({where:{id:d.roomId,status:"AVAILABLE",outlet:{propertyId:c.user.propertyId,type:"HOTEL"}}});if(!room)throw Error("Select an available room");
  if(await tx.reservation.findFirst({where:{id:{not:r.id},roomId:room.id,status:{in:["PENDING","CONFIRMED","CHECKED_IN"]},checkInAt:{lt:r.checkOutAt},checkOutAt:{gt:r.checkInAt}}}))throw Error("Room already reserved for these dates");
  if((await tx.reservation.updateMany({where:{id:r.id,version:r.version,status:r.status},data:{roomId:room.id,version:{increment:1}}})).count!==1)throw Error("Reservation changed. Refresh and try again.");
 }else if(d.action==="CANCEL"){
  if(!["PENDING","CONFIRMED"].includes(r.status))throw Error("Only pending or confirmed reservations can be cancelled.");
  const lodging=r.orders.filter(order=>order.serviceType==="LODGING"&&!["CANCELLED","VOIDED"].includes(order.status));
  const refunds=refundableReservationPayments(lodging);
  const refundMinor=refunds.reduce((sum,payment)=>sum+payment.amountMinor,0n);
  if(d.expectedRefundMinor!==undefined&&BigInt(d.expectedRefundMinor)!==refundMinor)throw Error("The refund amount changed. Refresh and review the payment.");
  if(refundMinor>0n){
   if(c.user.staffId!=="RCP-01"||!staffMayPerformService(actor.user,"PAYMENT",c.user.staffId))throw Error("Use Reception and verify a staff member authorized to record payments.");
   if(!d.refundConfirmed||d.expectedRefundMinor===undefined)throw Error("Return the payment to the guest and confirm the refund before cancelling.");
   if(refunds.some(payment=>payment.method!=="CASH")&&!d.refundReference)throw Error("Enter the bank or terminal refund reference.");
  }
  if((await tx.reservation.updateMany({where:{id:r.id,version:r.version,status:r.status},data:{status:"CANCELLED",version:{increment:1}}})).count!==1)
   throw Error("Reservation changed. Refresh and try again.");
  const refundReferences:string[]=[];
  for(const payment of refunds){
   const reference=`RFD-${randomUUID()}`;
   await tx.refund.create({data:{reference,orderId:payment.orderId,paymentId:payment.paymentId,amountMinor:payment.amountMinor,reason:d.reason}});
   await tx.payment.update({where:{id:payment.paymentId,status:{in:["RECORDED","VERIFIED","SETTLED"]}},data:{status:"REFUNDED"}});
   refundReferences.push(reference);
  }
  if(lodging.length){
   const orderIds=lodging.map(order=>order.id);
   await tx.payment.updateMany({where:{orderId:{in:orderIds},OR:[{status:"PENDING"},{method:"BANK_TRANSFER",status:"RECORDED"}]},data:{status:"VOIDED"}});
   await tx.order.updateMany({where:{id:{in:orderIds}},data:{status:"CANCELLED"}});
  }
  if(r.room.status==="RESERVED"){
   const now=new Date();
   const stillReserved=await tx.reservation.findFirst({where:{roomId:r.roomId,status:{in:["PENDING","CONFIRMED","CHECKED_IN"]},checkInAt:{lte:now},checkOutAt:{gt:now}},select:{id:true}});
   if(!stillReserved&&(await tx.room.updateMany({where:{id:r.roomId,status:"RESERVED",version:r.room.version},data:{status:"AVAILABLE",version:{increment:1}}})).count!==1)
    throw Error("Room state changed. Refresh and try again.");
  }
  await tx.auditLog.create({data:{
   propertyId,userId:actor.user.id,module:"Reservations",action:"CANCEL_RESERVATION",status:"Success",entityType:"Reservation",entityId:r.id,
   description:`Cancelled ${r.reference}`,after:{...attribution,reason:d.reason,refundMinor:Number(refundMinor),refundReferences,refundReference:d.refundReference??null},
  }});
  return{ok:true,refundMinor:Number(refundMinor)};
 }else if(d.action==="CHECK_IN"){
  if(!bookingReady)throw Error("Choose a pending or confirmed reservation with a room ready for check-in.");
  const lodging=lodgingPaymentStatus(r.orders);
  if(lodging.paidMinor<=0n)throw Error("Record a lodging payment before check-in.");
  if(!lodging.paid){
   const bill=r.orders.find(order=>order.idempotencyKey===`lodging-payment:${r.id}`);
   const receiptAudit=bill?await tx.auditLog.findFirst({where:{propertyId,OR:[{entityId:bill.id,action:"RECORD_LODGING_PAYMENT"},{entityId:r.id,action:{in:["CREATE_RESERVATION","RECORD_LODGING_PAYMENT"]}}]},
    orderBy:{createdAt:"desc"},select:{after:true}}):null;
   const recordedLodgers=(receiptAudit?.after as {lodgers?:unknown}|null)?.lodgers;
   const lodgers=typeof recordedLodgers==="number"&&Number.isInteger(recordedLodgers)&&recordedLodgers>0?recordedLodgers:1;
   const supplies=await issueLodgingAmenities(tx,{
    reservationId:r.id,reference:r.reference,propertyId,outletId:r.room.outletId,staffId:actor.user.id,
    nights:lodgingNights(r.checkInAt,r.checkOutAt),lodgers,idempotencyKey:`lodging-payment:${r.id}`,checkPrior:true,
   });
   missingCheckInSupplies=supplies.missingSupplies;
  }
  pin=await markCheckedIn(tx,propertyId,{id:r.id,version:r.version,status:r.status,roomServiceStaffId:r.roomServiceStaffId},{id:r.roomId,version:r.room.version,status:r.room.status},roomServiceStaffId);
 }else{
  if(r.status!=="CHECKED_IN")throw Error("Guest is not checked in");
  const unpaid=r.orders.filter(order=>!["DRAFT","CANCELLED","VOIDED"].includes(order.status)&&orderBalance(order)>0n);
  const outstanding=unpaid.reduce((sum,order)=>sum+orderBalance(order),0n);
  const actualCheckOutAt=new Date();
  const lateRate=lateCheckoutRate(r.checkOutAt,actualCheckOutAt);
  const lateDue=lateCheckoutBalance(r.orders,r.id,r.checkOutAt,r.room.roomType.baseRateMinor,actualCheckOutAt);
  if(d.action==="CHECK_OUT_ON_CREDIT"){
   if(d.dueDate<orderDateKey(new Date().toISOString()))throw Error("Choose a promised payment date of today or later.");
   if(outstanding+lateDue!==BigInt(d.expectedBalanceMinor))throw Error("The balance changed. Refresh and review the guest bill.");
   const orderIds=unpaid.map(order=>order.id);
   if(lateDue>0n){
    const fee=await tx.order.create({data:{
     reference:`LOD-${randomUUID()}`,idempotencyKey:`${lateCheckoutPrefix(r.id,r.checkOutAt)}credit`,
     reservationId:r.id,outletId:r.room.outletId,guestId:r.guestId,staffId:actor.user.id,
     serviceType:"LODGING",serviceLocation:"ROOM",intendedPaymentPoint:"RECEPTION",
     status:"OPEN",subtotalMinor:lateDue,totalMinor:lateDue,
    }});
    orderIds.push(fee.id);
   }
   const details={customerName:capitalizePersonName(d.customerName),phone:d.phone,promisedDate:new Date(`${d.dueDate}T00:00:00Z`)};
   for(const orderId of orderIds){
    await tx.orderDebt.upsert({where:{orderId},create:{orderId,...details},update:details});
   }
   await tx.auditLog.create({data:{propertyId,userId:actor.user.id,module:"Reservations",action:"REGISTER_CHECKOUT_DEBT",status:"Success",entityType:"Reservation",entityId:r.id,description:`Registered checkout debt for ${r.reference}`,after:{...attribution,reason:d.reason,dueDate:d.dueDate,amountMinor:d.expectedBalanceMinor,lateCheckoutMinor:Number(lateDue),lateCheckoutRate:lateRate,orderIds}}});
  }else if(outstanding>0n){
   throw Error("Settle the guest bill or register the balance under Debtors before checkout.");
  }else if(d.action==="PAY_LATE_CHECKOUT"){
   if(lateDue<=0n||lateDue!==BigInt(d.expectedTotalMinor))throw Error("The late checkout amount changed. Refresh and confirm the updated bill.");
   const paymentReference=await approvedPaymentReference(d);
   const paid=await recordLodgingReceipt(tx,{
    idempotencyKey:`${lateCheckoutPrefix(r.id,r.checkOutAt)}${actor.verificationId}`,
    totalMinor:lateDue,reservationId:r.id,outletId:r.room.outletId,guestId:r.guestId,staffId:actor.user.id,
    method:d.method,paymentReference,
   });
   await tx.auditLog.create({data:{propertyId:c.user.propertyId,userId:actor.user.id,module:"Reservations",action:"RECORD_LATE_CHECKOUT_PAYMENT",status:"Success",entityType:"Order",entityId:paid.id,description:`Recorded late checkout payment for ${r.reference}`,after:{...attribution,amountMinor:paid.totalMinor,lateCheckoutRate:lateRate,nightlyRateMinor:Number(r.room.roomType.baseRateMinor)}}});
  }else if(lateDue>0n)throw Error("Record the late checkout charge before checking out.");
  if((await tx.reservation.updateMany({where:{id:r.id,version:r.version,status:"CHECKED_IN"},data:{status:"CHECKED_OUT",actualCheckOutAt,roomServicePinFailures:0,roomServicePinLockedUntil:null,version:{increment:1}}})).count!==1)throw Error("Reservation changed. Refresh and try again.");if((await tx.room.updateMany({where:{id:r.roomId,version:r.room.version,status:"OCCUPIED"},data:{status:"AVAILABLE",version:{increment:1}}})).count!==1)throw Error("Room state changed. Refresh and try again.");
 }
 await tx.auditLog.create({data:{propertyId,userId:actor.user.id,module:"Reservations",action:d.action==="PAY_LATE_CHECKOUT"||d.action==="CHECK_OUT_ON_CREDIT"?"CHECK_OUT":d.action,status:"Success",entityType:"Reservation",entityId:r.id,description:`${d.action.replaceAll("_"," ")}: ${r.reference}`,after:{reason:"reason" in d?d.reason??null:null,...attribution}}});const lodging=pin?lodgingPaymentStatus(r.orders):null;
 return{ok:true,...(pin?{roomServicePin:pin,reservationId:r.id,roomId:r.roomId,
  remainingMinor:Math.max(0,Number((lodging?.billedMinor??0n)-(lodging?.paidMinor??0n))),missingSupplies:missingCheckInSupplies}:{})};
 },{isolationLevel:"Serializable"});return NextResponse.json(result,{headers:{"Cache-Control":"no-store"}})}catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Reservation could not be saved"},{status:400})}}
