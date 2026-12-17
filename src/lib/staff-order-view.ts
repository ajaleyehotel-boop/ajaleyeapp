import type { RedesignOrder } from "@/lib/staff-redesign";
type Summary=Pick<RedesignOrder,"status"|"stage"|"served"|"cancelRequested"|"paymentStatus">&Partial<Pick<RedesignOrder,"awaitingForward"|"history">>&{
 items?: Pick<RedesignOrder["items"][number], "destination"|"productionStage">[];
};
export const orderFilters=["All Orders","Uncompleted","Pending","Open","Preparing","Ready","Collected","Not served","Served","Completed","Cancellation Requested","Unpaid","Part Paid","Paid"] as const;
export type OrderFilter=typeof orderFilters[number];
export function drinkServiceStatus(order: Pick<Summary,"served"|"history">, item: Pick<RedesignOrder["items"][number], "productionStage">) {
 return order.served || item.productionStage === "COLLECTED" || order.history?.some(event=>event.action==="DRINK_READY")
  ? "Served" : "Not served";
}
export function orderViewStatus(order:Summary){
 if(["CANCELLED","VOIDED"].includes(order.status))return "Cancelled";
 if(order.status==="COMPLETED")return "Completed";
 if(order.awaitingForward)return "Pending";
 if(order.cancelRequested)return "Cancellation Requested";
 if(order.served)return "Served";
 if(order.status==="DRAFT")return "Pending";
 const food = order.items?.find(item=>item.destination==="KITCHEN");
 if(!food && order.items?.length){
  return order.items.every(item=>drinkServiceStatus(order,item)==="Served") ? "Served" : "Not served";
 }
 const kitchenStage=food?.productionStage??order.stage;
 if(kitchenStage==="COLLECTED")return "Collected";
 if(kitchenStage==="READY"||(!food&&order.status==="READY"))return "Ready";
 if(kitchenStage==="PREPARING")return "Preparing";
 if(order.status==="SENT_TO_KITCHEN"&&["NEW","ACCEPTED"].includes(kitchenStage))return "Pending";
 return order.status==="SENT_TO_KITCHEN"?"Preparing":"Open";
}
export function productionServiceLabel(order:Pick<Summary,"stage">&Partial<Pick<Summary,"status">>){
 if(order.status==="CANCELLED"||order.status==="VOIDED")return "Cancelled";
 if(order.stage==="COLLECTED")return "Collected from Kitchen — ready to serve";
 if(order.stage==="READY"||order.status==="READY")return "Ready in Kitchen — awaiting collection";
 if(order.stage==="PREPARING")return "Kitchen preparing";
 if(["NEW","ACCEPTED"].includes(order.stage))return "Waiting for Kitchen";
 return "Production not required";
}
export const canRecordService=(order:Pick<Summary,"stage"|"status"|"served">&Partial<Pick<RedesignOrder,"items"|"history">>)=>{
 if(order.served||["DRAFT","CANCELLED","VOIDED"].includes(order.status))return false;
 if(!order.items?.length||!order.history)return order.stage==="COLLECTED";
 const kitchenReady=!order.items.some(item=>item.destination==="KITCHEN")||
  order.history.some(event=>event.action==="KITCHEN_STAGE"&&event.description==="COLLECTED");
 const drinksReady=!order.items.some(item=>item.destination!=="KITCHEN")||order.history.some(event=>event.action==="DRINK_READY");
 return kitchenReady&&drinksReady;
};
export function matchesOrderFilter(order:Summary,filter:OrderFilter){
 const status=orderViewStatus(order);
 if(status==="Cancelled")return false;
 if(filter==="All Orders")return true;
 if(filter==="Uncompleted")return status!=="Completed";
 if(filter==="Unpaid"||filter==="Part Paid"||filter==="Paid")return order.paymentStatus===filter;
 return status===filter;
}
export const orderDate=(value:string)=>new Date(value).toLocaleDateString("en-GB",{day:"2-digit",month:"2-digit",year:"numeric",timeZone:"Africa/Lagos"});
export const orderDateKey=(value:string)=>new Intl.DateTimeFormat("en-CA",{year:"numeric",month:"2-digit",day:"2-digit",timeZone:"Africa/Lagos"}).format(new Date(value));
export function posOrderVisibility(propertyId:string,point:string,createdHere:string[]){return{outlet:{propertyId},OR:[{id:{in:createdHere}},{intendedPaymentPoint:["INDOOR_BAR","LOUNGE"].includes(point)?{in:["INDOOR_BAR","LOUNGE"]}:point}]}}
