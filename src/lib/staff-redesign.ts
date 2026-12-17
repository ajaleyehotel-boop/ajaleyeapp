import { serviceLocationLabel } from "@/lib/service-location-label";
import "server-only";
import { terminalRules } from "@/lib/staff-service-rules";
import { posOrderVisibility } from "@/lib/staff-order-view";
import { prisma } from "@/lib/prisma";
import { isMoneyReceived, netOrderMinor, orderBalance } from "@/lib/accounting";
import { businessRangeBounds } from "@/lib/date-range";
import type { StaffContext } from "@/lib/staff-access";
import {productionTotals} from "@/lib/production-policy";
import {hotelRoomNumbers} from "@/lib/hotel-room-types";
import { lateCheckoutBalance,lateCheckoutRate,recordedLateCheckout,lodgingNights,lodgingPaymentStatus,refundableReservationPayments } from "@/lib/lodging-amenities";
import { guestOrderSource, pendingGuestOrder } from "@/lib/room-service-routing";
import type { Prisma } from "@prisma/client";

type DrinkLineAudit = { itemIds?:string[] };
type TicketStage="NEW"|"ACCEPTED"|"PREPARING"|"READY"|"COLLECTED";
function combinedStage(stages:TicketStage[]){
 if(!stages.length)return "NEW" as const;
 if(stages.every(stage=>stage==="COLLECTED"))return "COLLECTED" as const;
 if(stages.every(stage=>stage==="READY"||stage==="COLLECTED"))return "READY" as const;
 if(stages.some(stage=>stage==="PREPARING"||stage==="READY"||stage==="COLLECTED"))return "PREPARING" as const;
 if(stages.some(stage=>stage==="ACCEPTED"))return "ACCEPTED" as const;
 return "NEW" as const;
}

