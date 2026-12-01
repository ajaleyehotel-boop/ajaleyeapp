import Link from "next/link";
import { ArrowRight, ChefHat, Clock3, FileText, Home, LogOut, MessageSquareText, Receipt, UserRound, Wifi } from "lucide-react";
import { staffLogout } from "@/app/actions/auth";
import { StaffMobileNav, StaffSidebar } from "@/components/StaffSidebar";

type HomeData = NonNullable<Awaited<ReturnType<typeof import("@/lib/staff-home").getStaffHomeData>>>;

const elapsed = (start?: Date) => {
  if (!start) return "Not started";
  const minutes = Math.max(0, Math.floor((Date.now() - start.getTime()) / 60000));
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
};
const relative = (at: Date) => { const mins = Math.max(0, Math.floor((Date.now() - at.getTime()) / 60000)); return mins < 1 ? "Just now" : mins < 60 ? `${mins} min ago` : `${Math.floor(mins / 60)}h ago`; };

export function StaffHomeShell({ data }: { data: HomeData }) {
  const firstName = data.user.name.split(" ")[0];
  const duty = data.paymentDuty ? "Cashier" : "Order Taker";
  const outlet = data.primaryOutlet?.name ?? "No outlet assigned";
  const initials = data.user.name.split(" ").slice(0, 2).map(part => part[0]).join("").toUpperCase();
  const hour = Number(new Intl.DateTimeFormat("en", { hour: "2-digit", hour12: false, timeZone: "Africa/Lagos" }).format(new Date()));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  return <main className="staff-home-app">
    <header className="staff-home-topbar"><img src="/staff-assets/brand/ajaleye-wordmark-dark.webp" alt="Ajaleye"/><span className="staff-home-brand-title">Staff Operations</span><div className="staff-home-connect"><i/> <span>Connected<small>{data.activeShift?.terminalId ?? "Personal device"}</small></span></div><div className="staff-home-user"><b>{initials}</b><span>{data.user.name}<small>{duty}</small></span></div></header>
    <StaffSidebar className="staff-home-sidebar" name={data.user.name} staffId={data.user.staffId} activeShift={Boolean(data.activeShift)} clarifications={data.clarifications}/>
    <section className="staff-home-content">
      <div className="staff-home-intro"><div><h1>{greeting}, {firstName}</h1><p>{outlet} <i/> {duty}</p></div><div className="staff-shift-chip"><span><Wifi/> Connected<small>{data.activeShift?.terminalId ?? "This device"}</small></span><span><Clock3/> Shift Duration<strong>{elapsed(data.activeShift?.startedAt)}</strong></span></div></div>
      {!data.activeShift && <div className="staff-no-shift"><Clock3/><span><b>No active shift</b><small>Start a duty shift before creating orders or collecting payments.</small></span><Link href="/staff/start-shift">Start Shift <ArrowRight/></Link></div>}
      <Link className="staff-primary-action" href={data.activeShift ? (data.paymentDuty ? "/staff/payments" : "/staff/orders/new") : "/staff/start-shift"}><span>{data.paymentDuty ? <Receipt/> : <ChefHat/>}</span><div><strong>{data.activeShift ? (data.paymentDuty ? "Collect Payment" : "New Order") : "Start Shift"}</strong><small>{data.activeShift ? (data.paymentDuty ? "Find an order and record payment" : `Take a new food or drink order for ${outlet}`) : "Select your authorised duty and begin work"}</small></div><b><ArrowRight/></b></Link>
      <div className="staff-home-kpis"><Metric tone="green" Icon={FileText} label="Open Orders" value={data.openOrders} note="Active orders in progress"/><Metric tone="blue" Icon={ChefHat} label="Kitchen Queue" value={data.kitchenQueue} note="Awaiting kitchen completion"/><Metric tone="purple" Icon={MessageSquareText} label="Needs Clarification" value={data.clarifications} note="Waiting for your response"/></div>
      <div className="staff-home-lower"><article className="staff-activity"><header><h2><Clock3/> Recent Activity</h2></header>{data.activities.length ? data.activities.map(item => <div className={`activity-row ${item.kind}`} key={item.id}><span>{item.kind === "ready" ? <ChefHat/> : item.kind === "order" ? <FileText/> : <MessageSquareText/>}</span><div><b>{item.title}</b><small>{item.detail}</small></div><time>{relative(item.at)}</time></div>) : <p className="staff-empty-state">No staff activity recorded yet.</p>}</article>
      <article className="staff-my-shift"><h2><UserRound/> My Shift</h2><dl><div><dt>Staff Name</dt><dd>{data.user.name}</dd></div><div><dt>Role</dt><dd>{duty}</dd></div><div><dt>Service Area</dt><dd>{outlet}</dd></div><div><dt>Device</dt><dd>{data.activeShift?.terminalId ?? "Not registered"}</dd></div><div><dt>Connection</dt><dd className="online">Connected</dd></div><div><dt>Shift Duration</dt><dd>{elapsed(data.activeShift?.startedAt)}</dd></div></dl><Link href={data.activeShift ? "/staff/shift" : "/staff/start-shift"}>{data.activeShift ? "End Shift" : "Start Shift"} <ArrowRight/></Link></article></div>
    </section>
    <StaffMobileNav activeShift={Boolean(data.activeShift)} clarifications={data.clarifications}/>
  </main>;
}

function Metric({ tone, Icon, label, value, note }: { tone: string; Icon: typeof FileText; label: string; value: number; note: string }) { return <article className={`staff-home-metric ${tone}`}><span><Icon/></span><div><small>{label}</small><strong>{value}</strong><p>{note}</p></div><ArrowRight/></article>; }
