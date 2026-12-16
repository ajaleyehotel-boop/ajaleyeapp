import Link from "next/link";
import { auth } from "../../../../../auth";
import { getManagerDashboardData } from "@/lib/manager-dashboard";
import { AlertTriangle,ArrowRight,BedDouble,CalendarDays,ChefHat,ClipboardCheck,Clock3,Landmark,Sparkles,Users,Utensils } from "lucide-react";

const shortTime=(value:string)=>new Intl.DateTimeFormat("en-NG",{hour:"2-digit",minute:"2-digit",hour12:false,timeZone:"Africa/Lagos"}).format(new Date(value));
const fullDate=new Intl.DateTimeFormat("en-NG",{weekday:"long",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false,timeZone:"Africa/Lagos"}).format(new Date());

export default async function ManagerDashboard(){
  const session=await auth("manager");
  const userId=(session?.user as {id?:string}|undefined)?.id??"";
  const d=await getManagerDashboardData(userId);
  const firstName=d.managerName.split(" ")[0];
  const occupancy=d.totalRooms?Math.round(d.occupiedRooms/d.totalRooms*100):0;
  const roomSegments=[d.rooms.occupied,d.rooms.available,d.rooms.reserved,d.rooms.cleaning,d.rooms.outOfService];
  const attention=[
    ...d.exceptions.map(x=>({id:x.id,reference:x.reference,detail:x.issue,owner:x.outlet,href:"/manager/clarifications",action:"Review",urgent:true})),
    ...d.inventoryAlerts.map(x=>({id:x.id,reference:x.status.replaceAll("_"," "),detail:`${x.name} · ${x.quantity} ${x.unit} remaining`,owner:x.outlet,href:"/manager/inventory",action:"View",urgent:true})),
    ...(d.laundry.overdue?[{id:"laundry",reference:"Laundry",detail:`${d.laundry.overdue} overdue item${d.laundry.overdue===1?"":"s"}`,owner:"Laundry",href:"/manager/laundry",action:"View",urgent:false}]:[]),
  ].slice(0,4);
  return <main className="manager-ops-dashboard">
    <section className="ops-dashboard-heading">
      <div><h1>Operations Dashboard</h1><h2>Good afternoon, {firstName}.</h2><p>Entire Property&nbsp; · &nbsp;Afternoon operations.</p></div>
      <div className="ops-heading-date"><CalendarDays/><span>{fullDate}</span><b>Live Data</b></div>
    </section>
    {!d.connected&&<div className="data-state">Operational data is currently unavailable.</div>}
    <section className="ops-kpi-grid">
      <Kpi Icon={BedDouble} label="Occupancy" value={`${occupancy}%`} detail={`${d.occupiedRooms} of ${d.totalRooms} rooms`} progress={occupancy}/>
      <Kpi Icon={Users} label="Active Staff Accounts" value={d.activeStaff}/>
      <Kpi Icon={ClipboardCheck} label="Active Orders" value={d.openOrders}/>
      <Kpi Icon={ChefHat} label="Kitchen" value={d.pendingKitchen}/>
      <Kpi Icon={Utensils} label="Ready for Service" value={d.readyOrders}/>
      <Kpi Icon={AlertTriangle} label="Exceptions" value={d.attentionCount}/>
    </section>
    <section className="ops-dashboard-grid">
      <article className="ops-panel ops-attention"><PanelTitle Icon={AlertTriangle} title="Attention Queue" subtitle="Prioritised items requiring your action."/>
        <div className="ops-panel-body">{attention.length ? attention.map(item => (
          <div className="attention-row" key={item.id}>
            <i aria-hidden="true" className={item.urgent ? "urgent" : ""}/>
            <div className="attention-detail">
              <span>{item.detail}</span>
              <small><strong>{item.reference}</strong><span>{item.owner}</span></small>
            </div>
            <Link href={item.href} aria-label={`${item.action}: ${item.detail}`}>{item.action}</Link>
          </div>
        )) : <p className="ops-empty">No unresolved operational exceptions.</p>}</div>
      </article>
      <article className="ops-panel ops-room-status"><PanelTitle Icon={BedDouble} title="Room Status" subtitle={`${d.totalRooms} rooms · Occupancy ${occupancy}%`}/>
        <div className="ops-panel-body"><div className="room-status-bar">{roomSegments.map((v,i)=><span key={i} style={{width:`${d.totalRooms?v/d.totalRooms*100:0}%`}}/>)}</div>{[["Occupied",d.rooms.occupied],["Available",d.rooms.available],["Reserved",d.rooms.reserved],["Cleaning",d.rooms.cleaning],["Out of Service",d.rooms.outOfService]].map(([label,value],i)=><div className="room-status-row" key={String(label)}><i className={`tone-${i}`}/><span>{label}</span><b>{value}</b></div>)}</div>
      </article>
      <article className="ops-panel"><PanelTitle Icon={CalendarDays} title="Today’s Movements"/>
        <div className="ops-panel-body movement-grid"><div><ArrowRight/><span>Arrivals</span><b>{d.arrivals}</b></div><div><ArrowRight/><span>Departures</span><b>{d.departures}</b></div><div><Users/><span>Hall ({d.hallBookings.length})</span><small>{d.hallBookings[0]?`Next event: ${shortTime(d.hallBookings[0].startsAt)}`:"No event today"}</small></div></div>
      </article>
      <article className="ops-panel"><PanelTitle Icon={Clock3} title="Recent Activity" subtitle="Latest key updates across the property."/>
        <div className="ops-panel-body activity-list">{d.activity.slice(0,3).map(item=><div key={item.id}><time>{shortTime(item.createdAt)}</time><span>{item.staff} — {item.description||item.action}</span></div>)}{!d.activity.length&&<p className="ops-empty">No activity recorded today.</p>}</div>
      </article>
    </section>
    <section className="ops-quick-actions"><header><Sparkles/><div><h2>Quick Operational Actions</h2><p>Common manager actions for daily operations.</p></div></header><div><Quick href="/manager/staff" Icon={ClipboardCheck} label="Assign Task"/><Quick href="/manager/kitchen" Icon={ChefHat} label="Open Kitchen"/><Quick href="/manager/rooms" Icon={BedDouble} label="Manage Reservations"/><Quick href="/manager/hall" Icon={Landmark} label="Hall Bookings"/></div></section>
    <footer className="ops-dashboard-footer"><i/>Data updated: {fullDate}<span>•</span>Entire Property<span>•</span>Operational data only (no financials)</footer>
  </main>;
}
function Kpi({Icon,label,value,detail,progress}:{Icon:typeof Users;label:string;value:string|number;detail?:string;progress?:number}){return <article><Icon/><span>{label}</span><strong>{value}</strong>{detail&&<small>{detail}</small>}{progress!==undefined&&<div><i style={{width:`${progress}%`}}/></div>}</article>}
function PanelTitle({Icon,title,subtitle}:{Icon:typeof Users;title:string;subtitle?:string}){return <header className="ops-panel-title"><Icon/><div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div></header>}
function Quick({href,Icon,label}:{href:string;Icon:typeof Users;label:string}){return <Link href={href}><Icon/><span>{label}</span></Link>}
