"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { StaffServiceVerification } from "@/components/StaffServiceVerification";
import { operation } from "@/components/StaffRedesignUI";
import type { RedesignOrder } from "@/lib/staff-redesign";
import {canRecordService,drinkServiceStatus,productionServiceLabel} from "@/lib/staff-order-view";
export function OrderServiceConfirmation({order}:{order:RedesignOrder}){
 const router=useRouter();const[open,setOpen]=useState<"SERVE"|"DRINK_READY"|"ACCEPT_DRINKS"|null>(null);const[message,setMessage]=useState("");const[busy,setBusy]=useState(false);
 const drinksOnly=order.items.length>0&&order.items.every(item=>item.destination!=="KITCHEN");
 const food = order.items.find(item=>item.destination==="KITCHEN");
 const serviceAllowed=!drinksOnly&&canRecordService(order);
 const finishPaidDrinks=drinksOnly&&order.served&&order.paymentStatus==="Paid"&&
   !["DRAFT","CANCELLED","VOIDED","COMPLETED"].includes(order.status);
 const roomService=order.device==="guest-room-service";
 const active=!order.served&&!["DRAFT","CANCELLED","VOIDED"].includes(order.status);
 const drinksPending=active&&order.items.some(item=>item.destination!=="KITCHEN")&&(drinksOnly||!order.history.some(event=>event.action==="DRINK_READY"));
 const selectAction=(action: "SERVE"|"DRINK_READY"|"ACCEPT_DRINKS")=>{setOpen(open===action?null:action);setMessage("");};
 return <div className="order-service-confirmation">
   <p role="status"><strong>Service</strong> {order.served ? (roomService ? "Delivered" : "Served")
     : serviceAllowed ? (roomService ? "Ready for room delivery" : "Ready to serve")
     : drinksOnly ? (order.items.every(item=>drinkServiceStatus(order,item)==="Served") ? "Drinks served" : "Drinks not served")
     : productionServiceLabel(food ? { stage: food.productionStage, status: "" } : order)}</p>
   {roomService && drinksPending && order.items.some(item => item.destination !== "KITCHEN" && item.productionStage === "NEW") &&
    <button type="button" disabled={busy} onClick={()=>selectAction("ACCEPT_DRINKS")}>Accept Drinks Order</button>}
   {(drinksPending||finishPaidDrinks)&&<button type="button" className={drinksOnly?"r7-gold":undefined} disabled={busy}
     onClick={()=>selectAction("DRINK_READY")}>{finishPaidDrinks?"Complete Paid Order":drinksOnly&&order.paymentStatus==="Paid"?"Confirm Drinks Served & Complete":"Confirm Drinks Served"}</button>}
   {serviceAllowed&&<button type="button" className="r7-gold" disabled={busy} onClick={()=>selectAction("SERVE")}>{order.paymentStatus==="Paid"?"Mark Served & Complete Order":"Mark Served"}</button>}
   {open&&<StaffServiceVerification key={open} purpose="ORDER" submitLabel={"Verify and confirm service"} onVerified={async proof=>{
     setBusy(true);
     setMessage("");
     try {
       const result=await operation({action:open,orderId:order.id,verificationToken:proof.token,deviceId:proof.deviceId});
       setOpen(null);
       setMessage(open==="ACCEPT_DRINKS"?"Drinks order accepted.":result.orderCompleted?"Order completed.":open==="DRINK_READY"?(drinksOnly?"Drinks served. Record payment to complete the order.":"Drinks served."):"Service recorded. Record payment to complete the order.");
       router.refresh();
     } catch(e) {
       setMessage(e instanceof Error?e.message:"Service could not be recorded.");
     } finally {
       setBusy(false);
     }
   }}/>}
   {message&&<p role="status">{message}</p>}
 </div>;
}
