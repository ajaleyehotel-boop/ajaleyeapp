import { serviceLocationLabel } from "@/lib/service-location-label";
import "server-only";
import { prisma } from "@/lib/prisma";
import { percentageChange } from "@/lib/accounting";
import { businessRangeBounds, type BusinessRange } from "@/lib/date-range";
import { requireOwnerFinancialAccess } from "@/lib/authorization";
import { activeOrderFilter } from "@/lib/active-order-filter";
import { emptyOutletSales } from "@/lib/sales-attribution";
import { salesTrendBucket } from "@/lib/sales-periods";
import {getRecordedSalesOrders,recordedSale} from "@/lib/recorded-sales";

export type DashboardRange = BusinessRange;
export type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;

export function dashboardBounds(range: DashboardRange, from?: Date, to?: Date) {
  return businessRangeBounds(range, from, to);
}
const empty = (start:Date,end:Date) => ({ connected:false, range:{start:start.toISOString(),end:end.toISOString()}, totalSalesMinor:0, roomRevenueMinor:0, lodgingOrders:0, previousSalesMinor:0, changePercent:null as number|null, completedTransactions:0, outlets:emptyOutletSales(), rooms:{total:0,occupied:0,vacant:0,reserved:0,outOfService:0,checkIns:0,checkOuts:0,occupancyPercent:0}, operations:{RESTAURANT:{tables:0,available:0,occupied:0,activeOrders:0,pendingOrders:0},BAR:{tables:0,available:0,occupied:0,activeOrders:0,pendingOrders:0},LOUNGE:{tables:0,available:0,occupied:0,activeOrders:0,pendingOrders:0}}, payments:{CASH:0,BANK_TRANSFER:0,POS_CARD:0,ROOM_CHARGE:0,ONLINE:0,COMPLIMENTARY:0}, chart:[] as {label:string;HOTEL:number;RESTAURANT:number;BAR:number;LOUNGE:number;CAR_WASH:number}[], inventoryAlerts:[] as {id:string;name:string;quantity:string;reorderLevel:string;unit:string;outlet:string;status:string}[], recentTransactions:[] as {id:string;time:string;reference:string;outlet:string;customer:string;amountMinor:number;method:string;status:string;staff:string}[], reconciliation:[] as {method:string;expectedMinor:number;verifiedMinor:number;differenceMinor:number;status:string}[], unreadNotifications:0});

