"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { LockKeyhole, LogOut, MoreHorizontal, X } from "lucide-react";
import { staffLogout } from "@/app/actions/auth";
import { staffNavigation, type StaffSection } from "@/lib/staff-navigation";
import { StaffNavigationIcon } from "@/components/StaffNavigationIcon";
import "@/app/staff/staff-unified-nav.css";

function useAllowedSections() {
  const [allowed, setAllowed] = useState<StaffSection[]>(["home", "shift", "clarifications", "profile"]);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/staff/navigation", { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : { allowed: [] })
      .then(data => setAllowed(data.allowed))
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return allowed;
}
export function StaffBrand() {
  return <div className="staff-nav-wordmark"><img src="/ajaleye/brand/wordmark-dark.webp" alt="Ajaleye Hotel · Bar · Lounge" /></div>;
}
export function StaffSidebar({ className = "", name, staffId, activeShift, clarifications = 0 }: { className?: string; name: string; staffId?: string | null; activeShift: boolean; clarifications?: number }) {
  const path = usePathname();
  const allowed = useAllowedSections();
  const initials = name.split(" ").slice(0, 2).map(part => part[0]).join("").toUpperCase();
  return <aside className={`${className} staff-shared-sidebar staff-unified-nav`}>
    <StaffBrand />
    <nav aria-label="Staff sections">{staffNavigation.map(item => {
      const target = item.id === "shift" && !activeShift ? "/staff/start-shift" : item.href;
      const active = item.id === "shift" ? ["/staff/shift", "/staff/start-shift"].includes(path) : path === item.href;
      return allowed.includes(item.id)
        ? <Link title={item.label} className={active ? "active" : ""} href={target} key={item.id}><StaffNavigationIcon section={item.id} /><span>{item.label}</span>{item.id === "clarifications" && clarifications > 0 && <em>{clarifications}</em>}</Link>
        : <span key={item.id} className="staff-nav-unassigned" aria-disabled="true" title="Not assigned today or section awaiting setup"><StaffNavigationIcon section={item.id} /><span>{item.label}</span><LockKeyhole size={13} /></span>;
    })}</nav>
    <div className="staff-shared-user"><b>{initials}</b><span>{name}<small>{staffId ?? "Staff"}</small><small><i /> {activeShift ? "On Shift" : "Off Shift"}</small></span></div>
    <form action={staffLogout}><button><LogOut /> Sign Out</button></form>
  </aside>;
}
export function StaffMobileNav({ activeShift, clarifications = 0 }: { activeShift: boolean; clarifications?: number }) {
  const path = usePathname();
  const allowed = useAllowedSections();
  const [more, setMore] = useState(false);
  const items = staffNavigation.filter(item => allowed.includes(item.id));
  return <>
    <nav className="staff-shared-mobile-nav staff-unified-mobile" aria-label="Mobile navigation">{items.filter(item => ["home", "orders", "shift"].includes(item.id)).map(item => {
      const target = item.id === "shift" && !activeShift ? "/staff/start-shift" : item.href;
      return <Link href={target} className={path === target ? "active" : ""} key={item.id}><StaffNavigationIcon section={item.id} /><span>{item.id === "shift" ? "Shift" : item.id === "orders" ? "Orders" : item.label}</span></Link>;
    })}<button aria-expanded={more} onClick={() => setMore(!more)}><MoreHorizontal /><span>More</span></button></nav>
    {more && <div className="staff-nav-mobile-drawer"><header><b>Staff Sections</b><button onClick={() => setMore(false)} aria-label="Close menu"><X /></button></header>{items.map(item => <Link key={item.id} href={item.id === "shift" && !activeShift ? "/staff/start-shift" : item.href} onClick={() => setMore(false)}><StaffNavigationIcon section={item.id} />{item.label}{item.id === "clarifications" && clarifications > 0 && <em>{clarifications}</em>}</Link>)}</div>}
  </>;
}
