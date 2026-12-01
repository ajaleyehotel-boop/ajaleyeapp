import "server-only";
import { prisma } from "@/lib/prisma";
import { netOrderMinor } from "@/lib/accounting";
import { businessRangeBounds } from "@/lib/date-range";
import { requireOwnerFinancialAccess } from "@/lib/authorization";

export type DashboardRange = "today" | "yesterday" | "week" | "month" | "custom";
export type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;

export function dashboardBounds(range: DashboardRange, from?: Date, to?: Date) {
  return businessRangeBounds(range, from, to);
}
const empty = (start:Date,end:Date) => ({ connected:false, range:{start:start.toISOString(),end:end.toISOString()}, totalSalesMinor:0, previousSalesMinor:0, changePercent:null as number|null, completedTransactions:0, outlets:{HOTEL:{salesMinor:0,completed:0},RESTAURANT:{salesMinor:0,completed:0},BAR:{salesMinor:0,completed:0},LOUNGE:{salesMinor:0,completed:0}}, rooms:{total:0,occupied:0,vacant:0,reserved:0,outOfService:0,checkIns:0,checkOuts:0,occupancyPercent:0}, operations:{RESTAURANT:{tables:0,available:0,occupied:0,activeOrders:0,pendingOrders:0},BAR:{tables:0,available:0,occupied:0,activeOrders:0,pendingOrders:0},LOUNGE:{tables:0,available:0,occupied:0,activeOrders:0,pendingOrders:0}}, payments:{CASH:0,BANK_TRANSFER:0,POS_CARD:0,ROOM_CHARGE:0,ONLINE:0,COMPLIMENTARY:0}, chart:[] as {label:string;HOTEL:number;RESTAURANT:number;BAR:number;LOUNGE:number}[], inventoryAlerts:[] as {id:string;name:string;quantity:string;reorderLevel:string;unit:string;outlet:string;status:string}[], recentTransactions:[] as {id:string;time:string;reference:string;outlet:string;customer:string;amountMinor:number;method:string;status:string;staff:string}[], reconciliation:[] as {method:string;expectedMinor:number;verifiedMinor:number;differenceMinor:number;status:string}[], unreadNotifications:0});

