import "server-only";
import { businessRangeBounds, type BusinessRange } from "@/lib/date-range";
import { percentageChange } from "@/lib/accounting";
import { requireOwnerFinancialAccess } from "@/lib/authorization";
import { emptyOutletSales, saleOutlet, type SalesOutlet } from "@/lib/sales-attribution";
import { prisma } from "@/lib/prisma";
import { salesTrendBucket } from "@/lib/sales-periods";
import { getRecordedSalesOrders, recordedSale } from "@/lib/recorded-sales";

export type SalesData = Awaited<ReturnType<typeof getSalesData>>;

const outletNames = { HOTEL: "Hotel", RESTAURANT: "Restaurant", BAR: "Bar Services", LOUNGE: "Bar Services", CAR_WASH: "Car Wash" };
const byMethod = () => ({CASH:0,BANK_TRANSFER:0,POS_CARD:0,ONLINE:0,ROOM_CHARGE:0,COMPLIMENTARY:0});
type TopItem = { productId:string; name:string; category:string; quantity:number; salesMinor:number };
type Transaction = { id:string; time:string; reference:string; outlet:string; items:string; quantity:number; amountMinor:number; method:string; staff:string };
type Point = {label:string;at:number}&Record<SalesOutlet,number>;

export async function getSalesData(range: BusinessRange = "today", outletType?: SalesOutlet) {
  if (outletType === "LOUNGE") outletType = "BAR";
  const { propertyId } = await requireOwnerFinancialAccess();
  const empty = {
    connected:false,totalSalesMinor:0,changePercent:null as number|null,outlets:emptyOutletSales(),payments:byMethod(),
    chart:[] as Point[],topItems:[] as TopItem[],categories:[] as {name:string;amountMinor:number}[],
    transactions:[] as Transaction[],grossSalesMinor:0,refundsMinor:0,netSalesMinor:0,expensesMinor:null as number|null,
  };
  try {
    const bounds=businessRangeBounds(range);
    const [orders,previous,expenses]=await Promise.all([
      getRecordedSalesOrders(propertyId,bounds.start,bounds.end),
      getRecordedSalesOrders(propertyId,bounds.previousStart,bounds.previousEnd),
      prisma.dailyExpense.aggregate({
        where: { propertyId, ...(outletType ? { outlet: outletType === "BAR" ? { in: ["BAR", "LOUNGE"] } : outletType } : {}), recordedAt: { gte: bounds.start, lt: bounds.end } },
        _sum: { amountMinor: true },
      }).catch(() => null),
    ]);
    const result={...empty,connected:true,expensesMinor:expenses ? Number(expenses._sum.amountMinor ?? 0n) : null};
    const itemMap=new Map<string,TopItem>();
    const categoryMap=new Map<string,number>();
    const series=new Map<string,Point>();
    const outletMatches=(outlet:SalesOutlet)=>!outletType||outlet===outletType;
    const observedTotal=(amounts:Map<SalesOutlet,bigint>)=>[...amounts].reduce((sum,[outlet,amount])=>
      sum+(outletMatches(outlet)?Number(amount):0),0);
    const previousTotal=previous.reduce((sum,order)=>sum+observedTotal(recordedSale(order).net),0);
    for (const order of orders) {
      const {net,movements}=recordedSale(order);
      for(const [outlet,amount] of net)if(outletMatches(outlet))result.outlets[outlet].salesMinor+=Number(amount);
      result.totalSalesMinor+=observedTotal(net);
      const items=order.items.filter(item=>outletMatches(saleOutlet(item,order.outlet.type)));
      const paidOutlets=new Set<SalesOutlet>();
      for(const movement of movements){
        const shares=[...movement.shares].filter(([outlet])=>outletMatches(outlet));
        if(!shares.length)continue;
        const amount=shares.reduce((sum,[,minor])=>sum+Number(minor),0);
        const date=movement.createdAt;
        const label=salesTrendBucket(date,range);
        const point=series.get(label)??{label,at:date.getTime(),HOTEL:0,RESTAURANT:0,BAR:0,LOUNGE:0,CAR_WASH:0};
        for(const [outlet,minor] of shares)point[outlet]+=Number(minor);
        series.set(label,point);
        if(movement.kind==="payment"){
          for(const [outlet] of shares)paidOutlets.add(outlet);
          result.grossSalesMinor+=amount;
          const method=movement.method as keyof typeof result.payments;
          result.payments[method]+=amount;
        }else result.refundsMinor-=amount;
        result.transactions.push({
          id:movement.id,time:date.toISOString(),reference:order.reference,outlet:shares.map(([outlet])=>outletNames[outlet]).join(" / "),
          items:(order.carWash||order.serviceType==="CAR_WASH")?"Car Wash":items.map(item=>item.product.name).join(", "),quantity:(order.carWash||order.serviceType==="CAR_WASH")?1:items.reduce((sum,item)=>sum+Number(item.quantity),0),
          amountMinor:amount,method:movement.method,staff:order.staff.name,
        });
      }
      for(const outlet of paidOutlets)result.outlets[outlet].completed++;
      if(!paidOutlets.size)continue;
      // Item tables describe the goods on orders with receipts in the period.
      for(const item of items){
        const current=itemMap.get(item.productId)??{
          productId:item.productId,name:item.product.name,category:item.product.category,quantity:0,salesMinor:0,
        };
        current.quantity+=Number(item.quantity);
        current.salesMinor+=Number(item.totalMinor);
        itemMap.set(item.productId,current);
        categoryMap.set(item.product.category,(categoryMap.get(item.product.category)??0)+Number(item.totalMinor));
      }
    }
    result.netSalesMinor=result.totalSalesMinor;
    result.changePercent=percentageChange(result.totalSalesMinor,previousTotal);
    result.chart=[...series.values()].sort((a,b)=>a.at-b.at);
    result.transactions=result.transactions.sort((a,b)=>b.time.localeCompare(a.time)||b.id.localeCompare(a.id)).slice(0,10);
    result.topItems=[...itemMap.values()].sort((a,b)=>b.salesMinor-a.salesMinor).slice(0,5);
    result.categories=[...categoryMap].map(([name,amountMinor])=>({name,amountMinor})).sort((a,b)=>b.amountMinor-a.amountMinor);
    return result;
  }catch{
    return empty;
  }
}
