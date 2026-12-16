import type { StaffPaymentMethod } from "@/lib/staff-payment-method";
import {randomUUID} from "node:crypto";
import type {Prisma} from "@prisma/client";
import { isMoneyReceived } from "@/lib/accounting";

export const lodgingAmenitySkus = ["LODGING-SOAP", "LODGING-TOILET-ROLL"] as const;

export function lodgingNights(checkIn: Date, checkOut: Date) {
  return Math.max(1, Math.ceil((checkOut.getTime() - checkIn.getTime()) / 86_400_000));
}

export function scheduledCheckout(arrival: string, nights: number) {
  return new Date(new Date(`${arrival}T12:00:00+01:00`).getTime() + nights * 86_400_000);
}

export function lateCheckoutRate(checkOut: Date, now = new Date()) {
  const departure = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(checkOut);
  const six = new Date(`${departure}T18:00:00+01:00`);
  const three = new Date(`${departure}T15:00:00+01:00`);
  return now >= six ? 100 : now >= three ? 25 : 0;
}

export function lateCheckoutCharge(checkOut: Date, nightlyRate: bigint, now = new Date()) {
  const rate = lateCheckoutRate(checkOut, now);
  return rate === 100 ? nightlyRate : rate === 25 ? (nightlyRate + 2n) / 4n : 0n;
}

export function recordedLateCheckout(orders: (LodgingOrder & { refunds: { amountMinor: bigint }[] })[], reservationId: string, checkOut: Date, actualCheckOut: Date | null) {
  const prefix = lateCheckoutPrefix(reservationId, checkOut);
  const billed = orders.filter(order => order.serviceType === "LODGING"
    && ["OPEN", "COMPLETED"].includes(order.status) && order.idempotencyKey?.startsWith(prefix));
  const charged = billed.reduce((sum, order) => sum + order.totalMinor, 0n);
  if (charged <= 0n) return null;
  const rate = actualCheckOut ? lateCheckoutRate(checkOut, actualCheckOut) : 0;
  const balance = billed.reduce((sum, order) => {
    const due = order.totalMinor - order.refunds.reduce((total, refund) => total + refund.amountMinor, 0n) - netLodgingReceived([order]);
    return sum + (due > 0n ? due : 0n);
  }, 0n);
  return {
    rate: rate || null,
    chargedMinor: Number(charged),
    balanceMinor: Number(balance),
  };
}

type LodgingOrder = {
  serviceType: string; status: string; totalMinor: bigint; idempotencyKey?: string | null;
  payments: { method: string; status: string; amountMinor: bigint; refunds: { amountMinor: bigint }[] }[];
};

export function refundableReservationPayments(orders: (Omit<LodgingOrder, "payments"> & {
  id: string;
  payments: (LodgingOrder["payments"][number] & { id: string })[];
})[]) {
  return orders.filter(order => order.serviceType === "LODGING" && !["CANCELLED", "VOIDED"].includes(order.status))
    .flatMap(order => order.payments.filter(payment => isMoneyReceived(payment.method, payment.status)).map(payment => ({
      orderId: order.id, paymentId: payment.id, method: payment.method,
      amountMinor: payment.amountMinor - payment.refunds.reduce((sum, refund) => sum + refund.amountMinor, 0n),
    }))).filter(payment => payment.amountMinor > 0n);
}

function netLodgingReceived(orders: LodgingOrder[]) {
  return orders.flatMap(order => order.payments).filter(payment => isMoneyReceived(payment.method, payment.status))
    .reduce((sum, payment) => sum + payment.amountMinor - payment.refunds.reduce((total, refund) => total + refund.amountMinor, 0n), 0n);
}

export function lateCheckoutPrefix(reservationId: string, checkOut: Date) {
  return `lodging-late:${reservationId}:${checkOut.toISOString()}:`;
}

export function lateCheckoutBalance(orders: LodgingOrder[], reservationId: string, checkOut: Date, nightlyRate: bigint, now = new Date()) {
  const charge = lateCheckoutCharge(checkOut, nightlyRate, now);
  const paid = netLodgingReceived(orders.filter(order => order.status === "COMPLETED" && order.idempotencyKey?.startsWith(lateCheckoutPrefix(reservationId, checkOut))));
  return charge > paid ? charge - paid : 0n;
}