export async function getDashboardData(range:DashboardRange="today",from?:Date,to?:Date){
  const b=dashboardBounds(range,from,to); const fallback=empty(b.start,b.end);
  const owner=await requireOwnerFinancialAccess();
  try {
    const propertyId=owner.propertyId;
    const [completed,previous,outletRows,reservations,restaurantCounts,barCounts,loungeCounts,payRows,inventoryRows,rec,unread]=await Promise.all([
      prisma.order.findMany({where:{outlet:{propertyId},status:"COMPLETED",completedAt:{gte:b.start,lt:b.end}},select:{id:true,totalMinor:true,completedAt:true,outlet:{select:{name:true,type:true}},guest:{select:{name:true}},staff:{select:{name:true}},payments:{where:{status:{notIn:["FAILED","VOIDED"]}},select:{method:true,status:true}},refunds:{select:{amountMinor:true}}},orderBy:{completedAt:"desc"}}),
      prisma.order.findMany({where:{outlet:{propertyId},status:"COMPLETED",completedAt:{gte:b.previousStart,lt:b.previousEnd}},select:{totalMinor:true,refunds:{select:{amountMinor:true}}}}),
      prisma.outlet.findMany({where:{propertyId},select:{id:true,name:true,type:true,rooms:true,tables:true}}),
      prisma.reservation.findMany({where:{room:{outlet:{propertyId}},OR:[{actualCheckInAt:{gte:b.start,lt:b.end}},{actualCheckOutAt:{gte:b.start,lt:b.end}}]},select:{actualCheckInAt:true,actualCheckOutAt:true}}),
      prisma.order.groupBy({by:["status"],where:{outlet:{propertyId,type:"RESTAURANT"},createdAt:{lt:b.end},status:{in:["OPEN","SENT_TO_KITCHEN","READY"]}},_count:true}),
      prisma.order.groupBy({by:["status"],where:{outlet:{propertyId,type:"BAR"},createdAt:{lt:b.end},status:{in:["OPEN","SENT_TO_KITCHEN","READY"]}},_count:true}),
      prisma.order.groupBy({by:["status"],where:{outlet:{propertyId,type:"LOUNGE"},createdAt:{lt:b.end},status:{in:["OPEN","SENT_TO_KITCHEN","READY"]}},_count:true}),
      prisma.payment.groupBy({by:["method"],where:{outlet:{propertyId},createdAt:{gte:b.start,lt:b.end},status:{in:["RECORDED","VERIFIED","SETTLED"]}},_sum:{amountMinor:true}}),
      prisma.inventoryItem.findMany({where:{outlet:{propertyId}},include:{product:{select:{name:true}},outlet:{select:{name:true}}}}),
      prisma.reconciliation.findMany({where:{outlet:{propertyId},businessDate:{gte:b.start,lt:b.end}},select:{method:true,expectedMinor:true,verifiedMinor:true,differenceMinor:true,status:true}}),
      prisma.notification.count({where:{propertyId,readAt:null,OR:[{userId:null},{userId:owner.id}]}}),
    ]);
    const net=(o:{totalMinor:bigint;refunds:{amountMinor:bigint}[]})=>Number(netOrderMinor(o));
    const total=completed.reduce((a,o)=>a+net(o),0); const prev=previous.reduce((a,o)=>a+net(o),0);
    const outletSales={HOTEL:{salesMinor:0,completed:0},RESTAURANT:{salesMinor:0,completed:0},BAR:{salesMinor:0,completed:0},LOUNGE:{salesMinor:0,completed:0}};
    for(const o of completed){outletSales[o.outlet.type].salesMinor+=net(o);outletSales[o.outlet.type].completed++;}
    const hotel=outletRows.find(o=>o.type==="HOTEL"); const rooms=hotel?.rooms??[];
    const operations=Object.fromEntries((["RESTAURANT","BAR","LOUNGE"] as const).map(type=>{const o=outletRows.find(x=>x.type===type);const tables=o?.tables??[];return [type,{tables:tables.length,available:tables.filter(t=>t.status==="AVAILABLE").length,occupied:tables.filter(t=>t.status==="OCCUPIED").length,activeOrders:0,pendingOrders:0}]})) as typeof fallback.operations;
    const countsByType={RESTAURANT:restaurantCounts,BAR:barCounts,LOUNGE:loungeCounts};for(const type of ["RESTAURANT","BAR","LOUNGE"] as const){const counts=countsByType[type];operations[type].activeOrders=counts.reduce((a,c)=>a+c._count,0);operations[type].pendingOrders=counts.filter(c=>c.status==="SENT_TO_KITCHEN").reduce((a,c)=>a+c._count,0);}
    const payments={...fallback.payments};for(const p of payRows)payments[p.method]=Number(p._sum.amountMinor??0n);
    const inv=inventoryRows.filter(i=>i.quantity.lte(i.reorderLevel)).map(i=>({id:i.id,name:i.product.name,quantity:i.quantity.toString(),reorderLevel:i.reorderLevel.toString(),unit:i.unit,outlet:i.outlet.name,status:i.quantity.lte(0)?"OUT_OF_STOCK":"LOW_STOCK"}));
    return {...fallback,connected:true,totalSalesMinor:total,previousSalesMinor:prev,changePercent:prev?Number((((total-prev)/prev)*100).toFixed(1)):null,completedTransactions:completed.length,outlets:outletSales,rooms:{total:rooms.length,occupied:rooms.filter(r=>r.status==="OCCUPIED").length,vacant:rooms.filter(r=>r.status==="AVAILABLE").length,reserved:rooms.filter(r=>r.status==="RESERVED").length,outOfService:rooms.filter(r=>r.status==="OUT_OF_SERVICE").length,checkIns:reservations.filter(r=>r.actualCheckInAt&&r.actualCheckInAt>=b.start&&r.actualCheckInAt<b.end).length,checkOuts:reservations.filter(r=>r.actualCheckOutAt&&r.actualCheckOutAt>=b.start&&r.actualCheckOutAt<b.end).length,occupancyPercent:rooms.length?Number((rooms.filter(r=>r.status==="OCCUPIED").length/rooms.length*100).toFixed(1)):0},operations,payments,inventoryAlerts:inv,recentTransactions:completed.slice(0,5).map(o=>({id:o.id,time:o.completedAt?.toISOString()??"",reference:o.id,outlet:o.outlet.name,customer:o.guest?.name??"Walk-in",amountMinor:net(o),method:o.payments[0]?.method??"UNPAID",status:o.payments[0]?.status??"UNPAID",staff:o.staff.name})),reconciliation:rec.map(r=>({method:r.method,expectedMinor:Number(r.expectedMinor),verifiedMinor:Number(r.verifiedMinor),differenceMinor:Number(r.differenceMinor),status:r.status})),unreadNotifications:unread};
  } catch { return fallback; }
}
