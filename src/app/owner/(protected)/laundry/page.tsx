import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Clock3,
  PackageCheck,
  Plus,
  Search,
  Shirt,
  Sparkles,
} from "lucide-react";
import { getLaundryOverview } from "@/lib/laundry";

const money = (minor: number) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(minor / 100);
const label = (value: string) => value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

export default async function LaundryPage() {
  const data = await getLaundryOverview();
  return <main className="laundry-page">
    <header className="laundry-heading">
      <div><span>Guest services</span><h1>Laundry Services</h1><p>Monitor guest and walk-in laundry orders, status, revenue and operational workload.</p></div>
      <button disabled title="Laundry order entry will be enabled with the operations workflow"><Plus /> New Laundry Order</button>
    </header>

    {!data.connected && <div className="laundry-banner">Database unavailable. Apply the laundry migration and connect PostgreSQL to begin recording orders.</div>}

    <section className="laundry-kpis">
      <Kpi Icon={Banknote} label="Revenue Today" value={money(data.revenueTodayMinor)} note="Paid laundry orders today" tone="gold" />
      <Kpi Icon={Shirt} label="Active Orders" value={String(data.activeOrders)} note="Current operational workload" tone="green" />
      <Kpi Icon={PackageCheck} label="Ready for Pickup" value={String(data.readyOrders)} note="Awaiting guest collection" tone="purple" />
      <Kpi Icon={Clock3} label="Overdue Orders" value={String(data.overdueOrders)} note="Past their promised time" tone="red" />
    </section>

    <section className="laundry-toolbar">
      <nav><button className="active">All Orders</button><button>Washing</button><button>Ironing</button><button>Ready</button><button>Delivered</button></nav>
      <label><Search /><input aria-label="Search laundry orders" placeholder="Search orders, guest name or room…" /></label>
      <select aria-label="Laundry order date"><option>Today</option><option>This week</option><option>This month</option></select>
    </section>

    <section className="laundry-panel laundry-orders">
      <header><Shirt /><h2>Laundry Orders (Today)</h2><button>Export</button></header>
      <div className="table-scroll"><table><thead><tr><th>#</th><th>Order</th><th>Guest / Room</th><th>Items</th><th>Service</th><th>Due</th><th>Amount</th><th>Payment</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>{data.orders.map((order, index) => <tr key={order.id}><td>{index + 1}</td><td>{order.reference}</td><td><b>{order.guestName}</b><small>{order.roomNumber ? `Room ${order.roomNumber}` : "Walk-in"}</small></td><td>{order.itemSummary}</td><td><span className={`laundry-badge service ${order.service.toLowerCase().replaceAll(" ", "-").replace("&", "and")}`}>{order.service}</span></td><td>{new Date(order.dueAt).toLocaleString("en-NG", {year:"numeric", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" })}</td><td>{money(order.amountMinor)}</td><td><span className={`laundry-badge ${order.paymentStatus.toLowerCase()}`}>{label(order.paymentStatus)}</span></td><td><span className={`laundry-badge ${order.status.toLowerCase().replaceAll("_", "-")}`}>{label(order.status)}</span></td><td><button className="laundry-more" aria-label={`Actions for ${order.reference}`}>•••</button></td></tr>)}</tbody>
      </table></div>
      {data.orders.length === 0 && <div className="laundry-empty"><Shirt /><b>No laundry orders yet</b><span>New orders will appear here once they are recorded.</span></div>}
    </section>

    <section className="laundry-bottom">
      <article className="laundry-panel"><header><Banknote /><h2>Service Revenue (Today)</h2></header><div className="laundry-service-list">{data.services.map((service) => <div key={service.name}><i className={service.tone} /><span>{service.name}</span><b>{service.orders}</b><strong>{money(service.revenueMinor)}</strong></div>)}<footer><span>Total</span><b>{data.activeOrders}</b><strong>{money(data.revenueTodayMinor)}</strong></footer></div></article>
      <article className="laundry-panel"><header><Sparkles /><h2>Laundry Workload</h2></header><div className="laundry-workload">{data.services.map((service) => <div key={service.name}><span>{service.name}</span><b>{service.orders}</b><i><em className={service.tone} style={{width: `${service.percentage}%`}} /></i><strong>{service.percentage}%</strong></div>)}<footer><span>Total Active Orders</span><strong>{data.activeOrders}</strong></footer></div></article>
      <article className="laundry-panel"><header><AlertTriangle /><h2>Attention Needed</h2></header><div className="laundry-attention"><div><Clock3 /><span><b>{data.overdueOrders} Overdue Orders</b><small>Require immediate attention</small></span></div><div><Banknote /><span><b>{data.unpaidOrders} Unpaid Orders</b><small>Payment is still outstanding</small></span></div><div><Shirt /><span><b>{data.readyOrders} Orders Ready for Pickup</b><small>Awaiting guest collection</small></span></div><div><CheckCircle2 /><span><b>{data.highValueOrders} High Value Orders</b><small>Above ₦20,000</small></span></div></div></article>
    </section>
  </main>;
}

function Kpi({ Icon, label, value, note, tone }: { Icon: typeof Shirt; label: string; value: string; note: string; tone: string }) {
  return <article className={`laundry-kpi ${tone}`}><Icon /><span><small>{label}</small><strong>{value}</strong><b>{note}</b></span></article>;
}