export function lodgingPaymentStatus(orders: LodgingOrder[]) {
  const lodging = orders.filter(order => order.serviceType === "LODGING" && (order.status === "COMPLETED" || order.status === "OPEN" && order.idempotencyKey?.startsWith("lodging-payment:")) && !order.idempotencyKey?.startsWith("lodging-late:"));
  const billedMinor = lodging.reduce((sum, order) => sum + order.totalMinor, 0n);
  const paidMinor = netLodgingReceived(lodging);
  return { recorded: lodging.length > 0, paid: billedMinor > 0n && paidMinor >= billedMinor, billedMinor, paidMinor };
}

export async function recordPaidLodging(tx: Prisma.TransactionClient, input: {
  reservationId: string; reference: string; propertyId: string; outletId: string; guestId: string;
  staffId: string; nights: number; lodgers: number; nightlyRate: bigint;
  method: StaffPaymentMethod; paymentReference?: string; extensionFrom?: Date; issueOnPartial?:boolean;
  installment?: {
    amountMinor:bigint; billedMinor:bigint; remainingMinor:bigint; verificationId:string;
    existingOrder?: {id:string;reference:string};
  };
}) {
  const {reservationId,nights,nightlyRate} = input;
  const idempotencyKey = input.extensionFrom
    ? `lodging-extension:${reservationId}:${input.extensionFrom.toISOString()}`
    : `lodging-payment:${reservationId}`;
  const prior = await tx.order.findUnique({ where: { idempotencyKey }, select: { id: true } });
  const installment=input.installment;
  if (prior && prior.id!==installment?.existingOrder?.id) throw new Error("Lodging payment has already been recorded for this reservation.");
  if (!prior && installment?.existingOrder) throw new Error("The lodging bill changed. Refresh and try again.");
  if (nightlyRate <= 0n) throw new Error("Set a room rate before recording lodging payment.");
  const totalMinor=installment?.billedMinor??nightlyRate*BigInt(nights);
  const amountMinor=installment?.amountMinor??totalMinor;
  const remainingMinor=(installment?.remainingMinor??totalMinor)-amountMinor;
  if(amountMinor<=0n||remainingMinor<0n)throw new Error("Enter a positive payment up to the remaining balance.");
  const receipt=prior&&installment?.existingOrder
    ? await appendLodgingPayment(tx,{...input,idempotencyKey:`${idempotencyKey}:${installment.verificationId}`,amountMinor,
        existingOrder:installment.existingOrder,complete:remainingMinor===0n})
    : await recordLodgingReceipt(tx,{...input,idempotencyKey,totalMinor,amountMinor,
        paymentKey:installment?`${idempotencyKey}:${installment.verificationId}`:undefined});
  const supplies=remainingMinor===0n||input.issueOnPartial
    ? await issueLodgingAmenities(tx,{...input,idempotencyKey,checkPrior:Boolean(prior)})
    : {units:0,missingSupplies:[]};
  return {...receipt,...supplies,remainingMinor:Number(remainingMinor)};
}