export async function getRedesignOrders(context:StaffContext,scope:"mine"|"pos"|"service"|"kitchen"="mine",serviceType?:"BAR"|"LOUNGE"){
 const point=terminalRules[context.user.staffId as keyof typeof terminalRules]?.point;
 if(scope==="pos"&&(!context.user.permissions.includes("pos.login")||!point))return [];
 const serviceOutletIds=scope==="service"&&!context.preview&&serviceType!=="BAR"?(await prisma.userOutlet.findMany({where:{userId:context.user.id},select:{outletId:true}})).map(row=>row.outletId):[];
 const terminalEvents=(scope==="mine"||scope==="pos")&&context.user.permissions.includes("pos.login")?await prisma.auditLog.findMany({where:{propertyId:context.user.propertyId,action:"CREATE_ORDER",after:{path:["posAccountId"],equals:context.user.id}},select:{entityId:true},orderBy:{createdAt:"desc"},take:150}):null;
 if(scope==="mine"&&terminalEvents&&terminalEvents.length===0)return [];
 const canSeeGuestQueue=scope==="pos"&&point==="RECEPTION"&&context.allowed.includes("reception");
 const where:Prisma.OrderWhereInput={status:{notIn:["CANCELLED","VOIDED"]},serviceType:{notIn:["CAR_WASH","LODGING"]},...(scope==="pos"?posOrderVisibility(context.user.propertyId,point!,terminalEvents?.flatMap(e=>e.entityId?[e.entityId]:[])??[]):{}),outlet:{propertyId:context.user.propertyId,},...(scope==="mine"?(terminalEvents?{id:{in:terminalEvents.flatMap(e=>e.entityId?[e.entityId]:[])}}:{staffId:context.user.id}):scope==="service"&&!context.preview&&serviceType!=="BAR"?{outletId:{in:serviceOutletIds}}:{}),...(scope==="service"&&serviceType ? { OR: [
  { outlet: { type: { in: ["BAR", "LOUNGE"] } } },
  { originDevice: guestOrderSource, productionTickets: { some: { department: { in: ["INDOOR_BAR", "LOUNGE"] } } } },
 ] } : {}),...(scope==="kitchen"?{items:{some:{destination:"KITCHEN"}}}:{})};
 const include={staff:{select:{name:true,staffId:true}},outlet:{select:{name:true,type:true}},table:{select:{name:true}},reservation:{select:{reference:true,room:{select:{number:true}},guest:{select:{name:true,phone:true}}}},productionTickets:{select:{department:true,status:true}},items:{where:{quantity:{gt:0}},include:{product:{select:{name:true,category:true}},productionEvents:{include:{employee:{select:{name:true}}},orderBy:{occurredAt:"asc"}}}},payments:{include:{staff:{select:{name:true}},refunds:true}},refunds:true} satisfies Prisma.OrderInclude;
 const [waiting, recent]=await Promise.all([
  canSeeGuestQueue?prisma.order.findMany({where:{AND:[where,pendingGuestOrder]},include,orderBy:{createdAt:"asc"}}):[],
  prisma.order.findMany({where:canSeeGuestQueue?{AND:[where,{NOT:pendingGuestOrder}]}:where,include,orderBy:{createdAt:"desc"},take:150}),
 ]);
 const recentIds=new Set(recent.map(order=>order.id));
 const rows=[...waiting.filter(order=>!recentIds.has(order.id)),...recent];
 if(rows.length===0)return [];
 const eventScope = { propertyId: context.user.propertyId, entityId: { in: rows.map(row => row.id) } };
 const [events, drinkEvents, cancellations] = await Promise.all([
  prisma.auditLog.findMany({ where: eventScope, include: { user: { select: { name: true } } }, orderBy: { createdAt: "asc" }, take: 2000 }),
  scope === "kitchen" ? [] : prisma.auditLog.findMany({
   where: { ...eventScope, entityType: "Order", action: { in: ["SERVE_DRINK", "SERVE_ALL_DRINKS"] } },
   select: { entityId: true, action: true, after: true },
  }),
  prisma.auditLog.findMany({ where: { ...eventScope, entityType: "Order", status: "Pending", OR: [
    { action: "REQUEST_CANCELLATION" },
    { action: "REQUEST_ORDER_EDIT", after: { path: ["foodCancellation"], equals: true } },
  ] }, select: { entityId: true } }),
 ]);
 const reviewingOrders = new Set(cancellations.map(row => row.entityId));
 return rows.map(row=>{const guestStay=canSeeGuestQueue&&row.originDevice===guestOrderSource?row.reservation:null;const history=events.filter(x=>x.entityId===row.id&&(scope!=="kitchen"||["CREATE_ORDER","KITCHEN_STAGE","RECORD_PRODUCTION","MARK_SERVED"].includes(x.action)));const latestCorrection=history.filter(event=>event.action==="REQUEST_ORDER_EDIT").at(-1);const correctionDecision=latestCorrection&&history.filter(event=>event.action==="REVIEW_ORDER_EDIT"&&(event.after as {requestId?:string}|null)?.requestId===latestCorrection.id).at(-1);const drinkActions=drinkEvents.filter(event=>event.entityId===row.id);const servedIds=new Set(drinkActions.filter(event=>event.action.startsWith("SERVE")).flatMap(event=>(event.after as DrinkLineAudit|null)?.itemIds??[]));const paid=row.payments.filter(x=>isMoneyReceived(x.method,x.status)).reduce((s,p)=>s+Number(p.amountMinor)-p.refunds.reduce((v,r)=>v+Number(r.amountMinor),0),0);const relevantTickets=row.productionTickets.filter(ticket=>row.items.some(item=>item.destination===ticket.department)&& (scope!=="kitchen"||ticket.department==="KITCHEN"));return{...(latestCorrection?{latestCorrection:{id:latestCorrection.id,status:(correctionDecision?.after as {outcome?:string}|null)?.outcome??latestCorrection.status}}:{}),...(guestStay?{guestContact:{name:guestStay.guest.name,phone:guestStay.guest.phone,stayReference:guestStay.reference}}:{}),...(row.updatedAt?{updatedAt:row.updatedAt.toISOString()}:{}),id:row.id,reference:row.reference,status:row.status,createdAt:row.createdAt.toISOString(),outlet:serviceLocationLabel(row.outlet.type==="LOUNGE"||row.outlet.type==="BAR"?row.outlet.type:row.outlet.name),outletType:row.outlet.type,location:row.reservation?`Room ${row.reservation.room.number}`:row.table?.name??serviceLocationLabel(row.serviceLocation),staff:row.staff.name,staffId:row.staff.staffId,paymentPoint:scope==="kitchen"?null:row.intendedPaymentPoint,device:row.originDevice,awaitingForward:row.originDevice===guestOrderSource&&row.status==="OPEN"&&row.productionTickets.length===0,totalMinor:scope==="kitchen"?0:Number(row.totalMinor),paidMinor:scope==="kitchen"?0:paid,paymentStatus:scope==="kitchen"?"Unavailable":paid>=Number(row.totalMinor)&&Number(row.totalMinor)>0?"Paid":paid>0?"Part Paid":"Unpaid",notes:row.specialRequests,stage:combinedStage(relevantTickets.map(t=>t.status)),served:history.some(x=>x.action==="MARK_SERVED"),cancelRequested:reviewingOrders.has(row.id),items:row.items.filter(x=>scope!=="kitchen"||x.destination==="KITCHEN").map(item=>{const totals=productionTotals(item.productionEvents);const record=item.productionEvents.at(-1);const productionStage=row.productionTickets.find(ticket=>ticket.department===item.destination)?.status??"NEW";return{id:item.id,productId:item.productId,name:item.product.name,category:item.product.category,quantity:Number(item.quantity),unitPriceMinor:scope==="kitchen"?0:Number(item.unitPriceMinor),totalMinor:scope==="kitchen"?0:Number(item.totalMinor),destination:item.destination,productionStage:servedIds.has(item.id)?"COLLECTED" as const:productionStage,prepared:totals.prepared,received:totals.received,rejected:totals.rejected,extras:totals.extra,remakes:totals.remake,waste:totals.waste,productionShiftId:record?.shiftId??"",cook:record?.employee.name??null}}),history:history.map(e=>({id:e.id,action:e.action,description:e.description,staff:e.user?.name??"System",at:e.createdAt.toISOString(),shiftId:String((e.after as Record<string,unknown>|null)?.shiftId??"")})),payments:scope==="kitchen"?[]:row.payments.map(p=>({reference:p.reference,staff:p.staff.name,method:p.method,status:p.status,amountMinor:Number(p.amountMinor),at:p.createdAt.toISOString()}))}});
}
export type RedesignOrder=Awaited<ReturnType<typeof getRedesignOrders>>[number];
async function serviceOutletFilter(context:StaffContext,serviceType?:"BAR"|"LOUNGE"){
 if(context.preview||serviceType==="BAR")return{outlet:{propertyId:context.user.propertyId,...(serviceType?{type:{in:["BAR","LOUNGE"] as ("BAR"|"LOUNGE")[]}}:{})}};
 const outletIds=(await prisma.userOutlet.findMany({where:{userId:context.user.id},select:{outletId:true}})).map(row=>row.outletId);
 return{outletId:{in:outletIds},outlet:{propertyId:context.user.propertyId,...(serviceType?{type:{in:["BAR","LOUNGE"] as ("BAR"|"LOUNGE")[]}}:{})}};
}
export async function getServiceTables(context:StaffContext,serviceType?:"BAR"|"LOUNGE"){return prisma.diningTable.findMany({where:await serviceOutletFilter(context,serviceType),select:{id:true,name:true,capacity:true,status:true},orderBy:{name:"asc"}})}
export async function getServiceStock(context:StaffContext,serviceType?:"BAR"|"LOUNGE"){
 const where=await serviceOutletFilter(context,serviceType);
 const items=await prisma.inventoryItem.findMany({
  where:{archivedAt:null,...where,...(serviceType?{product:{productionClass:"DRINK"}}:{})},
  include:{product:{select:{name:true}}},
 });
 return items.filter(i=>i.quantity.lte(i.reorderLevel)).map(i=>({id:i.id,name:i.product.name,quantity:Number(i.quantity),unit:i.unit}));
}
export async function getReceptionData(context:StaffContext){
 const bounds=businessRangeBounds("today");
 const hotelRooms={number:{in:hotelRoomNumbers},outlet:{propertyId:context.user.propertyId,type:"HOTEL" as const}};
 const details={guest:true,room:{include:{roomType:true}},orders:{orderBy:{createdAt:"desc"},include:{debt:{select:{orderId:true}},outlet:{select:{name:true}},items:{where:{quantity:{gt:0}},include:{product:{select:{name:true}}}},payments:{include:{refunds:true}},refunds:true}}} as const;
 const [rooms, activeStays, openBookings, otherReservations]=await Promise.all([
  prisma.room.findMany({where:hotelRooms,include:{roomType:true},orderBy:{number:"asc"}}),
  prisma.reservation.findMany({where:{room:hotelRooms,status:"CHECKED_IN"},include:details,orderBy:{checkInAt:"desc"}}),
  prisma.reservation.findMany({where:{room:hotelRooms,status:{in:["PENDING","CONFIRMED"]}},include:details,orderBy:{checkInAt:"asc"}}),
  prisma.reservation.findMany({where:{room:hotelRooms,status:{notIn:["CHECKED_IN","PENDING","CONFIRMED"]}},include:details,orderBy:{checkInAt:"desc"},take:150}),
 ]);
 const now=new Date();
 const reservations=[...activeStays,...openBookings,...otherReservations];
 const reservedToday=new Set(openBookings.filter(booking=>booking.checkInAt<bounds.end&&booking.checkOutAt>bounds.start&&booking.checkOutAt>new Date()).map(booking=>booking.roomId));

 return{rooms:rooms.map(r=>({id:r.id,number:r.number,displayName:r.displayName,type:r.roomType.name,status:r.status==="AVAILABLE"&&reservedToday.has(r.id)?"RESERVED" as const:r.status,rateMinor:Number(r.roomType.baseRateMinor)})),reservations:reservations.map(r=>{const lodging=lodgingPaymentStatus(r.orders);const posted=r.orders.filter(order=>!["DRAFT","CANCELLED","VOIDED"].includes(order.status));
 const received=(order:typeof posted[number])=>order.payments.filter(payment=>isMoneyReceived(payment.method,payment.status))
  .reduce((sum,payment)=>sum+payment.amountMinor-payment.refunds.reduce((total,refund)=>total+refund.amountMinor,0n),0n);
 const charges=posted.reduce((sum,order)=>sum+Number(netOrderMinor(order)),0);
 const paid=posted.reduce((sum,order)=>sum+Number(received(order)),0);
 const checkoutBalanceMinor=posted.reduce((sum,order)=>sum+Number(orderBalance(order)),0);
 const roomCharges=posted.filter(order=>order.serviceType!=="LODGING"||order.debt).map(order=>({
  id:order.id,reference:order.reference,source:order.outlet.name,
  lodging:order.serviceType==="LODGING",registeredDebt:!!order.debt,
  items:order.serviceType==="LODGING"?[order.idempotencyKey.startsWith("lodging-late:")?"Late checkout":"Lodging"]:order.items.map(item=>`${Number(item.quantity)} × ${item.product.name}`),
  totalMinor:Number(netOrderMinor(order)),paidMinor:Number(received(order)),balanceMinor:Number(orderBalance(order)),
 }));
 return{id:r.id,reference:r.reference,guest:r.guest.name,phone:r.guest.phone,email:r.guest.email,checkoutBalanceMinor,roomCharges,room:r.room.number,roomId:r.roomId,roomType:r.room.roomType.name,status:r.status,checkIn:r.checkInAt.toISOString(),checkOut:r.checkOutAt.toISOString(),actualCheckOut:r.actualCheckOutAt?.toISOString()??null,lateCheckoutCharge:recordedLateCheckout(r.orders,r.id,r.checkOutAt,r.actualCheckOutAt),lateCheckoutRate:r.status==="CHECKED_IN"?lateCheckoutRate(r.checkOutAt,now):0,chargesMinor:charges,paidMinor:paid,refundPayments:refundableReservationPayments(r.orders).map(payment=>({id:payment.paymentId,method:payment.method,amountMinor:Number(payment.amountMinor)})),lodgingRefundedMinor:r.orders.filter(order=>order.serviceType==="LODGING").flatMap(order=>order.refunds).reduce((sum,refund)=>sum+Number(refund.amountMinor),0),lodgingRecorded:lodging.recorded,lodgingPaid:lodging.paid,lodgingPaidMinor:Number(lodging.paidMinor),lodgingBilledMinor:Number(lodging.billedMinor),lodgingReceipts:r.orders
 .filter(order=>order.serviceType==="LODGING"&&!order.idempotencyKey.startsWith("lodging-late:"))
 .flatMap(order=>order.payments.filter(payment=>isMoneyReceived(payment.method,payment.status)||payment.status==="REFUNDED")
 .map(payment=>({reference:payment.reference,method:payment.method,amountMinor:Number(payment.amountMinor),at:payment.createdAt.toISOString()})))
 .sort((a,b)=>b.at.localeCompare(a.at)),lateCheckoutMinor:r.status==="CHECKED_IN"?Number(lateCheckoutBalance(r.orders,r.id,r.checkOutAt,r.room.roomType.baseRateMinor,now)):0,nightlyRateMinor:Number(r.room.roomType.baseRateMinor),lodgingNights:lodgingNights(r.checkInAt,r.checkOutAt),billItems:posted.flatMap(o=>o.serviceType==="LODGING"?[{id:o.id,name:o.idempotencyKey?.startsWith("lodging-late:")?"Late checkout":o.idempotencyKey?.startsWith("lodging-extension:")?"Stay extension":"Lodging",quantity:1,totalMinor:Number(o.totalMinor),reference:o.reference}]:o.items.map(i=>({id:i.id,name:i.product.name,quantity:Number(i.quantity),totalMinor:Number(i.totalMinor),reference:o.reference}))),arriving:r.checkInAt>=bounds.start&&r.checkInAt<bounds.end,departing:r.checkOutAt>=bounds.start&&r.checkOutAt<bounds.end}})};
}
export type ReceptionData=Awaited<ReturnType<typeof getReceptionData>>;
