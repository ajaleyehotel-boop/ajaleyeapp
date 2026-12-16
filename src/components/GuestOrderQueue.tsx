"use client";

import {useState} from "react";
import {useRouter} from "next/navigation";
import {OrderAlertSound} from "@/components/OrderAlertSound";
import {StaffServiceVerification} from "@/components/StaffServiceVerification";
import {money} from "@/components/StaffRedesignUI";
import type {RedesignOrder} from "@/lib/staff-redesign";

const orderTime = new Intl.DateTimeFormat("en-NG", {
 day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone:"Africa/Lagos",
});

export function RoomOrderGuest({contact}:{contact:NonNullable<RedesignOrder["guestContact"]>}){
 return <dl className="guest-order-facts">
  <div><dt>Guest</dt><dd>{contact.name}</dd></div>
  <div><dt>Phone</dt><dd>{contact.phone?<a href={`tel:${contact.phone.replace(/[^+\d]/g,"")}`}>{contact.phone}</a>:"No phone recorded"}</dd></div>
  <div><dt>Stay reference</dt><dd>{contact.stayReference}</dd></div>
 </dl>;
}

export function GuestOrderQueue({orders}:{orders:RedesignOrder[]}){
 const router=useRouter();
 const[selected,setSelected]=useState<string|null>(null);
 const[forwarded,setForwarded]=useState<string[]>([]);
 const[busy,setBusy]=useState(false);
 const[message,setMessage]=useState("");
 const waiting=orders.filter(order=>!forwarded.includes(order.id));
 const active=waiting.find(order=>order.id===selected);

 async function forward(order:RedesignOrder,proof:{token:string;deviceId:string}){
  setBusy(true);
  setMessage("");
  try{
   const response=await fetch("/api/staff/guest-orders",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({orderId:order.id,verificationToken:proof.token,deviceId:proof.deviceId}),
   });
   const result=await response.json();
   if(!response.ok)throw Error(result.error||"Could not forward the order.");
   setForwarded(previous=>[...previous,order.id]);
   setSelected(null);
   setMessage(`${order.reference} forwarded.`);
   router.refresh();
  }catch(error){
   setMessage(error instanceof Error?error.message:"Could not forward the order.");
   router.refresh();
  }finally{setBusy(false)}
 }

 return <section id="room-order-queue" className="r7-panel guest-order-queue" aria-label="Pending room orders">
  <header><h2>Pending room orders</h2><OrderAlertSound pending={waiting.length} label="awaiting Reception"/></header>
  {!waiting.length&&<p className="guest-order-empty">No room orders waiting for Reception.</p>}
  {waiting.map(order=>{
   const hasFood=order.items.some(item=>item.destination==="KITCHEN");
   const hasDrinks=order.items.some(item=>item.destination!=="KITCHEN");
   return <article key={order.id} className="guest-order-request">
    <div className="guest-order-heading">
     <h3>{order.location}</h3>
     <time dateTime={order.createdAt}>{orderTime.format(new Date(order.createdAt))} WAT</time>
    </div>
    <p className="guest-order-reference">Order {order.reference}</p>
    {order.guestContact&&<RoomOrderGuest contact={order.guestContact}/>}
    <ul>{order.items.map(item=><li key={item.id}><span>{item.quantity} × {item.name}</span><strong>{money(item.totalMinor)}</strong></li>)}</ul>
    {order.notes&&<p><strong>Guest request</strong> {order.notes}</p>}
    <p className="guest-order-total"><strong>Total</strong> <strong>{money(order.totalMinor)}</strong></p>
    <button type="button" className="r7-gold" disabled={busy} onClick={()=>{setSelected(order.id);setMessage("")}}>
     {hasFood?(hasDrinks?"Send to Kitchen & Bar":"Send to Kitchen"):"Send to Bar"}
    </button>
    {active?.id===order.id&&(busy?<p role="status">Sending…</p>:<StaffServiceVerification purpose="RECEPTION" submitLabel="Verify and send" onVerified={proof=>void forward(order,proof)}/>)}
   </article>;
  })}
  {message&&<p role="status">{message}</p>}
 </section>;
}
