import { NextResponse } from "next/server";
import { z } from "zod";
import { getStaffContext } from "@/lib/staff-access";
import { prisma } from "@/lib/prisma";
import { verifiedReceptionActor } from "@/lib/staff-transaction-actor";
import { isMoneyReceived } from "@/lib/accounting";
const schema=z.discriminatedUnion("action",[z.object({action:z.literal("OUTSTANDING"),reservationId:z.string().min(1),reason:z.string().trim().min(1).max(120),dueDate:z.string().date(),notes:z.string().trim().max(500).optional()}),z.object({action:z.literal("CREATE"),name:z.string().trim().min(2).max(120),phone:z.string().trim().min(7).max(30),roomId:z.string().min(1),checkIn:z.string().date(),checkOut:z.string().date()}),z.object({action:z.enum(["CHECK_IN","CHECK_OUT","CANCEL","ASSIGN_ROOM"]),reservationId:z.string().min(1),roomId:z.string().optional(),reason:z.string().trim().max(500).optional()})]);
export async function POST(request:Request){
 const c=await getStaffContext();if(!c?.allowed.includes("reception"))return NextResponse.json({error:"Sign in at an authorized Reception POS."},{status:403});
 const body=await request.json().catch(()=>null);
 const verification=z.object({verificationToken:z.string().min(1),deviceId:z.string().min(1).max(80)}).safeParse(body);
 if(!verification.success)return NextResponse.json({error:"Enter your staff ID and four-digit PIN before accessing booking actions."},{status:403});
 const parsed=schema.safeParse(body);if(!parsed.success)return NextResponse.json({error:"Check the reservation details."},{status:400});const d=parsed.data;
 let actor;try{actor=await verifiedReceptionActor(c,verification.data.verificationToken,verification.data.deviceId)}catch{return NextResponse.json({error:"Staff verification expired or is not authorized for Reception. Verify your ID and PIN again."},{status:403})}
 const attribution={verificationId:actor.verificationId,posAccountId:c.user.id,posTerminal:c.user.staffId,deviceId:verification.data.deviceId,shiftId:null};
 try{const result=await prisma.$transaction(async tx=>{
 if(await tx.auditLog.findFirst({where:{propertyId:c.user.propertyId,after:{path:["verificationId"],equals:actor.verificationId}}}))throw Error("Staff verification has already been used. Refresh records, then verify again for a new action.");
 if(d.action==="CREATE"){
  const start=new Date(`${d.checkIn}T14:00:00+01:00`),end=new Date(`${d.checkOut}T12:00:00+01:00`);if(end<=start)throw Error("Check-out must follow check-in");
  const room=await tx.room.findFirst({where:{id:d.roomId,outlet:{propertyId:c.user.propertyId},status:{not:"OUT_OF_SERVICE"}}});if(!room)throw Error("Room unavailable");
  if(await tx.reservation.findFirst({where:{roomId:room.id,status:{in:["PENDING","CONFIRMED","CHECKED_IN"]},checkInAt:{lt:end},checkOutAt:{gt:start}}}))throw Error("This room is already reserved for the selected dates");
  const guest=await tx.guest.create({data:{propertyId:c.user.propertyId,name:d.name,phone:d.phone}});
  const r=await tx.reservation.create({data:{reference:`RES-${crypto.randomUUID().slice(0,8).toUpperCase()}`,roomId:room.id,guestId:guest.id,status:"CONFIRMED",checkInAt:start,checkOutAt:end}});
  await tx.auditLog.create({data:{propertyId:c.user.propertyId,userId:actor.user.id,module:"Reservations",action:"CREATE_RESERVATION",status:"Success",entityType:"Reservation",entityId:r.id,description:`Created ${r.reference} for Room ${room.number} by ${actor.user.name}`,after:attribution}});return{id:r.id};
 }
 const r=await tx.reservation.findFirst({where:{id:d.reservationId,room:{outlet:{propertyId:c.user.propertyId}}},include:{room:true,orders:{include:{payments:{include:{refunds:true}},refunds:true}}}});if(!r)throw Error("Reservation unavailable");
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
  if(r.status!=="CONFIRMED"||!d.roomId)throw Error("Only confirmed reservations can be reassigned");
  const room=await tx.room.findFirst({where:{id:d.roomId,status:"AVAILABLE",outlet:{propertyId:c.user.propertyId,type:"HOTEL"}}});if(!room)throw Error("Select an available room");
  if(await tx.reservation.findFirst({where:{id:{not:r.id},roomId:room.id,status:{in:["PENDING","CONFIRMED","CHECKED_IN"]},checkInAt:{lt:r.checkOutAt},checkOutAt:{gt:r.checkInAt}}}))throw Error("Room already reserved for these dates");
  if((await tx.reservation.updateMany({where:{id:r.id,version:r.version,status:"CONFIRMED"},data:{roomId:room.id,version:{increment:1}}})).count!==1)throw Error("Reservation changed. Refresh and try again.");
 }else if(d.action==="CANCEL"){
  if(!d.reason)throw Error("Enter a cancellation reason");await tx.notification.create({data:{propertyId:c.user.propertyId,type:"APPROVAL",title:`Reservation cancellation: ${r.reference}`,body:`${actor.user.name}: ${d.reason}`,entityType:"ReservationCancellationRequest",entityId:r.id}});
 }else if(d.action==="CHECK_IN"){
  if(r.status!=="CONFIRMED"||r.room.status!=="AVAILABLE")throw Error("A confirmed reservation and available room are required");
  if((await tx.reservation.updateMany({where:{id:r.id,version:r.version,status:"CONFIRMED"},data:{status:"CHECKED_IN",actualCheckInAt:new Date(),version:{increment:1}}})).count!==1)throw Error("Reservation changed. Refresh and try again.");if((await tx.room.updateMany({where:{id:r.roomId,version:r.room.version,status:"AVAILABLE"},data:{status:"OCCUPIED",version:{increment:1}}})).count!==1)throw Error("Room state changed. Refresh and try again.");
 }else{
  if(r.status!=="CHECKED_IN")throw Error("Guest is not checked in");
  if(r.orders.filter(o=>!["CANCELLED","VOIDED"].includes(o.status)).some(o=>{const due=Number(o.totalMinor)-o.refunds.reduce((s,f)=>s+Number(f.amountMinor),0);const paid=o.payments.filter(p=>isMoneyReceived(p.method,p.status)).reduce((s,p)=>s+Number(p.amountMinor)-p.refunds.reduce((v,f)=>v+Number(f.amountMinor),0),0);return paid<due}))throw Error("Settle the posted room bill at Reception POS before check-out. No outstanding balance is automatically written off.");
  if((await tx.reservation.updateMany({where:{id:r.id,version:r.version,status:"CHECKED_IN"},data:{status:"CHECKED_OUT",actualCheckOutAt:new Date(),version:{increment:1}}})).count!==1)throw Error("Reservation changed. Refresh and try again.");if((await tx.room.updateMany({where:{id:r.roomId,version:r.room.version,status:"OCCUPIED"},data:{status:"CLEANING",version:{increment:1}}})).count!==1)throw Error("Room state changed. Refresh and try again.");
 }
 await tx.auditLog.create({data:{propertyId:c.user.propertyId,userId:actor.user.id,module:"Reservations",action:d.action==="CANCEL"?"REQUEST_CANCELLATION":d.action,status:d.action==="CANCEL"?"Pending":"Success",entityType:"Reservation",entityId:r.id,description:`${d.action.replaceAll("_"," ")}: ${r.reference}`,after:{reason:d.reason??null,...attribution}}});return{ok:true};
 },{isolationLevel:"Serializable"});return NextResponse.json(result)}catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Reservation could not be saved"},{status:400})}}
