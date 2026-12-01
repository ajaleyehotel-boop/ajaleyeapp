export type NettableOrder={totalMinor:bigint;refunds:{amountMinor:bigint}[]};
export function netOrderMinor(order:NettableOrder){return order.totalMinor-order.refunds.reduce((sum,item)=>sum+item.amountMinor,0n)}
export function percentageChange(current:number,previous:number){if(previous===0)return null;return Number((((current-previous)/previous)*100).toFixed(1))}
export function reconciliation(expectedMinor:number,verifiedMinor:number){const differenceMinor=verifiedMinor-expectedMinor;return{expectedMinor,verifiedMinor,differenceMinor,status:differenceMinor===0?"RECONCILED":"DISCREPANCY"}}
export function calculateSaleTotals(subtotalMinor:number,discountMinor=0){
  if(!Number.isInteger(subtotalMinor)||!Number.isInteger(discountMinor)||subtotalMinor<0||discountMinor<0||discountMinor>subtotalMinor)throw new Error("INVALID_SALE_TOTALS");
  const serviceChargeMinor=Math.round((subtotalMinor-discountMinor)*0.05);
  const taxMinor=Math.round((subtotalMinor-discountMinor+serviceChargeMinor)*0.075);
  return{subtotalMinor,discountMinor,serviceChargeMinor,taxMinor,totalMinor:subtotalMinor-discountMinor+serviceChargeMinor+taxMinor};
}
export function isMoneyReceived(method:string,status:string){
  if(method==="ROOM_CHARGE"||method==="COMPLIMENTARY")return false;
  if(method==="CASH")return["RECORDED","VERIFIED","SETTLED"].includes(status);
  return["VERIFIED","SETTLED"].includes(status);
}
