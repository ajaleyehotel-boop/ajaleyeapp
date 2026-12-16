import "server-only";
import type { OutletType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { allocateSale, saleWeights, type SalesLine, type SalesOutlet } from "@/lib/sales-attribution";

const received: Prisma.PaymentWhereInput = {
  OR: [
    { method:"CASH",status:{in:["RECORDED","VERIFIED","SETTLED","REFUNDED"]} },
    { method:{notIn:["CASH","ROOM_CHARGE","COMPLIMENTARY"]},status:{in:["VERIFIED","SETTLED"]} },
    { method:{notIn:["CASH","ROOM_CHARGE","COMPLIMENTARY"]},status:"REFUNDED",verifiedAt:{not:null} },
  ],
};

export function recordedSalesWindow(start: Date, end: Date) {
  const dates={gte:start,lt:end};
  const payments={...received,createdAt:dates};
  return {
    where: { status: { not: "DRAFT" }, OR: [{payments:{some:payments}},{refunds:{some:{createdAt:dates}},payments:{some:received}}] } satisfies Prisma.OrderWhereInput,
    payments,
    refunds: { createdAt: dates },
  };
}

export function getRecordedSalesOrders(propertyId:string,start:Date,end:Date) {
  const window = recordedSalesWindow(start, end);
  return prisma.order.findMany({
    where:{ outlet:{propertyId}, ...window.where },
    select:{
      id:true,reference:true,serviceType:true,reservationId:true,carWash:{select:{orderId:true}},
      outlet:{select:{name:true,type:true}},staff:{select:{name:true}},guest:{select:{name:true}},
      items:{select:{productId:true,quantity:true,destination:true,totalMinor:true,product:{select:{name:true,category:true,productionClass:true}}}},
      payments:{where:window.payments,select:{id:true,method:true,status:true,amountMinor:true,createdAt:true}},
      refunds:{where:window.refunds,select:{id:true,amountMinor:true,createdAt:true}},
    },
  });
}

export function recordedSale(order:{
  outlet:{type:OutletType};items:SalesLine[];serviceType?:string;carWash?:{orderId:string}|null;
  payments:{id:string;method:string;status:string;amountMinor:bigint;createdAt:Date}[];
  refunds:{id:string;amountMinor:bigint;createdAt:Date}[];
}) {
  const weights = saleWeights(order.carWash ? {...order,serviceType:"CAR_WASH"} : order);
  const net = new Map<SalesOutlet,bigint>();
  const movements=[
    ...order.payments.map(payment=>({...payment,kind:"payment" as const})),
    ...order.refunds.map(refund=>({...refund,amountMinor:-refund.amountMinor,method:"REFUND",status:"REFUNDED",kind:"refund" as const})),
  ].sort((a,b)=>b.createdAt.getTime()-a.createdAt.getTime())
    .map(movement=>{
      const shares=allocateSale(movement.amountMinor,weights);
      for(const [outlet,amount] of shares)net.set(outlet,(net.get(outlet)??0n)+amount);
      return {...movement,shares};
    });
  return {net,movements};
}
