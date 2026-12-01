import { Bell, ChefHat, Clock3, CookingPot, Eye, Flame, List, Target, Utensils } from "lucide-react";
import { getKitchenDisplay } from "@/lib/kitchen";
import { StaffOwnerOversight } from "@/components/StaffOwnerOversight";
import { StaffOwnerRefresh } from "@/components/StaffOwnerRefresh";

const money = (minor: number) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(minor / 100);

export default async function KitchenPage({ searchParams }: { searchParams: Promise<{ outlet?: string }> }) {
  const params = await searchParams;
  const data = await getKitchenDisplay(params.outlet);
  return <main className="kitchen-page"><StaffOwnerRefresh/>
    <header className="kitchen-heading"><div><span>Food operations</span><h1>Kitchen Display <em><Eye /> Owner · View Only</em></h1><p>View genuine kitchen orders, preparation progress and service performance across all outlets.</p></div><form><select name="outlet" defaultValue={params.outlet ?? ""} aria-label="Outlet"><option value="">All Outlets</option>{data.outlets.map((outlet) => <option value={outlet.id} key={outlet.id}>{outlet.name}</option>)}</select><button>Apply</button></form></header>
    {!data.connected && <div className="kitchen-banner">Database unavailable. Connect PostgreSQL to display live kitchen orders.</div>}
    <section className="kitchen-kpis"><Kpi Icon={CookingPot} label="Active Orders" value={data.activeOrders} note="Open kitchen tickets" tone="gold"/><Kpi Icon={ChefHat} label="Preparing" value={data.preparing.length} note="Sent to kitchen" tone="blue"/><Kpi Icon={Bell} label="Ready to Serve" value={data.ready.length} note="Awaiting service" tone="green"/><Kpi Icon={Clock3} label="Delayed" value={data.delayedOrders} note="Open over 30 minutes" tone="red"/></section>
    <section className="kitchen-board"><OrderColumn title="New Orders" Icon={List} orders={data.newOrders} tone="new"/><OrderColumn title="Preparing" Icon={ChefHat} orders={data.preparing} tone="preparing"/><OrderColumn title="Ready to Serve" Icon={Bell} orders={data.ready} tone="ready"/></section>
    <section className="kitchen-bottom"><article className="kitchen-panel"><header><Target/><h2>Kitchen Performance (Today)</h2></header><div className="kitchen-performance"><Metric Icon={Clock3} label="Average Preparation Time" value={`${data.averageMinutes} min`}/><Metric Icon={Target} label="On-Time Orders" value={`${data.onTimePercent}%`}/><Metric Icon={ChefHat} label="Total Orders Completed" value={String(data.completedToday)}/></div></article><article className="kitchen-panel"><header><Flame/><h2>Station Workload (Active Orders)</h2></header>{data.stations.length ? <div className="kitchen-stations">{data.stations.map((station) => <div key={station.name}><i className={station.tone}/><span>{station.name}</span><b>{station.orders}</b><small>orders</small></div>)}</div> : <Empty text="No active station workload."/>}</article></section>
    <StaffOwnerOversight/>
  </main>;
}

type Order = Awaited<ReturnType<typeof getKitchenDisplay>>["newOrders"][number];
function Kpi({Icon,label,value,note,tone}:{Icon:typeof CookingPot;label:string;value:number;note:string;tone:string}){return <article className={`kitchen-kpi ${tone}`}><Icon/><span><small>{label}</small><strong>{value}</strong><b>{note}</b></span></article>}
function OrderColumn({title,Icon,orders,tone}:{title:string;Icon:typeof CookingPot;orders:Order[];tone:string}){return <article className="kitchen-panel kitchen-column"><header><Icon/><h2>{title} ({orders.length})</h2></header>{orders.length?<div className="kitchen-tickets">{orders.map((order)=><section className={`kitchen-ticket ${tone}`} key={order.id}><header><b>{order.reference}</b><span><Clock3/> {order.minutesOpen} min</span></header><p><Utensils/> {order.location} · {order.outlet}</p>{order.guest&&<small>{order.guest}</small>}<ul>{order.items.map((item)=><li key={`${order.id}-${item.name}`}><span>{item.quantity} × {item.name}</span><b>{money(item.totalMinor)}</b></li>)}</ul><footer><Eye/> View only <strong>{money(order.totalMinor)}</strong></footer></section>)}</div>:<Empty text={`No ${title.toLowerCase()} right now.`}/>}</article>}
function Metric({Icon,label,value}:{Icon:typeof Clock3;label:string;value:string}){return <div><Icon/><span><small>{label}</small><strong>{value}</strong></span></div>}
function Empty({text}:{text:string}){return <div className="kitchen-empty"><CookingPot/><span>{text}</span></div>}
