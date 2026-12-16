import {ensureHallDatesAvailable,hallDateKey,hallBookedMessage,hallDailyWindow,hallDayRange,hallDaysBooked} from "@/lib/hall-availability";
import { readHallRefund } from "@/lib/hall-refunds";
import {createHash,randomUUID} from "node:crypto";
import {NextResponse} from "next/server";
import {z} from "zod";
import {prisma} from "@/lib/prisma";
import {authorizationStatus,requireManagerOperationalAccess,requireOwnerFinancialAccess} from "@/lib/authorization";
import {activeTentative,hallClearancePercent,hallCleared,TENTATIVE_HOLD_MINUTES} from "@/lib/property-services-policy";

const schema=z.object({action:z.enum(["HALL_CREATE","HALL_EDIT","HALL_TENTATIVE","HALL_CONFIRM","HALL_CANCEL","HALL_REFUND","HALL_VALIDATE_PAYMENT"]),idempotencyKey:z.string().uuid(),bookingId:z.string().optional(),expectedVersion:z.number().int().nonnegative().optional(),eventName:z.string().trim().min(3).max(120).optional(),clientName:z.string().trim().min(2).max(120).optional(),clientPhone:z.string().trim().max(30).optional(),clientEmail:z.string().trim().max(254).email().nullable().optional(),startsAt:z.string().datetime().optional(),endsAt:z.string().datetime().optional(),bookingDate:z.iso.date().optional(),bookingDays:z.number().int().positive().optional(),dailyRateMinor:z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),bookingMinor:z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),refundMinor:z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),refundDate:z.iso.date().optional(),paymentMinor:z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),paymentReference:z.string().trim().max(100).transform(value=>value||undefined).optional(),paymentMethod:z.enum(["CASH","POS_CARD","BANK_TRANSFER"]).optional(),paymentVerified:z.literal(true).optional(),reason:z.string().trim().min(5).max(500).optional()});
function bookingWindow(body: z.infer<typeof schema>) {
 if (body.bookingDate !== undefined || body.bookingDays !== undefined) {
  const window = hallDailyWindow(body.bookingDate ?? "", body.bookingDays ?? 0);
  if (!window) throw Error("INVALID_TIME");
  return window;
 }
 if (!body.startsAt || !body.endsAt) throw Error("BOOKING_DETAILS_REQUIRED");
 const start = new Date(body.startsAt), end = new Date(body.endsAt);
 if (end <= start) throw Error("INVALID_TIME");
 return hallDayRange(start, end);
}

function bookingAmount(body: z.infer<typeof schema>, days: number) {
 if (body.dailyRateMinor === undefined) return body.bookingMinor === undefined ? undefined : BigInt(body.bookingMinor);
 const total = body.dailyRateMinor * days;
 if (!Number.isSafeInteger(total)) throw Error("INVALID_RATE");
 return BigInt(total);
}

const digest=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const headers={"Cache-Control":"private, no-store"};
const hallChangeDescriptions:Record<string,string>={
 HALL_CREATE:"Created hall booking",HALL_EDIT:"Edited hall booking",HALL_TENTATIVE:"Placed a hold on hall booking",
 HALL_CONFIRM:"Confirmed hall booking",HALL_VALIDATE_PAYMENT:"Validated payment for hall booking",
 HALL_CANCEL:"Cancelled hall booking",HALL_REFUND:"Recorded a refund for hall booking",
};

