"use client";

import { PortalIdleSession } from "@/components/PortalIdleSession";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { ChefHat, History, KeyRound, LockKeyhole, LogOut, Monitor, ShieldCheck, Wifi, WifiOff } from "lucide-react";
import { kitchenLogout } from "@/app/actions/auth";
import type { KitchenContext } from "@/lib/kitchen-access";

function subscribeToConnection(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => { window.removeEventListener("online", callback); window.removeEventListener("offline", callback); };
}

export function KitchenShell({ context, children, title = "Kitchen Board", description = "Compare the server’s ticket with Kitchen’s independent issue record." }: { context: KitchenContext; children: React.ReactNode; title?: string; description?: string }) {
  const path = usePathname();
  const online = useSyncExternalStore(subscribeToConnection, () => navigator.onLine, () => true);
  const [locked, setLocked] = useState(false);
  const links = [
    { href: "/kitchen/board", label: "Kitchen Board", icon: ChefHat },
    { href: "/kitchen/history", label: "History", icon: History },
    { href: "/kitchen/pin-reset", label: "Reset Staff PIN", icon: KeyRound },
  ];
  return <PortalIdleSession portal="kitchen"><div className="kitchen-app-shell">
    <aside className="kitchen-app-sidebar">
      <Image src="/ajaleye/brand/wordmark-dark.webp" alt="Ajaleye Hotel · Bar · Lounge" width={190} height={56} priority/>
      <div className="kitchen-app-title"><ChefHat/><span><b>Kitchen Station</b><small>Independent production record</small></span></div>
      <nav aria-label="Kitchen sections">{links.map(item => { const Icon = item.icon; return <Link key={item.href} href={item.href} aria-current={path === item.href ? "page" : undefined}><Icon/><span>{item.label}</span></Link>; })}</nav>
      <div className="kitchen-app-boundary"><ShieldCheck/><p><b>No POS access</b><small>No prices, payments, rooms or sales editing.</small></p></div>
      <form action={kitchenLogout}><button><LogOut/> Sign out station</button></form>
    </aside>
    <section className="kitchen-app-main">
      <header className="kitchen-app-header">
        <div><span>Food production</span><h1>{title}</h1><p>{description}</p></div>
        <div className="kitchen-app-station"><span className={online ? "online" : "offline"}>{online ? <Wifi/> : <WifiOff/>}{online ? "Online — syncing" : "Offline — waiting"}</span><span><Monitor/>{context.station.staffId} · {context.outlet.name}</span><button onClick={() => setLocked(true)}><LockKeyhole/> Lock</button></div>
      </header>
      {!online && <p className="kitchen-app-offline">Kitchen records cannot be saved while offline. Reconnect, refresh the ticket, and verify the employee again before saving.</p>}
      <main className="kitchen-app-content">{children}</main>
    </section>
    {locked && <div className="kitchen-app-lock" role="dialog" aria-modal="true" aria-label="Lock Kitchen Station"><LockKeyhole/><h2>Lock Kitchen Station?</h2><p>The station session will end. Unsaved form entries stay on this screen only until it closes.</p><div><button onClick={() => setLocked(false)}>Cancel</button><form action={kitchenLogout}><button className="confirm">Lock &amp; Sign Out</button></form></div></div>}
  </div></PortalIdleSession>;
}
