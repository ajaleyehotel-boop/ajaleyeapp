"use client";
import Link from "next/link";
import { useEffect,useState } from "react";
import { acknowledgePending,pendingOrders,stationOrderBody } from "@/lib/staff-outbox";
export function StaffPendingSync({staffId}:{staffId:string}){
 const[count,setCount]=useState(0);const[message,setMessage]=useState("");
 useEffect(()=>{let running=false;let active=true;
  async function sync(){if(running)return;running=true;try{const records=await pendingOrders(staffId);if(active)setCount(records.length);if(!navigator.onLine)return;for(const record of records){try{const response=await fetch("/api/staff/orders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(stationOrderBody(record.body))});const result=await response.json();if(!response.ok){if(active)setMessage(result.error??"A pending order needs attention.");break}await acknowledgePending(record.id);if(active){setCount(n=>Math.max(0,n-1));setMessage("")}window.dispatchEvent(new Event("ajaleye-outbox-updated"))}catch{break}}}catch{if(active)setMessage("Local storage is unavailable.")}finally{running=false}}
  void sync();const timer=setInterval(()=>void sync(),15000);const trigger=()=>void sync();window.addEventListener("online",trigger);window.addEventListener("ajaleye-connectivity-restored",trigger);window.addEventListener("ajaleye-outbox-updated",trigger);return()=>{active=false;clearInterval(timer);window.removeEventListener("online",trigger);window.removeEventListener("ajaleye-connectivity-restored",trigger);window.removeEventListener("ajaleye-outbox-updated",trigger)}
 },[staffId]);
 return count>0?<Link className="r7-notice" href="/staff/orders/new#sync">Sync Required — {count} saved record{count===1?"":"s"}. {message||"Records will synchronize automatically when connected."} View pending records →</Link>:null;
}
