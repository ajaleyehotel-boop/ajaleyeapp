"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { StaffServiceVerification } from "@/components/StaffServiceVerification";
import { operation } from "@/components/StaffRedesignUI";
import type { RedesignOrder } from "@/lib/staff-redesign";
import {canRecordService,productionServiceLabel} from "@/lib/staff-order-view";
export function OrderServiceConfirmation({order}:{order:RedesignOrder}){
 const router=useRouter();const[open,setOpen]=useState(false);const[message,setMessage]=useState("");const[busy,setBusy]=useState(false);
 const serviceAllowed=canRecordService(order);
 return <div className="order-service-confirmation"><p role="status"><strong>Kitchen:</strong> {productionServiceLabel(order)}</p><button disabled={busy||!serviceAllowed} title={!serviceAllowed&&!order.served?"Kitchen must mark the order collected before service can be recorded.":undefined} onClick={()=>{setOpen(!open);setMessage("")}}>Mark Served — Verify Original Staff</button>{!serviceAllowed&&!order.served&&!['COMPLETED','CANCELLED','VOIDED'].includes(order.status)&&<p>Waiting for Kitchen collection. This order will update automatically when Kitchen records it.</p>}{open&&<StaffServiceVerification purpose="ORDER" onVerified={async proof=>{setBusy(true);setMessage("");try{await operation({action:"SERVE",orderId:order.id,verificationToken:proof.token,deviceId:proof.deviceId});setOpen(false);setMessage("Service recorded. The order completes automatically when fully paid.");router.refresh()}catch(e){setMessage(e instanceof Error?e.message:"Service could not be recorded.")}finally{setBusy(false)}}}/>}{message&&<p role="status">{message}</p>}<p>Record payment in POS & Payments using the original ordering staff credentials.</p></div>;
}