export async function issueLodgingAmenities(tx:Prisma.TransactionClient,input:{
  reservationId:string;reference:string;propertyId:string;outletId:string;staffId:string;
  nights:number;lodgers:number;idempotencyKey:string;checkPrior?:boolean;
}){
  const {reservationId,reference,propertyId,outletId,staffId,nights,lodgers,idempotencyKey}=input;
  const issued=new Set(input.checkPrior?(await tx.stockMovement.findMany({
    where:{idempotencyKey:{in:lodgingAmenitySkus.map(sku=>`${idempotencyKey}:${sku}`)}},select:{idempotencyKey:true},
  })).map(movement=>movement.idempotencyKey):[]);
  if(issued.size===lodgingAmenitySkus.length)return {units:0,missingSupplies:[] as string[]};
  const units = nights * lodgers;
  const stock = await tx.inventoryItem.findMany({
    where: {outletId, product: {propertyId, active:true, sku:{in:[...lodgingAmenitySkus]}}},
    select: {id:true, product:{select:{name:true,sku:true}}},
    orderBy:{id:"asc"},
  });
  const missingSupplies: string[] = [];
  for (const [sku, name] of [["LODGING-SOAP", "Guest soap"], ["LODGING-TOILET-ROLL", "Toilet roll"]] as const) {
    if(issued.has(`${idempotencyKey}:${sku}`))continue;
    const item = stock.find(row => row.product.sku === sku);
    if (!item) {
      missingSupplies.push(name);
      continue;
    }
    const changed = await tx.inventoryItem.updateMany({
      where:{id:item.id,quantity:{gte:units}},
      data:{quantity:{decrement:units},version:{increment:1}},
    });
    if (!changed.count) {
      missingSupplies.push(name);
      continue;
    }
    await tx.stockMovement.create({data:{
      reference:`AMN-${randomUUID()}`,
      idempotencyKey:`${idempotencyKey}:${item.product.sku}`,
      inventoryItemId:item.id,outletId,staffId,type:"SALE_CONSUMPTION",quantity:-units,
      reason:`${reference} · ${lodgers} lodger(s) × ${nights} booked night(s)`,
    }});
  }
  if (missingSupplies.length) await tx.notification.create({data:{
    propertyId,outletId,type:"LOW_STOCK",title:"Lodging supplies pending",
    body:`${reference} requires ${units} of each: ${missingSupplies.join(", ")}. Record available stock and issue the supplies.`,
    entityType:"Reservation",entityId:reservationId,
  }});
  return {units,missingSupplies};
}

export async function recordLodgingReceipt(tx: Prisma.TransactionClient, input: {
  idempotencyKey:string; totalMinor:bigint; reservationId:string; outletId:string; guestId:string; staffId:string;
  method:StaffPaymentMethod; paymentReference?:string; amountMinor?:bigint; paymentKey?:string;
}) {
  const {idempotencyKey,totalMinor,reservationId,outletId,guestId,staffId,method,paymentReference}=input;
  const amountMinor=input.amountMinor??totalMinor;
  const now = new Date();
  const order = await tx.order.create({
    data:{
      reference:`LOD-${randomUUID()}`, idempotencyKey, outletId, staffId, guestId, reservationId,
      serviceType:"LODGING",serviceLocation:"ROOM",intendedPaymentPoint:"RECEPTION",
      status:amountMinor===totalMinor?"COMPLETED":"OPEN",completedAt:amountMinor===totalMinor?now:null,subtotalMinor:totalMinor,totalMinor,
      payments:{create:{
        reference:`RCP-${randomUUID()}`,idempotencyKey:input.paymentKey??idempotencyKey,outletId,staffId,method,amountMinor,
        status:method==="CASH"?"RECORDED":"VERIFIED",
        ...(method!=="CASH"?{terminalReference:paymentReference,verifiedAt:now}:{}),
      }},
    },
    select:{id:true,reference:true},
  });
  return {...order,totalMinor:Number(amountMinor)};
}

async function appendLodgingPayment(tx:Prisma.TransactionClient,input:{
  existingOrder:{id:string;reference:string}; idempotencyKey:string;
  amountMinor:bigint; outletId:string; staffId:string; method:StaffPaymentMethod;
  paymentReference?:string; complete:boolean;
}){
  const {existingOrder,idempotencyKey,amountMinor,outletId,staffId,method,paymentReference,complete}=input;
  const now=new Date();
  // Touch the bill for every instalment so concurrent saves conflict on the same row.
  const updated=await tx.order.updateMany({where:{id:existingOrder.id,status:"OPEN"},data:{
    updatedAt:now,...(complete?{status:"COMPLETED",completedAt:now}:{}),
  }});
  if(updated.count!==1)throw new Error("The lodging bill changed. Refresh and try again.");
  await tx.payment.create({data:{
    orderId:existingOrder.id,reference:`RCP-${randomUUID()}`,idempotencyKey,outletId,staffId,method,amountMinor,
    status:method==="CASH"?"RECORDED":"VERIFIED",
    ...(method!=="CASH"?{terminalReference:paymentReference,verifiedAt:now}:{}),
  }});
  return {...existingOrder,totalMinor:Number(amountMinor)};
}
