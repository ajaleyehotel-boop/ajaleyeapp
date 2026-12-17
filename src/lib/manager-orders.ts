import { pendingOrderCancellations } from "@/lib/pending-order-cancellations";
import { productionServiceLabel } from "@/lib/staff-order-view";
import { serviceLocationLabel } from "@/lib/service-location-label";
import "server-only";import {prisma} from "@/lib/prisma";import {safeOperationalSummary} from "@/lib/manager-safe-data";
export type ManagerOrder={id:string;outletId:string;reference:string;location:string;outlet:string;staff:string;staffCode:string;status:string;cancelRequested?:boolean;productionSummary?:string;kitchenStage?:string;serviceType:string;itemCount:number;items:{id:string;name:string;quantity:number;destination:string;serviceStatus:string}[];paymentStatus:string;intendedPaymentPoint:string;createdAt:string;updatedAt:string;waitingMinutes:number;timeline:{id:string;time:string;text:string}[]};const empty={connected:false,orders:[] as ManagerOrder[]};
export async function getManagerOrders(userId:string){try{const user=userId==="local-owner"?await prisma.user.findFirst({where:{role:"OWNER",active:true},select:{propertyId:true},orderBy:{createdAt:"asc"}}):await prisma.user.findFirst({where:{id:userId,active:true,role:{in:["OWNER","MANAGER"]}},select:{propertyId:true}});if(!user)return empty;const rows=await prisma.order.findMany({where:{outlet:{propertyId:user.propertyId},status:{notIn:["DRAFT","VOIDED"]},serviceType:{not:"CAR_WASH"}},include:{staff:{select:{name:true,staffId:true}},outlet:{select:{name:true}},table:{select:{name:true}},reservation:{select:{room:{select:{number:true}}}},items:{where:{quantity:{gt:0}},include:{product:{select:{name:true}}}},payments:{where:{status:{notIn:["FAILED","VOIDED"]}},select:{status:true}},productionTickets:{select:{department:true,status:true}}},orderBy:{updatedAt:"desc"},take:120});const ids=rows.map(r=>r.id);const[audit,production,cancellations,drinkEvents]=ids.length?await Promise.all([prisma.auditLog.findMany({where:{propertyId:user.propertyId,entityId:{in:ids}},select:{id:true,entityId:true,entityType:true,module:true,createdAt:true,action:true,status:true,user:{select:{name:true}}},orderBy:{createdAt:"asc"},take:500}),prisma.productionEvent.findMany({where:{propertyId:user.propertyId,orderId:{in:ids}},select:{id:true,orderId:true,type:true,quantity:true,occurredAt:true,employee:{select:{name:true}}},orderBy:{occurredAt:"asc"},take:1000}),prisma.auditLog.findMany({
 where:{...pendingOrderCancellations,propertyId:user.propertyId,entityId:{in:ids}}, select:{entityId:true},
}),prisma.auditLog.findMany({
 where:{propertyId:user.propertyId,entityType:"Order",entityId:{in:ids},status:"Success",action:{in:["MARK_SERVED","DRINK_READY","SERVE_DRINK","SERVE_ALL_DRINKS"]}},
 select:{entityId:true,action:true,after:true},
})]):[[],[],[],[]];
const cancellationIds = new Set(cancellations.map(event=>event.entityId));const now=Date.now();return{connected:true,orders:rows.map(row=>{const location=row.reservation?.room.number?`Room ${row.reservation.room.number}`:row.table?.name??serviceLocationLabel(row.serviceLocation,serviceLocationLabel(row.outlet.name)),paid=row.payments.some(p=>p.status==="SETTLED"||p.status==="VERIFIED"),closed=row.status==="CANCELLED";
const events=drinkEvents.filter(event=>event.entityId===row.id);
const servedIds=new Set(events.filter(event=>["SERVE_DRINK","SERVE_ALL_DRINKS"].includes(event.action))
 .flatMap(event=>(event.after as {itemIds?:string[]}|null)?.itemIds??[]));
const allDrinksServed=row.status==="COMPLETED"||events.some(event=>["MARK_SERVED","DRINK_READY"].includes(event.action));
const items=row.items.map(item=>{
 const stage=row.productionTickets.find(ticket=>ticket.department===item.destination)?.status??"NEW";
 return {id:item.id,name:item.product.name,quantity:Number(item.quantity),destination:item.destination,
  serviceStatus:closed?"Cancelled":item.destination==="KITCHEN"
   ? row.status==="COMPLETED"?"Served":productionServiceLabel({stage})
   : allDrinksServed||servedIds.has(item.id)||stage==="COLLECTED"?"Served":"Not served"};
});
const kitchenStage=!closed&&items.some(item=>item.destination==="KITCHEN")
 ? row.productionTickets.find(ticket=>ticket.department==="KITCHEN")?.status : undefined;
const drinks=items.filter(item=>item.destination!=="KITCHEN");
const productionState=closed?"Cancelled":cancellationIds.has(row.id)?"Cancellation · Reviewing":[
 kitchenStage ? productionServiceLabel({stage:kitchenStage}) : "",
 drinks.length ? (drinks.every(item=>item.serviceStatus==="Served")?"Drinks served":"Drinks not served") : "",
].filter(Boolean).join(" · ");const timeline=[...audit.filter(e=>e.entityId===row.id).map(e=>({id:e.id,time:e.createdAt.toISOString(),text:`${e.user?.name??"System"} — ${safeOperationalSummary(e)}`})),...production.filter(e=>e.orderId===row.id).map(e=>({id:e.id,time:e.occurredAt.toISOString(),text:`${e.employee.name} — ${e.type.replaceAll("_"," ")}${e.quantity===null?"":` ${Number(e.quantity)}`}`}))].sort((a,b)=>a.time.localeCompare(b.time));return{id:row.id,outletId:row.outletId,reference:row.reference,location,outlet:serviceLocationLabel(row.outlet.name),staff:row.staff.name,staffCode:row.staff.staffId??"STAFF",status:row.status,cancelRequested:!closed&&cancellationIds.has(row.id),productionSummary:productionState,kitchenStage,serviceType:row.serviceType,itemCount:row.items.reduce((s,i)=>s+Number(i.quantity),0),items,paymentStatus:row.status==="CANCELLED"?"Cancelled":paid?"Confirmed":row.serviceType==="ROOM_SERVICE"?"Eligible Room Charge":"Awaiting Cashier",intendedPaymentPoint:row.intendedPaymentPoint??`${serviceLocationLabel(row.outlet.name)} POS`,createdAt:row.createdAt.toISOString(),updatedAt:row.updatedAt.toISOString(),waitingMinutes:Math.max(0,Math.floor((now-row.createdAt.getTime())/60000)),timeline}})}}catch{return empty}}
