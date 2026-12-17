import "server-only";
import { serviceLocationLabel } from "@/lib/service-location-label";
import { pendingOrderCancellations } from "@/lib/pending-order-cancellations";
import { pendingGuestOrder } from "@/lib/room-service-routing";
import { prisma } from "@/lib/prisma";
import type { StaffContext } from "@/lib/staff-access";
import { isMoneyReceived } from "@/lib/accounting";
import { terminalRules } from "@/lib/staff-service-rules";
export async function remainingData(section:string,c:StaffContext,includeDebtRecords=false,orderIds?:string[]){
 const propertyId=c.user.propertyId;
 const [laundry,laundryCatalogue]=section==="laundry"?await Promise.all([prisma.laundryOrder.findMany({where:{propertyId},orderBy:{createdAt:"desc"},take:150}),prisma.laundryServiceRate.findMany({where:{propertyId,active:true},select:{id:true,itemName:true,service:true,unitPriceMinor:true},orderBy:[{service:"asc"},{itemName:"asc"}]})]):[[],[]];
 const terminal=terminalRules[c.user.staffId as keyof typeof terminalRules];
 const orders=section==="pos"&&terminal?await prisma.order.findMany({where:{outlet:{propertyId},...(orderIds?{id:{in:orderIds}}:{intendedPaymentPoint:terminal.point==="RECEPTION"?"RECEPTION":{in:["INDOOR_BAR","LOUNGE"]}}),status:{notIn:["DRAFT","CANCELLED","VOIDED"]},OR:[{originDevice:null},{NOT:pendingGuestOrder}]},include:{staff:{select:{name:true,staffId:true}},refunds:true,debt:{select:{customerName:true}},items:{where:{quantity:{gt:0}},include:{product:{select:{name:true}}}},payments:{include:{refunds:true,staff:{select:{name:true}}}},table:true},orderBy:{createdAt:"desc"},take:150}):[];
 const heldOrders = new Set(orders.length ? (await prisma.auditLog.findMany({
  where: { ...pendingOrderCancellations, propertyId, entityId: { in: orders.map(order => order.id) } },
  select: { entityId: true },
 })).map(row => row.entityId) : []);
 const requests=section==="debtors"&&includeDebtRecords?await prisma.auditLog.findMany({where:{propertyId,action:"REQUEST_OUTSTANDING_BALANCE"},include:{user:{select:{name:true}}},orderBy:{createdAt:"desc"},take:100}):[];
 const cases=section==="debtors"&&requests.length?await prisma.reservation.findMany({where:{id:{in:requests.flatMap(r=>r.entityId?[r.entityId]:[])},room:{outlet:{propertyId}}},select:{id:true,reference:true,guest:{select:{name:true,phone:true}},room:{select:{number:true}}}}):[];
 const historyIds=section==="laundry"?laundry.map(r=>r.id):section==="debtors"?requests.map(r=>r.id):[];
 const history=historyIds.length?await prisma.auditLog.findMany({where:{propertyId,entityId:{in:historyIds}},include:{user:{select:{name:true}}},orderBy:{createdAt:"asc"},take:1000}):[];
 return{history:history.map(e=>({id:e.id,entityId:e.entityId,action:e.action,text:e.description,staff:e.user?.name??"Not recorded",at:e.createdAt.toISOString()})),laundryCatalogue:laundryCatalogue.map(r=>({...r,unitPriceMinor:Number(r.unitPriceMinor)})),laundry:laundry.map(r=>({id:r.id,reference:r.reference,guest:r.guestName,room:r.roomNumber,items:r.itemSummary,service:r.service,status:r.status,payment:r.paymentStatus,amount:Number(r.amountMinor),due:r.dueAt.toISOString(),createdAt:r.createdAt.toISOString()})),orders:orders.filter(o=>!heldOrders.has(o.id)).map(o=>{
  const paid=o.payments.filter(p=>isMoneyReceived(p.method,p.status)).reduce((s,p)=>s+Number(p.amountMinor)-p.refunds.reduce((v,r)=>v+Number(r.amountMinor),0),0);return{id:o.id,reference:o.reference,staffUserId:o.staffId,staff:o.staff.name,staffId:o.staff.staffId,location:o.table?.name??serviceLocationLabel(o.serviceLocation??o.serviceType),total:Number(o.totalMinor)-o.refunds.reduce((s,r)=>s+Number(r.amountMinor),0),paid,balance:Math.max(0,Number(o.totalMinor)-o.refunds.reduce((s,r)=>s+Number(r.amountMinor),0)-paid),at:o.createdAt.toISOString(),debtorName:o.debt?.customerName??null,items:o.items.map(i=>({id:i.id,name:i.product.name,qty:Number(i.quantity),total:Number(i.totalMinor)})),payments:o.payments.map(p=>({id:p.id,reference:p.reference,amount:Number(p.amountMinor),method:p.method,status:p.status,staff:p.staff.name,at:p.createdAt.toISOString()}))}}),debts:requests.map(r=>{const source=cases.find(s=>s.id===r.entityId);const after=r.after as Record<string,unknown>|null;return{id:r.id,reference:`REQ-${r.id.slice(-6).toUpperCase()}`,source:source?.reference??r.entityId??"Unknown source",customer:source?.guest.name??"Source unavailable",phone:source?.guest.phone??null,room:source?.room.number??null,amount:Number(after?.amountMinor??0),reason:String(after?.reason??""),recorder:r.user?.name??"System",status:"Awaiting Approval",at:r.createdAt.toISOString()}})};
}
export type RemainingData=Awaited<ReturnType<typeof remainingData>>;
