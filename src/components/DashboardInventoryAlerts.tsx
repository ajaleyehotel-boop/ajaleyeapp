"use client";

import Link from "next/link";
import {useRef,useState,type TouchEvent} from "react";
import {AlertTriangle,Boxes,ChevronLeft,ChevronRight} from "lucide-react";
import type {DashboardData} from "@/lib/dashboard";

const pageSize=5;

export function DashboardInventoryAlerts({alerts}:{alerts:DashboardData["inventoryAlerts"]}){
 const[page,setPage]=useState(0);
 const touchStart=useRef<{x:number;y:number}|null>(null);
 const lastPage=Math.max(0,Math.ceil(alerts.length/pageSize)-1);
 const currentPage=Math.min(page,lastPage);
 const first=currentPage*pageSize;
 const visible=alerts.slice(first,first+pageSize);

 function turn(direction:number){
  setPage(Math.max(0,Math.min(lastPage,currentPage+direction)));
 }

 function swipe(event:TouchEvent){
  const start=touchStart.current;
  const end=event.changedTouches[0];
  touchStart.current=null;
  if(!start||!end)return;
  const dx=end.clientX-start.x;
  if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(end.clientY-start.y)*1.4)turn(dx<0?1:-1);
 }

 return <article className="workspace-card inventory-alerts">
  <div className="card-title"><h3>Inventory Alerts</h3></div>
  {visible.length?<div className="inventory-alert-page"
   onTouchStart={event=>{
    const touch=event.touches[0];
    touchStart.current=event.touches.length===1&&touch?{x:touch.clientX,y:touch.clientY}:null;
   }} onTouchCancel={()=>{touchStart.current=null}} onTouchEnd={swipe}>
   {visible.map(alert=><Link className="alert-line" href="/owner/inventory" key={alert.id}>
    <span><Boxes aria-hidden="true"/></span>
    <div><b>{alert.name}</b><small>{alert.status.replaceAll("_"," ")} · {alert.quantity} {alert.unit} / reorder {alert.reorderLevel} · {alert.outlet}</small></div>
    <AlertTriangle aria-hidden="true"/>
   </Link>)}
  </div>:<div className="empty-state">No low-stock or out-of-stock items.</div>}
  {lastPage>0&&<nav className="inventory-alert-pagination" aria-label="Inventory alert pages">
   <button type="button" aria-label="Previous inventory alerts" title="Previous" disabled={currentPage===0} onClick={()=>turn(-1)}><ChevronLeft aria-hidden="true"/></button>
   <span role="status">{first+1}–{first+visible.length} of {alerts.length}</span>
   <button type="button" aria-label="Next inventory alerts" title="Next" disabled={currentPage===lastPage} onClick={()=>turn(1)}><ChevronRight aria-hidden="true"/></button>
  </nav>}
 </article>;
}