export async function getDashboardData(range:DashboardRange="today",from?:Date,to?:Date){
  const b=dashboardBounds(range,from,to); const fallback=empty(b.start,b.end);
  const owner=await requireOwnerFinancialAccess();
  try {
    const propertyId=owner.propertyId;
    const [orders,previous,outletRows,reservations,restaurantCounts,barCounts,loungeCounts,inventoryRows,rec,unread]=await Promise.all([
      getRecordedSalesOrders(propertyId,b.start,b.end),
      getRecordedSalesOrders(propertyId,b.previousStart,b.previousEnd),
      prisma.outlet.findMany({where:{propertyId},select:{id:true,name:true,type:true,rooms:true,tables:true}}),
      prisma.reservation.findMany({where:{room:{outlet:{propertyId}},OR:[{actualCheckInAt:{gte:b.start,lt:b.end}},{actualCheckOutAt:{gte:b.start,lt:b.end}}]},select:{actualCheckInAt:true,actualCheckOutAt:true}}),
      prisma.order.groupBy({by:["status"],where:{outlet:{propertyId,type:"RESTAURANT"},createdAt:{lt:b.end},...activeOrderFilter},_count:true}),
      prisma.order.groupBy({by:["status"],where:{outlet:{propertyId,type:"BAR"},createdAt:{lt:b.end},...activeOrderFilter},_count:true}),
      prisma.order.groupBy({by:["status"],where:{outlet:{propertyId,type:"LOUNGE"},createdAt:{lt:b.end},...activeOrderFilter},_count:true}),
      prisma.inventoryItem.findMany({
        where: { archivedAt:null, outlet: { propertyId } },
        orderBy: [{ product: { name: "asc" } }, { id: "asc" }],
        select: {
          id: true,
          quantity: true,
          reorderLevel: true,
          unit: true,
          product: { select: { name: true } },
          outlet: { select: { name: true } },
        },
      }),
      prisma.reconciliation.findMany({where:{outlet:{propertyId},businessDate:{gte:b.start,lt:b.end}},select:{method:true,expectedMinor:true,verifiedMinor:true,differenceMinor:true,status:true}}),
      prisma.notification.count({where:{propertyId,readAt:null,OR:[{userId:null},{userId:owner.id}]}}),
    ]);
    const activity=orders.map(order=>({order,...recordedSale(order)}));
    const movementTotal=(rows:typeof activity)=>rows.reduce((sum,row)=>
      sum+row.movements.reduce((total,movement)=>total+Number(movement.amountMinor),0),0);
    const total=movementTotal(activity);
    const lodging = activity.filter(({order})=>order.serviceType==="LODGING"&&!!order.reservationId&&!order.carWash);
    const prev=movementTotal(previous.map(order=>({order,...recordedSale(order)})));
    const outletSales=emptyOutletSales();
    const points=new Map<string,typeof fallback.chart[number] & {at:number}>();
    for(const sale of activity){
      for(const [outlet,amount] of sale.net)outletSales[outlet].salesMinor+=Number(amount);
      const paidOutlets=new Set(sale.movements.filter(movement=>movement.kind==="payment").flatMap(movement=>[...movement.shares.keys()]));
      for(const outlet of paidOutlets)outletSales[outlet].completed++;
      for(const movement of sale.movements){
        const label=salesTrendBucket(movement.createdAt,range);
        const point=points.get(label)??{label,at:movement.createdAt.getTime(),HOTEL:0,RESTAURANT:0,BAR:0,LOUNGE:0,CAR_WASH:0};
        for(const [outlet,amount] of movement.shares)point[outlet]+=Number(amount);
        points.set(label,point);
      }
    }
    const recentTransactions=activity.flatMap(({order,movements})=>movements.map(movement=>({
      id:movement.id,time:movement.createdAt.toISOString(),
      reference:order.reference,outlet:[...movement.shares.keys()].map(outlet=>({HOTEL:"Hotel",RESTAURANT:"Restaurant",BAR:"Bar Services",LOUNGE:"Bar Services",CAR_WASH:"Car Wash"})[outlet]).join(" / "),
      customer:order.guest?.name??"Walk-in",amountMinor:Number(movement.amountMinor),method:movement.method,status:movement.status,staff:order.staff.name,
    }))).sort((a,b)=>b.time.localeCompare(a.time)).slice(0,5);
    const hotel=outletRows.find(o=>o.type==="HOTEL"); const rooms=hotel?.rooms??[];
    const operations=Object.fromEntries((["RESTAURANT","BAR","LOUNGE"] as const).map(type=>{const o=outletRows.find(x=>x.type===type);const tables=type==="BAR"?outletRows.filter(x=>x.type==="BAR"||x.type==="LOUNGE").flatMap(x=>x.tables):o?.tables??[];return [type,{tables:tables.length,available:tables.filter(t=>t.status==="AVAILABLE").length,occupied:tables.filter(t=>t.status==="OCCUPIED").length,activeOrders:0,pendingOrders:0}]})) as typeof fallback.operations;
    const countsByType={RESTAURANT:restaurantCounts,BAR:[...barCounts,...loungeCounts],LOUNGE:[]};for(const type of ["RESTAURANT","BAR","LOUNGE"] as const){const counts=countsByType[type];operations[type].activeOrders=counts.reduce((a,c)=>a+c._count,0);operations[type].pendingOrders=counts.filter(c=>c.status==="SENT_TO_KITCHEN").reduce((a,c)=>a+c._count,0);}
    const payments={...fallback.payments};for(const sale of activity)for(const movement of sale.movements){if(movement.kind==="payment")payments[movement.method as keyof typeof payments]+=Number(movement.amountMinor);}
    const inv=inventoryRows.filter(i=>i.quantity.lte(i.reorderLevel)).map(i=>({id:i.id,name:i.product.name,quantity:i.quantity.toString(),reorderLevel:i.reorderLevel.toString(),unit:i.unit,outlet:serviceLocationLabel(i.outlet.name),status:i.quantity.lte(0)?"OUT_OF_STOCK":"LOW_STOCK"}));
    return {...fallback,connected:true,totalSalesMinor:total,roomRevenueMinor:movementTotal(lodging),lodgingOrders:lodging.filter(row=>row.movements.some(movement=>movement.kind==="payment")).length,previousSalesMinor:prev,changePercent:percentageChange(total,prev),completedTransactions:activity.filter(row=>row.movements.some(movement=>movement.kind==="payment")).length,outlets:outletSales,chart:[...points.values()].sort((a,b)=>a.at-b.at),rooms:{total:rooms.length,occupied:rooms.filter(r=>r.status==="OCCUPIED").length,vacant:rooms.filter(r=>r.status==="AVAILABLE").length,reserved:rooms.filter(r=>r.status==="RESERVED").length,outOfService:rooms.filter(r=>r.status==="OUT_OF_SERVICE").length,checkIns:reservations.filter(r=>r.actualCheckInAt&&r.actualCheckInAt>=b.start&&r.actualCheckInAt<b.end).length,checkOuts:reservations.filter(r=>r.actualCheckOutAt&&r.actualCheckOutAt>=b.start&&r.actualCheckOutAt<b.end).length,occupancyPercent:rooms.length?Number((rooms.filter(r=>r.status==="OCCUPIED").length/rooms.length*100).toFixed(1)):0},operations,payments,inventoryAlerts:inv,recentTransactions,reconciliation:rec.map(r=>({method:r.method,expectedMinor:Number(r.expectedMinor),verifiedMinor:Number(r.verifiedMinor),differenceMinor:Number(r.differenceMinor),status:r.status})),unreadNotifications:unread};
  } catch { return fallback; }
}
