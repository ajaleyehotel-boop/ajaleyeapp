import { serviceLocationLabel } from "@/lib/service-location-label";
import "server-only";
import { prisma } from "@/lib/prisma";
import { businessRangeBounds } from "@/lib/date-range";
import { safeOperationalSummary } from "@/lib/manager-safe-data";

const empty={connected:false,managerName:"Manager",activeStaff:0,totalStaff:0,openOrders:0,pendingKitchen:0,readyOrders:0,arrivals:0,departures:0,occupiedRooms:0,totalRooms:0,attentionCount:0,rooms:{occupied:0,available:0,reserved:0,cleaning:0,outOfService:0},outlets:[] as {id:string;name:string;type:string;activeStaff:number;activeOrders:number}[],hallBookings:[] as {id:string;reference:string;eventName:string;hall:string;startsAt:string;status:string}[],laundry:{active:0,overdue:0,ready:0},inventoryAlerts:[] as {id:string;name:string;outlet:string;quantity:string;reorderLevel:string;unit:string;status:string}[],exceptions:[] as {id:string;reference:string;outlet:string;issue:string;status:string;createdAt:string}[],activity:[] as {id:string;staff:string;action:string;module:string;description:string;createdAt:string;status:string}[]};

export async function getManagerDashboardData(userId:string){
  try{
    const manager=userId==="local-owner"
      ? await prisma.user.findFirst({where:{role:"OWNER",active:true},select:{name:true,propertyId:true},orderBy:{createdAt:"asc"}})
      : await prisma.user.findFirst({where:{id:userId,role:{in:["OWNER","MANAGER"]},active:true},select:{name:true,propertyId:true}});
    if(!manager)return empty;
    const today=businessRangeBounds("today");const now=new Date();
    const[staff,orders,rooms,reservations,outlets,halls,laundry,inventory,variances,audit]=await Promise.all([
      prisma.user.findMany({where:{propertyId:manager.propertyId,active:true,role:{in:["STAFF","MANAGER"]},NOT:{permissions:{hasSome:["pos.login","kitchen.station"]}}},select:{id:true,outlets:{select:{outletId:true}}}}),
      prisma.order.findMany({where:{outlet:{propertyId:manager.propertyId},status:{in:["OPEN","SENT_TO_KITCHEN","READY"]}},select:{id:true,outletId:true,status:true}}),
      prisma.room.findMany({where:{outlet:{propertyId:manager.propertyId}},select:{status:true}}),
      prisma.reservation.findMany({where:{room:{outlet:{propertyId:manager.propertyId}},status:{notIn:["CANCELLED","NO_SHOW"]},OR:[{checkInAt:{gte:today.start,lt:today.end}},{checkOutAt:{gte:today.start,lt:today.end}}]},select:{checkInAt:true,checkOutAt:true,status:true}}),
      prisma.outlet.findMany({where:{propertyId:manager.propertyId},select:{id:true,name:true,type:true},orderBy:{name:"asc"}}),
      prisma.hallBooking.findMany({where:{propertyId:manager.propertyId,startsAt:{gte:today.start,lt:today.end},status:{not:"CANCELLED"}},select:{id:true,reference:true,eventName:true,startsAt:true,status:true,hall:{select:{name:true}}},orderBy:{startsAt:"asc"},take:5}),
      prisma.laundryOrder.findMany({where:{propertyId:manager.propertyId,status:{notIn:["DELIVERED","CANCELLED"]}},select:{status:true,dueAt:true}}),
      prisma.inventoryItem.findMany({where:{outlet:{propertyId:manager.propertyId}},select:{id:true,quantity:true,reorderLevel:true,unit:true,product:{select:{name:true}},outlet:{select:{name:true}}}}),
      prisma.varianceCase.findMany({where:{propertyId:manager.propertyId,status:{in:["PENDING_REVIEW","RESPONSE_SUBMITTED","PENDING_RESPONSES","READY_FOR_REVIEW","ESCALATED_FINANCIAL"]}},select:{id:true,reference:true,status:true,createdAt:true,outlet:{select:{name:true}},product:{select:{name:true}},salesQuantity:true,kitchenQuantity:true,detectionRule:true},orderBy:{createdAt:"desc"},take:6}),
      prisma.auditLog.findMany({where:{propertyId:manager.propertyId,createdAt:{gte:today.start},userId:{not:null}},select:{id:true,action:true,module:true,entityType:true,entityId:true,status:true,createdAt:true,user:{select:{name:true}}},orderBy:{createdAt:"desc"},take:8}),
    ]);
    const alerts=inventory.filter(i=>i.quantity.lte(i.reorderLevel)).map(i=>({id:i.id,name:i.product.name,outlet:serviceLocationLabel(i.outlet.name),quantity:i.quantity.toString(),reorderLevel:i.reorderLevel.toString(),unit:i.unit,status:i.quantity.lte(0)?"OUT_OF_STOCK":"LOW_STOCK"}));
    const roomCounts={occupied:rooms.filter(r=>r.status==="OCCUPIED").length,available:rooms.filter(r=>r.status==="AVAILABLE").length,reserved:rooms.filter(r=>r.status==="RESERVED").length,cleaning:rooms.filter(r=>r.status==="CLEANING").length,outOfService:rooms.filter(r=>r.status==="OUT_OF_SERVICE").length};
    return{...empty,connected:true,managerName:manager.name,activeStaff:staff.length,totalStaff:staff.length,openOrders:orders.length,pendingKitchen:orders.filter(o=>o.status==="SENT_TO_KITCHEN").length,readyOrders:orders.filter(o=>o.status==="READY").length,arrivals:reservations.filter(r=>r.checkInAt>=today.start&&r.checkInAt<today.end).length,departures:reservations.filter(r=>r.checkOutAt>=today.start&&r.checkOutAt<today.end).length,occupiedRooms:roomCounts.occupied,totalRooms:rooms.length,attentionCount:alerts.length+variances.length+laundry.filter(l=>l.dueAt<now).length,rooms:roomCounts,outlets:outlets.map(o=>({...o,activeStaff:staff.filter(person=>person.outlets.some(assignment=>assignment.outletId===o.id)).length,activeOrders:orders.filter(x=>x.outletId===o.id).length})),hallBookings:halls.map(h=>({id:h.id,reference:h.reference,eventName:h.eventName,hall:h.hall.name,startsAt:h.startsAt.toISOString(),status:h.status})),laundry:{active:laundry.length,overdue:laundry.filter(l=>l.dueAt<now).length,ready:laundry.filter(l=>l.status==="READY").length},inventoryAlerts:alerts.slice(0,6),exceptions:variances.map(v=>({id:v.id,reference:v.reference,outlet:v.outlet?.name??"Production",issue:`${v.product?.name??v.detectionRule.replaceAll("_"," ")}: operational review required`,status:v.status,createdAt:v.createdAt.toISOString()})),activity:audit.map(a=>({id:a.id,staff:a.user?.name??"System",action:a.action,module:a.module,description:safeOperationalSummary(a),createdAt:a.createdAt.toISOString(),status:a.status}))};
  }catch{return empty;}
}
