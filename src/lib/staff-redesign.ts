import "server-only";
import { terminalRules } from "@/lib/staff-service-rules";
import { posOrderVisibility } from "@/lib/staff-order-view";
import { prisma } from "@/lib/prisma";
import { isMoneyReceived } from "@/lib/accounting";
import { businessRangeBounds } from "@/lib/date-range";
import type { StaffContext } from "@/lib/staff-access";
import {productionTotals} from "@/lib/production-policy";
import {hotelRoomNumbers} from "@/lib/hotel-room-types";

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
 const serviceOutletIds=scope==="service"&&!context.preview?(await prisma.userOutlet.findMany({where:{userId:context.user.id},select:{outletId:true}})).map(row=>row.outletId):[];
 const terminalEvents=(scope==="mine"||scope==="pos")&&context.user.permissions.includes("pos.login")?await prisma.auditLog.findMany({where:{propertyId:context.user.propertyId,action:"CREATE_ORDER",after:{path:["posAccountId"],equals:context.user.id}},select:{entityId:true},orderBy:{createdAt:"desc"},take:150}):null;
 if(scope==="mine"&&terminalEvents&&terminalEvents.length===0)return [];
 const rows=await prisma.order.findMany({where:{...(scope==="pos"?posOrderVisibility(context.user.propertyId,point!,terminalEvents?.flatMap(e=>e.entityId?[e.entityId]:[])??[]):{}),outlet:{propertyId:context.user.propertyId,...(scope==="service"&&serviceType?{type:serviceType}:{})},...(scope==="mine"?(terminalEvents?{id:{in:terminalEvents.flatMap(e=>e.entityId?[e.entityId]:[])}}:{staffId:context.user.id}):scope==="service"&&!context.preview?{outletId:{in:serviceOutletIds}}:{}),...(scope==="kitchen"?{status:{notIn:["CANCELLED","VOIDED"]},items:{some:{destination:"KITCHEN"}}}:{})},include:{staff:{select:{name:true,staffId:true}},outlet:{select:{name:true,type:true}},table:{select:{name:true}},reservation:{select:{room:{select:{number:true}}}},productionTickets:{select:{department:true,status:true}},items:{include:{product:{select:{name:true,category:true}},productionEvents:{include:{employee:{select:{name:true}}},orderBy:{occurredAt:"asc"}}}},payments:{include:{staff:{select:{name:true}},refunds:true}},refunds:true},orderBy:{createdAt:"desc"},take:150});
 if(rows.length===0)return [];
 const events=await prisma.auditLog.findMany({where:{propertyId:context.user.propertyId,entityId:{in:rows.map(x=>x.id)}},include:{user:{select:{name:true}}},orderBy:{createdAt:"asc"},take:2000});
 return rows.map(row=>{const history=events.filter(x=>x.entityId===row.id&&(scope!=="kitchen"||["CREATE_ORDER","KITCHEN_STAGE","RECORD_PRODUCTION","MARK_SERVED"].includes(x.action)));const paid=row.payments.filter(x=>isMoneyReceived(x.method,x.status)).reduce((s,p)=>s+Number(p.amountMinor)-p.refunds.reduce((v,r)=>v+Number(r.amountMinor),0),0);const relevantTickets=scope==="kitchen"?row.productionTickets.filter(t=>t.department==="KITCHEN"):row.productionTickets;return{id:row.id,reference:row.reference,status:row.status,createdAt:row.createdAt.toISOString(),outlet:row.outlet.name,outletType:row.outlet.type,location:row.reservation?`Room ${row.reservation.room.number}`:row.table?.name??row.serviceLocation??"Walk-in",staff:row.staff.name,staffId:row.staff.staffId,paymentPoint:scope==="kitchen"?null:row.intendedPaymentPoint,device:row.originDevice,totalMinor:scope==="kitchen"?0:Number(row.totalMinor),paidMinor:scope==="kitchen"?0:paid,paymentStatus:scope==="kitchen"?"Unavailable":paid>=Number(row.totalMinor)&&Number(row.totalMinor)>0?"Paid":paid>0?"Part Paid":"Unpaid",notes:row.specialRequests,stage:combinedStage(relevantTickets.map(t=>t.status)),served:history.some(x=>x.action==="MARK_SERVED"),cancelRequested:history.some(x=>x.action==="REQUEST_CANCELLATION"),items:row.items.filter(x=>scope!=="kitchen"||x.destination==="KITCHEN").map(item=>{const totals=productionTotals(item.productionEvents);const record=item.productionEvents.at(-1);const productionStage=row.productionTickets.find(ticket=>ticket.department===item.destination)?.status??"NEW";return{id:item.id,productId:item.productId,name:item.product.name,category:item.product.category,quantity:Number(item.quantity),unitPriceMinor:scope==="kitchen"?0:Number(item.unitPriceMinor),totalMinor:scope==="kitchen"?0:Number(item.totalMinor),destination:item.destination,productionStage,prepared:totals.prepared,received:totals.received,rejected:totals.rejected,extras:totals.extra,remakes:totals.remake,waste:totals.waste,productionShiftId:record?.shiftId??"",cook:record?.employee.name??null}}),history:history.map(e=>({id:e.id,action:e.action,description:e.description,staff:e.user?.name??"System",at:e.createdAt.toISOString(),shiftId:String((e.after as Record<string,unknown>|null)?.shiftId??"")})),payments:scope==="kitchen"?[]:row.payments.map(p=>({reference:p.reference,staff:p.staff.name,method:p.method,status:p.status,amountMinor:Number(p.amountMinor),at:p.createdAt.toISOString()}))}});
}
export type RedesignOrder=Awaited<ReturnType<typeof getRedesignOrders>>[number];
async function serviceOutletFilter(context:StaffContext,serviceType?:"BAR"|"LOUNGE"){
 if(context.preview)return{outlet:{propertyId:context.user.propertyId,...(serviceType?{type:serviceType}:{})}};
 const outletIds=(await prisma.userOutlet.findMany({where:{userId:context.user.id},select:{outletId:true}})).map(row=>row.outletId);
 return{outletId:{in:outletIds},outlet:{propertyId:context.user.propertyId,...(serviceType?{type:serviceType}:{})}};
}
export async function getServiceTables(context:StaffContext,serviceType?:"BAR"|"LOUNGE"){return prisma.diningTable.findMany({where:await serviceOutletFilter(context,serviceType),select:{id:true,name:true,capacity:true,status:true},orderBy:{name:"asc"}})}
export async function getServiceStock(context:StaffContext,serviceType?:"BAR"|"LOUNGE"){const items=await prisma.inventoryItem.findMany({where:await serviceOutletFilter(context,serviceType),include:{product:{select:{name:true}}}});return items.filter(i=>i.quantity.lte(i.reorderLevel)).map(i=>({id:i.id,name:i.product.name,quantity:Number(i.quantity),unit:i.unit}))}
export async function getReceptionData(context:StaffContext){
 const bounds=businessRangeBounds("today");
 const[rooms,reservations]=await Promise.all([prisma.room.findMany({where:{number:{in:hotelRoomNumbers},outlet:{propertyId:context.user.propertyId,type:"HOTEL"}},include:{roomType:true},orderBy:{number:"asc"}}),prisma.reservation.findMany({where:{room:{number:{in:hotelRoomNumbers},outlet:{propertyId:context.user.propertyId,type:"HOTEL"}}},include:{guest:true,room:{include:{roomType:true}},orders:{include:{items:{include:{product:{select:{name:true}}}},payments:{include:{refunds:true}},refunds:true}}},orderBy:{checkInAt:"desc"},take:150})]);
 return{rooms:rooms.map(r=>({id:r.id,number:r.number,type:r.roomType.name,status:r.status,rateMinor:Number(r.roomType.baseRateMinor)})),reservations:reservations.map(r=>{const charges=r.orders.filter(o=>!["CANCELLED","VOIDED"].includes(o.status)).reduce((s,o)=>s+Number(o.totalMinor)-o.refunds.reduce((v,x)=>v+Number(x.amountMinor),0),0);const paid=r.orders.flatMap(o=>o.payments).filter(p=>isMoneyReceived(p.method,p.status)).reduce((s,p)=>s+Number(p.amountMinor)-p.refunds.reduce((v,x)=>v+Number(x.amountMinor),0),0);return{id:r.id,reference:r.reference,guest:r.guest.name,phone:r.guest.phone,room:r.room.number,roomId:r.roomId,roomType:r.room.roomType.name,status:r.status,checkIn:r.checkInAt.toISOString(),checkOut:r.checkOutAt.toISOString(),chargesMinor:charges,paidMinor:paid,billItems:r.orders.filter(o=>!["CANCELLED","VOIDED"].includes(o.status)).flatMap(o=>o.items.map(i=>({id:i.id,name:i.product.name,quantity:Number(i.quantity),totalMinor:Number(i.totalMinor),reference:o.reference}))),arriving:r.checkInAt>=bounds.start&&r.checkInAt<bounds.end,departing:r.checkOutAt>=bounds.start&&r.checkOutAt<bounds.end}})};
}
export type ReceptionData=Awaited<ReturnType<typeof getReceptionData>>;
