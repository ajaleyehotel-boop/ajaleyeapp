"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Activity, ArrowRight, ChevronRight, ClipboardCheck, Clock3, CreditCard, FileText, Hourglass, LockKeyhole, MessageCircle, Plus, ScrollText, Utensils, X, BellRing } from "lucide-react";
import type { RedesignOrder } from "@/lib/staff-redesign";
import { statusOf, time, useLiveStaff } from "@/components/StaffRedesignUI";

type Props = {
  orders: RedesignOrder[];
  activity: { id: string; description: string; at: string }[];
  clarifications: number;
  canOrder: boolean;
  serviceArea?: string;
  hasShift?: boolean;
  shiftActivity?: number;
};

export function StaffHomeDashboard({ orders, activity, clarifications, canOrder, serviceArea, hasShift = false, shiftActivity }: Props) {
  useLiveStaff();
  const [endShift, setEndShift] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const triggerButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!endShift) return;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setEndShift(false); triggerButton.current?.focus(); }
      if (event.key === "Tab") {
        const controls = document.querySelectorAll<HTMLElement>(".r7-home-dialog button, .r7-home-dialog a");
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [endShift]);
  const active = orders.filter(order => !["Completed", "Cancelled"].includes(statusOf(order)));
  const ready = active.filter(order => statusOf(order) === "Ready").length;
  const cards = [
    { label: "Open Orders", value: canOrder ? active.length : "—", detail: "Active orders in progress", Icon: FileText, tone: "gold", href: "/staff/orders", enabled: canOrder },
    { label: "Awaiting Production", value: canOrder ? active.filter(order => statusOf(order) === "Preparing").length : "—", detail: "Sent for preparation", Icon: Hourglass, tone: "orange", href: "/staff/orders", enabled: canOrder },
    { label: "Ready for Service", value: canOrder ? ready : "—", detail: "Ready to serve", Icon: BellRing, tone: "green", href: "/staff/orders", enabled: canOrder },
    { label: "Payments Pending", value: canOrder ? active.filter(order => order.paymentStatus !== "Paid").length : "—", detail: "Awaiting payment", Icon: CreditCard, tone: "blue", href: "/staff/orders", enabled: canOrder },
    { label: "Clarifications", value: clarifications, detail: "Require your input", Icon: MessageCircle, tone: "purple", href: "/staff/clarifications", enabled: true },
    { label: "Tasks Due", value: canOrder ? ready + clarifications : clarifications, detail: "Pending actions", Icon: ClipboardCheck, tone: "gold", href: "/staff/clarifications", enabled: true },
    { label: "Shift Activity", value: hasShift ? shiftActivity ?? activity.length : "—", detail: hasShift ? "Verified shift events" : "Start your assigned shift", Icon: Activity, tone: "slate", href: hasShift ? "/staff/shift" : "/staff/shift", enabled: true },
  ];
  return <section className="r7-home-dashboard">
    <Link className="r7-home-order" href={canOrder ? "/staff/orders/new" : "/staff/shift"}>
      <span className="r7-home-order-icon"><Plus /></span>
      <span><h2>New Order</h2><p>{canOrder ? `Create a new order${serviceArea ? ` for ${serviceArea}` : " for your assigned service area"}` : "Start an assigned shift to create an order"}</p></span>
      <ChevronRight />
    </Link>
    <div className="r7-home-card-grid">{cards.map(({ label, value, detail, Icon, tone, href, enabled }, index) => {
      const content = <><span className={`r7-home-card-icon ${tone}`}><Icon /></span><span className="r7-home-card-text"><h3>{label}</h3><strong>{value}</strong><small>{enabled ? detail : "Available during an assigned shift"}</small></span><ChevronRight className="r7-home-card-arrow" /></>;
      return enabled ? <Link key={label} href={href} className={`r7-home-card r7-home-card-${index + 1}`}>{content}</Link> : <div key={label} className={`r7-home-card r7-home-card-${index + 1}`} aria-disabled="true">{content}</div>;
    })}</div>
    <div className="r7-home-lower">
      <section className="r7-home-recent" id="recent-activity">
        <header><Clock3 /><h2>Recent Activity</h2><Link href="/staff/shift">View All <ChevronRight size={15} /></Link></header>
        {activity.length ? <div className="r7-home-events">{activity.map(event => <div key={event.id}><i /><span>{event.description}</span><time>{time(event.at)}</time></div>)}</div> : <div className="r7-home-no-activity"><ScrollText /><p>Your verified activity will appear here</p><small>All orders are recorded with staff verification and immutable attribution.</small></div>}
      </section>
      <section className="r7-home-controls" aria-label="Shift and device actions">
        <button ref={triggerButton} onClick={() => setEndShift(true)}><span className="r7-home-card-icon slate"><Clock3 /></span><span><h2>End Shift</h2><small>Close your current shift safely</small></span><ChevronRight /></button>
        <button onClick={() => window.dispatchEvent(new Event("ajaleye-lock-request"))}><span className="r7-home-card-icon slate"><LockKeyhole /></span><span><h2>Lock Device</h2><small>Secure this device</small></span><ChevronRight /></button>
      </section>
    </div>
    <footer className="r7-home-footer"><span>AJALEYE Hotel & Suites</span><span>Staff Operations</span><span>Home</span></footer>
    {endShift && <div className="r7-home-dialog-layer" role="presentation" onClick={event => { if (event.target === event.currentTarget) { setEndShift(false); triggerButton.current?.focus(); } }}><section className="r7-home-dialog" role="dialog" aria-modal="true" aria-labelledby="home-end-shift-title"><header><h2 id="home-end-shift-title">End Shift</h2><button ref={closeButton} aria-label="Close end shift dialog" onClick={() => { setEndShift(false); triggerButton.current?.focus(); }}><X /></button></header><Clock3 /><p>{hasShift ? "Review your orders, payments and unresolved records before submitting your shift close." : "No current shift is available to close. Open My Shift to review your assigned duty."}</p><footer><button onClick={() => { setEndShift(false); triggerButton.current?.focus(); }}>Cancel</button><Link className="r7-gold" href={hasShift ? "/staff/shift" : "/staff/shift"}>{hasShift ? "Review & End Shift" : "View My Shift"}<ArrowRight size={16} /></Link></footer></section></div>}
  </section>;
}
