import { z } from "zod";
import { staffPaymentMethods } from "./staff-payment-method";

export const nairaAmountSchema=z.string().trim().regex(/^\d{1,11}(?:\.\d{1,2})?$/).transform(value=>{
  const [naira,kobo=""]=value.split(".");
  return BigInt(naira)*100n+BigInt(kobo.padEnd(2,"0"));
});

export const reservationDepositsSchema=z.object({
  method:z.enum(staffPaymentMethods),confirmed:z.literal("on"),
  rooms:z.array(z.object({roomId:z.string().min(1),amountNaira:nairaAmountSchema.refine(amount=>amount>0n),
    lodgers:z.coerce.number().int().min(1).max(100),expectedTotalMinor:z.coerce.number().int().positive().safe()})).min(1),
});

export function readReservationDeposits(form:FormData,rooms:readonly {id:string;rateMinor:number}[],nights:number){
  return {method:form.get("depositMethod"),confirmed:form.get("depositConfirmed"),rooms:rooms.map(room=>({
    roomId:room.id,amountNaira:form.get(`deposit:${room.id}`),lodgers:form.get(`lodgers:${room.id}`),
    expectedTotalMinor:room.rateMinor*nights,
  }))};
}
