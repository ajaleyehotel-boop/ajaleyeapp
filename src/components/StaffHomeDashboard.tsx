"use client";

import Link from "next/link";
import { Activity, BellRing, ChevronRight, ClipboardCheck, Clock3, CreditCard, FileText, Hourglass, LockKeyhole, MessageCircle, Plus, ScrollText } from "lucide-react";
import type { RedesignOrder } from "@/lib/staff-redesign";
import { statusOf, time, useLiveStaff } from "@/components/StaffRedesignUI";

type Props = {
  orders: RedesignOrder[];
  activity: { id: string; description: string; at: string }[];
  clarifications: number;
  canOrder: boolean;
  serviceArea?: string;
};

export function StaffHomeDashboard({ orders, activity, clarifications, canOrder, serviceArea }: Props) {
  useLiveStaff();
  const active = orders.filter(order => !["Completed", "Cancelled"].includes(statusOf(order)));
  const ready = active.filter(order => statusOf(order) === "Ready").length;
  const cards = [
    { label: "Open Orders", value: canOrder ? active.length : "—", detail: "Active orders in progress", Icon: FileText, tone: "gold", href: "/staff/orders", enabled: canOrder },
    { label: "Awaiting Production", value: canOrder ? active.filter(order => statusOf(order) === "Preparing").length : "—", detail: "Sent for preparation", Icon: Hourglass, tone: "orange", href: "/staff/orders", enabled: canOrder },
    { label: "Ready for Service", value: canOrder ? ready : "—", detail: "Ready to serve", Icon: BellRing, tone: "green", href: "/staff/orders", enabled: canOrder },
    { label: "Payments Pending", value: canOrder ? active.filter(order => order.paymentStatus !== "Paid").length : "—", detail: "Awaiting payment", Icon: CreditCard, tone: "blue", href: "/staff/orders", enabled: canOrder },
    { label: "Clarifications", value: clarifications, detail: "Require your input", Icon: MessageCircle, tone: "purple", href: "/staff/clarifications", enabled: true },
    { label: "Tasks Due", value: canOrder ? ready + clarifications : clarifications, detail: "Pending actions", Icon: ClipboardCheck, tone: "gold", href: "/staff/clarifications", enabled: true },
    { label: "Verified Activity", value: activity.length, detail: "Actions tied to individual staff", Icon: Activity, tone: "slate", href: "#recent-activity", enabled: true },
  ];
  return <section className="r7-home-dashboard">
    <Link className="r7-home-order" href={canOrder ? "/staff/orders/new" : "/staff/home"} aria-disabled={!canOrder}>
      <span className="r7-home-order-icon"><Plus /></span>
      <span><h2>New Order</h2><p>{canOrder ? `Create a new order${serviceArea ? ` at ${serviceArea}` : " at this POS centre"}; the responsible staff member verifies with their ID and PIN` : "This POS centre is not authorized to create orders"}</p></span>
      <ChevronRight />
    </Link>
    <div className="r7-home-card-grid">{cards.map(({ label, value, detail, Icon, tone, href, enabled }, index) => {
      const content = <><span className={`r7-home-card-icon ${tone}`}><Icon /></span><span className="r7-home-card-text"><h3>{label}</h3><strong>{value}</strong><small>{enabled ? detail : "Unavailable at this POS centre"}</small></span><ChevronRight className="r7-home-card-arrow" /></>;
      return enabled ? <Link key={label} href={href} className={`r7-home-card r7-home-card-${index + 1}`}>{content}</Link> : <div key={label} className={`r7-home-card r7-home-card-${index + 1}`} aria-disabled="true">{content}</div>;
    })}</div>
    <div className="r7-home-lower">
      <section className="r7-home-recent" id="recent-activity">
        <header><Clock3 /><h2>Recent Activity</h2><Link href="/staff/orders">View Orders <ChevronRight size={15} /></Link></header>
        {activity.length ? <div className="r7-home-events">{activity.map(event => <div key={event.id}><i /><span>{event.description}</span><time>{time(event.at)}</time></div>)}</div> : <div className="r7-home-no-activity"><ScrollText /><p>Your verified activity will appear here</p><small>All orders are recorded with staff verification and immutable attribution.</small></div>}
      </section>
      <section className="r7-home-controls" aria-label="Device actions">
        <button onClick={() => window.dispatchEvent(new Event("ajaleye-lock-request"))}><span className="r7-home-card-icon slate"><LockKeyhole /></span><span><h2>Lock Device</h2><small>Secure this device</small></span><ChevronRight /></button>
      </section>
    </div>
    <footer className="r7-home-footer"><span>AJALEYE Hotel & Suites</span><span>Staff Operations</span><span>Home</span></footer>
  </section>;
}
