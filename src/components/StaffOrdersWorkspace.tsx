"use client";
import { GuestOrderQueue, RoomOrderGuest } from "@/components/GuestOrderQueue";
import { StaffPaymentsPage } from "@/components/StaffPaymentsPage";
import type { RemainingData } from "@/lib/staff-remaining";
import { OrderServiceConfirmation } from "@/components/OrderServiceConfirmation";
import { useEffect, useRef, useState, type TouchEvent } from "react";
import { isBarService, serviceLocationLabel } from "@/lib/service-location-label";
import { Search,X } from "lucide-react";
import type { RedesignOrder } from "@/lib/staff-redesign";
import { Badge,Empty,Metric,OrderDetail,Panel,money,time,useLiveStaff } from "@/components/StaffRedesignUI";
import { drinkServiceStatus,matchesOrderFilter,orderDate,orderDateKey,orderFilters,orderViewStatus,type OrderFilter } from "@/lib/staff-order-view";
import "@/app/staff/orders-register.css";

const pageSize = 5;

export function StaffOrdersWorkspace({orders,checkout,canForwardGuestOrders=false}:{orders:RedesignOrder[];checkout?:RemainingData;canForwardGuestOrders?:boolean}){
 useLiveStaff();const[tab,setTab]=useState<OrderFilter>("All Orders");const[query,setQuery]=useState("");const[staff,setStaff]=useState("");const[location,setLocation]=useState("");const[from,setFrom]=useState("");const[to,setTo]=useState("");const[selected,setSelected]=useState<string|null>(null);
 const [page, setPage] = useState(0);
 const touchStart = useRef<{ x: number; y: number } | null>(null);
 const currentOrders=orders.filter(order=>orderViewStatus(order)!=="Cancelled");
 const employees=[...new Map(currentOrders.map(o=>[o.staffId??o.staff,{key:o.staffId??o.staff,name:o.staff,id:o.staffId}])).values()];
 const base=currentOrders.filter(o=>(!staff||(o.staffId??o.staff)===staff)&&(!location||(location==="BAR"?isBarService(o.outletType):o.outletType===location))&&(!from||orderDateKey(o.createdAt)>=from)&&(!to||orderDateKey(o.createdAt)<=to)&&`${o.reference} ${o.staff} ${o.staffId??""} ${o.location} ${o.items.map(i=>i.name).join(" ")}`.toLowerCase().includes(query.trim().toLowerCase()));
 const visible=base.filter(o=>matchesOrderFilter(o,tab));
 const chosen=currentOrders.find(o=>o.id===selected);
 const detailsRef = useRef<HTMLDialogElement>(null);
 const hasDetails = Boolean(chosen);
 useEffect(() => {
  const dialog = detailsRef.current;
  if (!dialog) return;
  if (hasDetails && !dialog.open) dialog.showModal();
  else if (!hasDetails && dialog.open) dialog.close();
 }, [hasDetails]);
 const pageCount = Math.ceil(visible.length / pageSize);
 const activePage = Math.min(page, Math.max(0, pageCount - 1));
 const first = activePage * pageSize;
 const pageOrders = visible.slice(first, first + pageSize);
 function turn(step: number) {
  setPage(Math.min(Math.max(0, pageCount - 1), Math.max(0, activePage + step)));
  setSelected(null);
 }
 function startSwipe(event: TouchEvent) {
  const touch = event.touches[0];
  touchStart.current = event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : null;
 }
 function endSwipe(event: TouchEvent) {
  const start = touchStart.current;
  touchStart.current = null;
  const end = event.changedTouches[0];
  if (!start || !end) return;
  const dx = end.clientX - start.x;
  const dy = end.clientY - start.y;
  if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
   const step = dx < 0 ? 1 : -1;
   if (activePage + step >= 0 && activePage + step < pageCount) turn(step);
  }
 }
 function items(o:RedesignOrder){return <>{o.items.slice(0,2).map(i=><span key={i.id}>{i.quantity} × {i.name}</span>)}{o.items.length>2&&<small>+ {o.items.length-2} more items</small>}</>}
 const badgeTone=(o:RedesignOrder)=>({Completed:"green",Ready:"green",Collected:"purple",Preparing:"blue",Pending:"orange",Cancelled:"red",Served:"purple"} as Record<string,string>)[orderViewStatus(o)]??"gold";
 function statusBadges(order: RedesignOrder) {
  const status = orderViewStatus(order);
  const drinks = order.items.filter(item=>item.destination!=="KITCHEN");
  const mixed = drinks.length > 0 && drinks.length < order.items.length;
  const hasActiveFoodStage = mixed && ["Pending","Preparing","Ready","Collected","Open"].includes(status) && !order.awaitingForward;
  const drinksServed = drinks.every(item=>drinkServiceStatus(order,item)==="Served");
  return <span className="orders-service-badges">
   <Badge tone={badgeTone(order)}>{hasActiveFoodStage ? `Food: ${status.toLowerCase()}` : status}</Badge>
   {hasActiveFoodStage && <Badge tone={drinksServed ? "green" : "gold"}>Drinks: {drinksServed ? "served" : "not served"}</Badge>}
  </span>;
 }
 return <section className="orders-register"><div className="r7-page-heading"><h2>Orders</h2><p>Track orders across staff at this POS, including pending, uncompleted and completed orders.</p></div>{canForwardGuestOrders&&<GuestOrderQueue orders={orders.filter(order=>order.awaitingForward)}/>}<div className="r7-tabs orders-status-tabs" aria-label="Order status filters">{orderFilters.map(filter=><button key={filter} className={tab===filter?"active":""} aria-pressed={tab===filter} onClick={()=>{setTab(filter);setPage(0);setSelected(null)}}>{filter}<small>{base.filter(o=>matchesOrderFilter(o,filter)).length}</small></button>)}</div><div className="orders-filter-grid"><label className="orders-search"><Search size={16}/><input value={query} onChange={e=>{setQuery(e.target.value);setPage(0);setSelected(null)}} placeholder="Search order, staff, item or location…" aria-label="Search orders"/></label><label>Staff Member<select aria-label="Staff member" value={staff} onChange={e=>{setStaff(e.target.value);setPage(0);setSelected(null)}}><option value="">All Staff</option>{employees.map(e=><option key={e.key} value={e.key}>{e.name}{e.id?` (${e.id})`:""}</option>)}</select></label><label>Service Location<select value={location} onChange={e=>{setLocation(e.target.value);setPage(0);setSelected(null)}}><option value="">All Locations</option><option value="HOTEL">Reception / Rooms</option><option value="BAR">Bar Services</option></select></label><label>From Date<input type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(0);setSelected(null)}}/></label><label>To Date<input type="date" value={to} min={from||undefined} onChange={e=>{setTo(e.target.value);setPage(0);setSelected(null)}}/></label></div><Panel title={`Orders (${visible.length})`} action={<small>Latest {currentOrders.length} accessible records · Date/time: Africa/Lagos</small>}><div className="r7-table-wrap orders-desktop"><table className="orders-records-table"><thead><tr>{["Order No.","Staff Name","Orders Made / Items","Location","Date","Time","Total","Order Status","Payment","Details"].map(h=><th scope="col" key={h}>{h}</th>)}</tr></thead><tbody>{pageOrders.map(o=><tr key={o.id} className={chosen?.id===o.id?"selected":""}><td><button onClick={()=>setSelected(o.id)}>{o.reference}</button></td><td><b>{o.staff}</b><small>{o.staffId??"Staff ID not recorded"}</small></td><td className="orders-items-cell">{items(o)}</td><td>{serviceLocationLabel(o.location)}<small>{serviceLocationLabel(o.outlet)}</small></td><td className="orders-date">{orderDate(o.createdAt)}</td><td className="orders-time">{time(o.createdAt)}</td><td>{money(o.totalMinor)}</td><td>{statusBadges(o)}</td><td><Badge tone={o.paymentStatus==="Paid"?"green":o.paymentStatus==="Part Paid"?"gold":"red"}>{o.paymentStatus}</Badge></td><td><button onClick={()=>setSelected(o.id)} aria-label={`View ${o.reference}`}>View ›</button></td></tr>)}</tbody></table></div><div className="orders-mobile" onTouchStart={startSwipe} onTouchEnd={endSwipe} onTouchCancel={()=>{touchStart.current=null}}>{pageOrders.map(o=><article key={o.id} className={chosen?.id===o.id?"selected":""}><header><b>{o.reference}</b>{statusBadges(o)}</header><p className="orders-staff-name">{o.staff}<small>{o.staffId??"Staff ID not recorded"}</small></p><div className="orders-items-cell">{items(o)}</div><dl><dt>Location</dt><dd>{serviceLocationLabel(o.location)}<small>{serviceLocationLabel(o.outlet)}</small></dd><dt>Date</dt><dd>{orderDate(o.createdAt)}</dd><dt>Time</dt><dd>{time(o.createdAt)}</dd></dl><footer><strong>{money(o.totalMinor)}</strong><Badge tone={o.paymentStatus==="Paid"?"green":o.paymentStatus==="Part Paid"?"gold":"red"}>{o.paymentStatus}</Badge><button onClick={()=>setSelected(o.id)}>View Details</button></footer></article>)}</div>{visible.length>0&&<nav className="orders-pagination" aria-label="Order pages" onTouchStart={startSwipe} onTouchEnd={endSwipe} onTouchCancel={()=>{touchStart.current=null}}>
  <button type="button" onClick={()=>turn(-1)} disabled={activePage===0}>Previous</button>
  <span role="status">{first+1}–{first+pageOrders.length} of {visible.length}</span>
  <button type="button" onClick={()=>turn(1)} disabled={activePage+1>=pageCount}>Next</button>
 </nav>}{!visible.length&&<Empty title="No orders to display" detail={currentOrders.length?"No orders match these status, staff and date filters.":"Orders from staff using this POS, or routed to it, will appear here."}/>}</Panel><div className="r7-metrics four"><Metric label="Recorded Orders" value={base.length}/><Metric label="Uncompleted" value={base.filter(o=>matchesOrderFilter(o,"Uncompleted")).length} tone="orange" icon="clock"/><Metric label="Pending" value={base.filter(o=>matchesOrderFilter(o,"Pending")).length} tone="blue" icon="orders"/><Metric label="Completed" value={base.filter(o=>matchesOrderFilter(o,"Completed")).length} tone="green" icon="check"/></div><dialog ref={detailsRef} className="orders-selected-detail" aria-labelledby="staff-order-details-title"
   onCancel={event=>{event.preventDefault();setSelected(null)}} onClose={()=>setSelected(null)}>
   {chosen&&<><header><h2 id="staff-order-details-title">Order Details — {chosen.reference}</h2>
    <button type="button" onClick={()=>setSelected(null)} aria-label="Close order details"><X size={17}/></button>
   </header><div className="orders-detail-body">
    {chosen.guestContact&&<RoomOrderGuest contact={chosen.guestContact}/>}
    {chosen.awaitingForward&&<p>Waiting for Reception to forward this room order.</p>}
    <OrderServiceConfirmation key={`service-${chosen.id}`} order={chosen}/>
    {!chosen.awaitingForward && !chosen.cancelRequested && !["DRAFT","VOIDED","CANCELLED"].includes(chosen.status) && checkout &&
     <StaffPaymentsPage key={`payment-${chosen.id}`} data={checkout} orderId={chosen.id} inline/>}
    <OrderDetail order={chosen} readOnly hideItems/>
   </div></>}
  </dialog></section>;
}