export async function POST(request:Request){try{const ownerPortal=new URL(request.url).searchParams.get("portal")==="owner";const account=ownerPortal?await requireOwnerFinancialAccess():await requireManagerOperationalAccess("manager");if(!ownerPortal&&(account.role!=="MANAGER"||!account.permissions.some(p=>p==="*"||p==="hall.booking.manage")))throw Error("FORBIDDEN");const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Check the hall booking details."},{status:400,headers});const body=parsed.data,payloadHash=digest(body);const result=await prisma.$transaction(async tx=>{
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${account.propertyId}))`;
 const retry=await tx.hallBookingEvent.findUnique({where:{actorId_idempotencyKey:{actorId:account.id,idempotencyKey:body.idempotencyKey}},include:{booking:true}});if(retry){if(retry.payloadHash!==payloadHash)throw Error("IDEMPOTENCY_CONFLICT");return retry.booking}
 const halls=await tx.hall.findMany({where:{propertyId:account.propertyId,active:true},select:{id:true,rentalRateMinor:true}});
 const hall=halls[0]??(body.action==="HALL_CREATE"&&ownerPortal
  ? await tx.hall.upsert({where:{propertyId_name:{propertyId:account.propertyId,name:"Hotel Hall"}},create:{propertyId:account.propertyId,name:"Hotel Hall"},update:{active:true},select:{id:true,rentalRateMinor:true}})
  : null);
 if((!hall||halls.length>1)&&body.action!=="HALL_REFUND")throw Error("HALL_CONFIGURATION_REQUIRED");
 if(body.action!=="HALL_REFUND" && hall) await tx.hallBooking.updateMany({where:{hallId:hall.id,status:"TENTATIVE",holdExpiresAt:{lte:new Date()}},data:{status:"ENQUIRY",holdExpiresAt:null,version:{increment:1}}});
 if(body.action==="HALL_CREATE" && hall){if(!body.eventName||!body.clientName)throw Error("BOOKING_DETAILS_REQUIRED");const {start:startsAt,end:endsAt}=bookingWindow(body);await ensureHallDatesAvailable(tx,hall.id,startsAt,endsAt);const booking=await tx.hallBooking.create({data:{reference:`EV-${randomUUID().slice(0,8).toUpperCase()}`,propertyId:account.propertyId,hallId:hall.id,eventName:body.eventName,clientName:body.clientName,clientPhone:body.clientPhone,clientEmail:body.clientEmail,startsAt,endsAt,bookingMinor:bookingAmount(body,hallDaysBooked(startsAt,endsAt))??(hall.rentalRateMinor??0n)*BigInt(hallDaysBooked(startsAt,endsAt)),status:"ENQUIRY",createdById:account.id}});await tx.hallBookingEvent.create({data:{bookingId:booking.id,actorId:account.id,action:"CREATED_ENQUIRY",toStatus:"ENQUIRY",idempotencyKey:body.idempotencyKey,payloadHash}});
 await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Hall Bookings",action:body.action,
  status:"Success",entityType:"HallBooking",entityId:booking.id,description:`Created hall booking ${booking.reference} · ${booking.eventName}`,
  after:{status:booking.status,startsAt:booking.startsAt.toISOString(),endsAt:booking.endsAt.toISOString(),bookingMinor:booking.bookingMinor.toString()}}});
 return booking}
 if(!body.bookingId||body.expectedVersion===undefined)throw Error("BOOKING_VERSION_REQUIRED");const booking=await tx.hallBooking.findFirst({where:{id:body.bookingId,propertyId:account.propertyId,...(body.action==="HALL_REFUND"?{}:{hallId:hall?.id})},include:{payments:{select:{amountMinor:true}}}});if(!booking)throw Error("FORBIDDEN");if(booking.version!==body.expectedVersion)throw Error("STALE_BOOKING");
 const from=booking.status,action=body.action;
 const received=booking.payments.reduce((sum,p)=>sum+p.amountMinor,0n);
 let note=body.reason;
 if (action === "HALL_REFUND") {
  if (from !== "CANCELLED" || received <= 0n) throw Error("REFUND_NOT_ALLOWED");
  if (!body.refundMinor || !body.refundDate || !body.reason) throw Error("REFUND_DETAILS_REQUIRED");
  const day = hallDailyWindow(body.refundDate, 1);
  if (!day || body.refundDate > hallDateKey(new Date())) throw Error("INVALID_REFUND_DATE");
  const prior = await tx.hallBookingEvent.findMany({
   where: { bookingId: booking.id, action: "HALL_REFUND" },
   select: { note: true },
  });
  const refunded = prior.reduce((total, event) => total + BigInt(readHallRefund(event.note).amountMinor), 0n);
  if (BigInt(body.refundMinor) > received - refunded) throw Error("REFUND_EXCEEDS_PAYMENT");
  note = JSON.stringify({ amountMinor: body.refundMinor, date: body.refundDate, reason: body.reason });
 }

 if(["HALL_TENTATIVE","HALL_CONFIRM","HALL_VALIDATE_PAYMENT"].includes(action)&&from!=="CONFIRMED"){
  await ensureHallDatesAvailable(tx,hall.id,booking.startsAt,booking.endsAt,booking.id);
 }
 let data:Record<string,unknown>={version:{increment:1}};
 if(action==="HALL_EDIT"){
  if(!body.eventName)throw Error("BOOKING_DETAILS_REQUIRED");
  if(!["ENQUIRY","TENTATIVE","CONFIRMED"].includes(from))throw Error("INVALID_STATUS");
  const {start:startsAt,end:endsAt}=bookingWindow(body);
  await ensureHallDatesAvailable(tx,hall.id,startsAt,endsAt,booking.id);
  const days=hallDaysBooked(startsAt,endsAt);
  const previousDays=hallDaysBooked(booking.startsAt,booking.endsAt);
  const bookingMinor=bookingAmount(body,days)??(previousDays>0
   ?booking.bookingMinor*BigInt(days)/BigInt(previousDays)
   :booking.bookingMinor);
  if(bookingMinor<received)throw Error("INVALID_RATE");
  if(from==="CONFIRMED"&&!hallCleared(bookingMinor,received,hallClearancePercent()??100))throw Error("CLEARANCE_REQUIRED");
  data={...data,eventName:body.eventName,clientName:body.clientName??booking.clientName,clientPhone:body.clientPhone,clientEmail:body.clientEmail,startsAt,endsAt,bookingMinor};
 }
 if(body.action==="HALL_TENTATIVE"){if(!["ENQUIRY","TENTATIVE"].includes(booking.status))throw Error("INVALID_STATUS");data.status="TENTATIVE";data.holdExpiresAt=new Date(Date.now()+TENTATIVE_HOLD_MINUTES*60000)}
 if(body.action==="HALL_CONFIRM"){if(!["ENQUIRY","TENTATIVE"].includes(booking.status)||booking.status==="TENTATIVE"&&!activeTentative(booking.holdExpiresAt))throw Error("INVALID_STATUS");const required=hallClearancePercent()??100;if(!hallCleared(booking.bookingMinor,received,required))throw Error("CLEARANCE_REQUIRED");data.status="CONFIRMED";data.confirmedById=account.id;data.holdExpiresAt=null}
 if(action==="HALL_VALIDATE_PAYMENT"){
  if(!["ENQUIRY","TENTATIVE","CONFIRMED"].includes(from))throw Error("INVALID_STATUS");
  if(!body.paymentVerified||!body.paymentMethod||!body.paymentMinor)throw Error("PAYMENT_DETAILS_REQUIRED");
  const amount=BigInt(body.paymentMinor);
  if(received+amount>booking.bookingMinor)throw Error("PAYMENT_EXCEEDS_BALANCE");
  const reference=body.paymentReference??`HALL-RCP-${randomUUID()}`;
  if(await tx.hallPayment.findUnique({where:{reference},select:{id:true}}))throw Error("PAYMENT_REFERENCE_USED");
  await tx.hallPayment.create({data:{hallBookingId:booking.id,reference,amountMinor:amount,paymentTimeRecorded:true}});
  if(from!=="CONFIRMED"&&hallCleared(booking.bookingMinor,received+amount,hallClearancePercent()??100)){
   data.status="CONFIRMED";
   data.confirmedById=account.id;
   data.holdExpiresAt=null;
  }
  note=`${body.paymentMethod} · ${reference}`;
 }
 if(body.action==="HALL_CANCEL"){if(!body.reason||["COMPLETED","CANCELLED"].includes(booking.status))throw Error("CANCELLATION_DENIED");data.status="CANCELLED";data.holdExpiresAt=null}
 const changed=await tx.hallBooking.updateMany({where:{id:booking.id,version:body.expectedVersion,status:booking.status},data});if(changed.count!==1)throw Error("STALE_BOOKING");const updated=await tx.hallBooking.findUniqueOrThrow({where:{id:booking.id}});await tx.hallBookingEvent.create({data:{bookingId:booking.id,actorId:account.id,action,fromStatus:from,toStatus:updated.status,note,idempotencyKey:body.idempotencyKey,payloadHash}});
 await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Hall Bookings",action,
  status:"Success",entityType:"HallBooking",entityId:updated.id,description:`${hallChangeDescriptions[action]??"Updated hall booking"} ${updated.reference} · ${updated.eventName}`,
  before:{status:from,eventName:booking.eventName,startsAt:booking.startsAt.toISOString(),endsAt:booking.endsAt.toISOString(),bookingMinor:booking.bookingMinor.toString()},
  after:{status:updated.status,eventName:updated.eventName,startsAt:updated.startsAt.toISOString(),endsAt:updated.endsAt.toISOString(),bookingMinor:updated.bookingMinor.toString(),
    ...(action==="HALL_REFUND"?{refundMinor:body.refundMinor,refundDate:body.refundDate}:{}),
    ...(action==="HALL_VALIDATE_PAYMENT"?{paymentMinor:body.paymentMinor,paymentMethod:body.paymentMethod}:{})}}});
 return updated
 },{isolationLevel:"Serializable"});return NextResponse.json({booking:{id:result.id,status:result.status,version:result.version}},{headers})}catch(error){const message=error instanceof Error?error.message:"";const status=authorizationStatus(error)??(["FORBIDDEN"].includes(message)?403:["STALE_BOOKING","IDEMPOTENCY_CONFLICT",hallBookedMessage,"PAYMENT_REFERENCE_USED"].includes(message)?409:400);const publicMessage=message==="REFUND_NOT_ALLOWED"?"Only cancelled bookings with recorded payments can be refunded.":message==="REFUND_DETAILS_REQUIRED"?"Enter the refund amount, date and reason.":message==="INVALID_REFUND_DATE"?"Enter a refund date that is today or earlier.":message==="REFUND_EXCEEDS_PAYMENT"?"The refund exceeds the remaining refundable amount.":message==="HALL_CONFIGURATION_REQUIRED"?"The single hotel hall must be configured before booking actions are available.":message==="CLEARANCE_POLICY_REQUIRED"?"Booking confirmation is unavailable until clearance policy is configured.":message==="CLEARANCE_REQUIRED"?"The booking has not met the verified payment requirement.":message===hallBookedMessage?hallBookedMessage:message==="PAYMENT_REFERENCE_USED"?"This payment reference has already been recorded.":message==="PAYMENT_EXCEEDS_BALANCE"?"The payment exceeds the outstanding balance.":message==="PAYMENT_DETAILS_REQUIRED"?"Confirm receipt and enter the payment details.":message==="INVALID_RATE"?"Enter a valid daily rate that covers any payments already received.":message==="INVALID_TIME"?"Enter a valid event date and number of days.":status===403?"Hall booking authority is not configured.":status===409?"This booking changed. Refresh and try again.":"The hall booking action could not be recorded.";return NextResponse.json({error:publicMessage},{status,headers})}}
