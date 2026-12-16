"use client";
import { serviceLocationLabel } from "@/lib/service-location-label";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight,Check,ChefHat,ClipboardList,Clock3,CreditCard,Hourglass,MapPin,MessageCircle,Plus,Search,UserRound } from "lucide-react";
import type { RedesignOrder } from "@/lib/staff-redesign";
import {productionServiceLabel} from "@/lib/staff-order-view";

export const money=(n:number)=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(n/100);
export const time=(s:string)=>new Date(s).toLocaleTimeString("en-NG",{hour:"2-digit",minute:"2-digit",timeZone:"Africa/Lagos"});
export const imageFor=(name:string)=>{const n=name.toLowerCase();for(const[key,file]of[["jollof","jollof-rice"],["fried rice","fried-rice"],["chicken","grilled-chicken"],["fish","grilled-fish"],["chapman","chapman"],["water","bottled-water"],["pepper soup","pepper-soup"]])if(n.includes(key))return `/ajaleye/menu/${file}.webp`;return null};
export function Empty({title="No records yet",detail="New records will appear here."}:{title?:string;detail?:string}){return <div className="r7-empty"><ClipboardList/><h3>{title}</h3><p>{detail}</p></div>}
export function Panel({title,children,action}:{title:string;children:React.ReactNode;action?:React.ReactNode}){return <section className="r7-panel"><header><h2>{title}</h2>{action}</header>{children}</section>}
export function Badge({children,tone="gold"}:{children:React.ReactNode;tone?:string}){return <span className={`r7-badge ${tone}`}>{children}</span>}
export function Metric({label,value,detail,icon="orders",tone="gold"}:{label:string;value:string|number;detail?:string;icon?:string;tone?:string}){return <div className={`r7-metric ${tone}`}><span><img src={`/ajaleye/icons/${icon}.svg`} alt=""/></span><div><small>{label}</small><strong>{value}</strong>{detail&&<p>{detail}</p>}</div></div>}
export function statusOf(o:RedesignOrder){return o.cancelRequested?"Cancellation Requested":o.status==="CANCELLED"||o.status==="VOIDED"?"Cancelled":o.status==="COMPLETED"?"Completed":o.served?"Served":["READY","COLLECTED"].includes(o.stage)||o.status==="READY"?"Ready":o.status==="SENT_TO_KITCHEN"||o.stage==="PREPARING"?"Preparing":"Open"}
export async function operation(body:Record<string,unknown>){const response=await fetch("/api/staff/operations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({eventId:crypto.randomUUID(),...body})});const data=await response.json();if(!response.ok)throw Error(data.error);return data}
// Existing pages call this hook; the staff shell now owns one cursor poller.
export function useLiveStaff(){}
export function OrderActions({order,service=false}:{order:RedesignOrder;service?:boolean}){const router=useRouter();const[message,setMessage]=useState("");const[busy,setBusy]=useState(false);const[action,setAction]=useState("");const[text,setText]=useState("");async function send(value:string){setBusy(true);setMessage("");try{await operation({action:value,orderId:order.id,text});setMessage("Recorded successfully.");setAction("");setText("");router.refresh()}catch(e){setMessage(e instanceof Error?e.message:"Unable to save")}finally{setBusy(false)}}return <><div className="r7-action-grid">{(service?[["DRINK_READY","Confirm Drinks Served"],["SERVE","Mark Served"],["HANDOVER","Request Handover"],["CANCEL","Request Cancellation"],["NOTE","Add Note"]]:[["NOTE","Add Note"],["SERVE","Mark Served"],["CANCEL","Request Cancellation"],["CORRECTION","Request Correction"]]).map(([id,label])=><button key={id} disabled={busy||["Completed","Cancelled"].includes(statusOf(order))} onClick={()=>["SERVE","DRINK_READY"].includes(id)?void send(id):setAction(id)}>{label}</button>)}</div>{action&&<form className="r7-inline-form" onSubmit={e=>{e.preventDefault();void send(action)}}><label>{action.replaceAll("_"," ")}<textarea required value={text} onChange={e=>setText(e.target.value)} maxLength={500}/></label><button className="r7-gold" disabled={busy}>Submit for {action==="NOTE"?"record":"review"}</button><button type="button" onClick={()=>setAction("")}>Cancel</button></form>}{message&&<p role="status" className="r7-notice">{message}</p>}</>}
export function OrderDetail({order,service=false,readOnly=false}:{order:RedesignOrder;service?:boolean;readOnly?:boolean}){return <><Panel title={`${service?"Selected Tab — ":""}${order.reference}`} action={<Badge tone={order.paymentStatus==="Paid"?"green":"red"}>{order.paymentStatus}</Badge>}><p className="r7-order-meta"><MapPin size={15}/>{serviceLocationLabel(order.location)} · Original order: {order.staff} · {time(order.createdAt)}</p><div className="r7-table-wrap"><table className="r7-order-lines" aria-label="Order items" role="table">
  <thead role="rowgroup"><tr role="row">{["Item", "Production / Status", "Qty", "Unit price", "Subtotal"].map(label =>
    <th key={label} scope="col" role="columnheader">{label}</th>
  )}</tr></thead>
  <tbody role="rowgroup">{order.items.map(item=><tr key={item.id} role="row">
    <td className="r7-order-line-name" role="cell"><div className="r7-item">{imageFor(item.name)&&<img src={imageFor(item.name)!} alt=""/>}<span>{item.name}</span></div></td>
    <td className="r7-order-line-status" role="cell"><Badge tone={item.destination==="KITCHEN"?"green":"purple"}>{serviceLocationLabel(item.destination)}</Badge><small>{item.destination==="KITCHEN"?`${item.prepared} of ${item.quantity} prepared · ${productionServiceLabel({...order,stage:item.productionStage})}`:order.served||order.history.some(event=>event.action==="DRINK_READY")&&order.items.some(line=>line.destination==="KITCHEN")?"Served":"Awaiting service"}</small></td>
    <td className="r7-order-line-amount" role="cell"><span aria-hidden="true">Qty</span>{item.quantity}</td>
    <td className="r7-order-line-amount" role="cell"><span aria-hidden="true">Unit price</span>{money(item.unitPriceMinor)}</td>
    <td className="r7-order-line-amount" role="cell"><span aria-hidden="true">Subtotal</span>{money(item.totalMinor)}</td>
  </tr>)}</tbody>
</table></div><p className="r7-total">Running Total <strong>{money(order.totalMinor)}</strong></p></Panel><div className="r7-two"><Panel title="Order information"><dl className="r7-facts r7-order-facts"><dt>Original staff</dt><dd>{order.staff} ({order.staffId})</dd><dt>Source device</dt><dd>{order.device??"Not recorded"}</dd><dt>Outstanding</dt><dd>{money(Math.max(0,order.totalMinor-order.paidMinor))}</dd><dt>Cashier</dt><dd>{order.payments.at(-1)?.staff??"No collection recorded"}</dd></dl></Panel><Panel title="Actions">{readOnly?<p>Use the verified service controls above to update this order.</p>:<OrderActions order={order} service={service}/>}</Panel></div><Panel title="Order Audit & Notes">{order.history.length?<div className="r7-table-wrap"><table className="r7-audit-table" aria-label="Order audit history">
 <thead><tr><th scope="col">Time</th><th scope="col">Activity</th><th scope="col">Staff member</th></tr></thead>
 <tbody>{order.history.map(event=><tr key={event.id}>
  <td><time dateTime={event.at}>{time(event.at)}</time></td>
  <td>{event.action==="CREATE_ORDER"
   ? event.description.replace(/ created at ([A-Z_]+)(?= by )/, (_, location: string)=>` created at ${serviceLocationLabel(location)}`)
   : event.action==="KITCHEN_STAGE"
    ? event.description.replace(/^[A-Z]+$/, stage=>stage[0]+stage.slice(1).toLowerCase())
    : event.description}</td>
  <td>{event.staff}</td>
 </tr>)}</tbody>
 </table></div>:<Empty title="No recorded events" detail="Audit events appear here as the order progresses."/>}</Panel></>}
export { StaffHomeDashboard as StaffHomeRedesign } from "@/components/StaffHomeDashboard";

export { StaffOrdersWorkspace as StaffOrdersRedesign } from "@/components/StaffOrdersWorkspace";

