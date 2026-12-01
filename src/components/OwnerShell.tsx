"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { logout } from "@/app/actions/auth";
import { getHourInTimeZone, getShiftForHour } from "@/lib/time";
import { BedDouble, Bell, Boxes, CalendarDays, ChartNoAxesCombined, ChevronDown, CircleDollarSign, ClipboardCheck, Clock3, ConciergeBell, CookingPot, Landmark, LayoutDashboard, LogOut, Menu, Moon, Search, Settings, Shirt, ShoppingCart, Sun, TableProperties, Users, Martini, UserRound, X } from "lucide-react";

type Theme = "light" | "dark";
type Popover = "time" | "shift" | "notifications" | "owner" | null;
type NotificationItem = { id: string; type: string; title: string; body: string; readAt: string | null; createdAt: string };
const HOTEL_TIME_ZONE = "Africa/Lagos";
const nav = [
  ["Dashboard", LayoutDashboard, "/owner/dashboard"], ["POS / Sales", ShoppingCart, "/owner/pos"], ["Money Control", CircleDollarSign, "/owner/money"], ["Tables & Orders", TableProperties, "/owner/pos"], ["Hotel Management", BedDouble, "/owner/hotel"], ["Guests & Reservations", Users, "/owner/reservations"], ["Kitchen Display", CookingPot, "/owner/kitchen"], ["Laundry Services", Shirt, "/owner/laundry"], ["Hall Rentage", Landmark, "/owner/hall"], ["Bar & Lounge", Martini, "/owner/bar-lounge"], ["Inventory & Stock", Boxes, "/owner/inventory"], ["Purchasing & Suppliers", ShoppingCart, "/owner/purchasing"], ["Reconciliation", CircleDollarSign, "/owner/reconciliation"], ["Reports & Insights", ChartNoAxesCombined, "/owner/reports"], ["Staff Management", Users, "/owner/staff"], ["Customers / Guests", UserRound, "/owner/reservations"], ["Approvals & Exceptions", ClipboardCheck, "/owner/approvals"], ["Audit Trail", ClipboardCheck, "/owner/audit"],
] as const;

export function OwnerShell({ children, initialTheme = "dark" }: { children: React.ReactNode; initialTheme?: Theme }) {
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [now, setNow] = useState<Date | null>(null);
  const [activePopover, setActivePopover] = useState<Popover>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationsConnected, setNotificationsConnected] = useState(true);
  const [notificationsLoading, setNotificationsLoading] = useState(true);
  const path = usePathname();

  const refreshNotifications = useCallback(async () => {
    try {
      const response = await fetch("/api/notifications", { cache: "no-store" });
      if (!response.ok) throw new Error("Unable to retrieve notifications");
      const data = await response.json() as { notifications: NotificationItem[]; unreadCount: number; connected: boolean };
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
      setNotificationsConnected(data.connected);
    } catch {
      setNotifications([]); setUnreadCount(0); setNotificationsConnected(false);
    } finally { setNotificationsLoading(false); }
  }, []);

  useEffect(() => {
    setNow(new Date());
    const clock = window.setInterval(() => setNow(new Date()), 60_000);
    void refreshNotifications();
    const alerts = window.setInterval(() => void refreshNotifications(), 30_000);
    return () => { window.clearInterval(clock); window.clearInterval(alerts); };
  }, [refreshNotifications]);

  function chooseTheme(next: Theme) {
    setTheme(next);
    window.localStorage.setItem("ajaleye-theme", next);
    document.cookie = `ajaleye-theme=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
  }
  function togglePopover(name: Exclude<Popover, null>) { setActivePopover((current) => current === name ? null : name); }
  async function markRead(id?: string) {
    const response = await fetch("/api/notifications", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(id ? { id, read: true } : { all: true, read: true }) });
    if (response.ok) await refreshNotifications();
  }

  const dateLabel = now ? new Intl.DateTimeFormat("en-NG", { weekday: "short", day: "2-digit", month: "short", year: "numeric", timeZone: HOTEL_TIME_ZONE }).format(now) : "Loading date…";
  const timeLabel = now ? new Intl.DateTimeFormat("en-NG", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: HOTEL_TIME_ZONE }).format(now) : "--:--:--";
  const shift = now ? getShiftForHour(getHourInTimeZone(now, HOTEL_TIME_ZONE)) : "Day Shift";

  return <div className="shell" data-theme={theme}>
    <aside className={open ? "sidebar open" : "sidebar"}><button aria-label="Close menu" className="close-menu" onClick={() => setOpen(false)}><X /></button><img src="/assets/logos/dashboard_light_logo_crop.png" alt="Ajaleye" /><nav>{nav.map(([label, Icon, href], index) => { const base = href.split("?")[0]; const active = index === 0 ? path === base : path.startsWith(base) && base !== "/owner/dashboard"; return <Link key={label} href={href} className={active ? "active" : ""} onClick={() => setOpen(false)}><Icon /><span>{label}</span></Link>; })}<button className={settingsOpen ? "nav-settings active" : "nav-settings"} onClick={() => setSettingsOpen(true)}><Settings /><span>Settings</span></button></nav><div className="property-card"><img src="/assets/backgrounds/access_hero_reference.jpg" alt="Ajaleye Hotel & Suites" /><span>Ajaleye Hotel & Suites</span></div></aside>
    <div className="main-column"><header className="topbar">
      <button aria-label="Open menu" className="menu-button" onClick={() => setOpen(true)}><Menu /></button>
      <div className="search"><Search /><input aria-label="Search" placeholder="Search rooms, tables, orders, guests, stock..." /></div>
      <div className="header-control-wrap date-wrap"><button className="date-control" aria-expanded={activePopover === "time"} onClick={() => togglePopover("time")}><CalendarDays /><span><b>{dateLabel}</b><small>{timeLabel} WAT</small></span><ChevronDown /></button>{activePopover === "time" && <section className="header-popover time-popover" aria-label="Property time"><Clock3 /><div><b>{timeLabel}</b><span>{dateLabel}</span><small>Ajaleye property time · West Africa Time</small></div></section>}</div>
      <div className="header-control-wrap shift-wrap"><button className="shift-control" aria-expanded={activePopover === "shift"} onClick={() => togglePopover("shift")}><span>{shift}</span><ChevronDown /></button>{activePopover === "shift" && <section className="header-popover shift-popover"><div className="popover-head"><b>Property shifts</b><small>Automatically follows Lagos time</small></div>{["Day Shift|06:00 – 13:59", "Evening Shift|14:00 – 21:59", "Night Shift|22:00 – 05:59"].map((item) => { const [name, hours] = item.split("|"); return <div className={name === shift ? "shift-row current" : "shift-row"} key={name}><span>{name}</span><small>{hours}</small>{name === shift && <em>Current</em>}</div>; })}</section>}</div>
      <div className="header-control-wrap"><button className="bell" aria-label="Notifications" aria-expanded={activePopover === "notifications"} onClick={() => togglePopover("notifications")}><Bell />{unreadCount > 0 && <span>{unreadCount > 99 ? "99+" : unreadCount}</span>}</button>{activePopover === "notifications" && <section className="header-popover notification-popover"><div className="popover-head"><div><b>Notifications</b><small>{unreadCount ? `${unreadCount} unread` : "You are all caught up"}</small></div>{unreadCount > 0 && <button onClick={() => void markRead()}>Mark all read</button>}</div><div className="notification-list">{notificationsLoading ? <p>Loading notifications…</p> : !notificationsConnected ? <p><Bell /> Notifications will appear here when the database is connected.</p> : notifications.length === 0 ? <p><Bell /> No notifications yet.</p> : notifications.map((notification) => <button key={notification.id} className={notification.readAt ? "" : "unread"} onClick={() => void markRead(notification.id)}><span>{notification.title}</span><small>{notification.body}</small><time>{new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: HOTEL_TIME_ZONE }).format(new Date(notification.createdAt))}</time></button>)}</div></section>}</div>
      <div className="header-control-wrap owner-wrap"><button className="owner-chip" aria-label="Open owner menu" aria-expanded={activePopover === "owner"} onClick={() => togglePopover("owner")}><span>A</span><div><b>Owner</b><small>Administrator</small></div><ChevronDown /></button>{activePopover === "owner" && <section className="header-popover owner-menu"><div className="owner-menu-profile"><span>A</span><div><b>Ajaleye Owner</b><small>ajeleyehotel@gmail.com</small></div></div><button onClick={() => { setActivePopover(null); setSettingsOpen(true); }}><Settings /> Appearance settings</button><div className="account-status"><span /> Secure owner session</div><form action={logout}><button type="submit"><LogOut /> Sign out securely</button></form></section>}</div>
      {activePopover && <button className="popover-scrim" aria-label="Close menu" onClick={() => setActivePopover(null)} />}
    </header>{children}</div>
    {settingsOpen && <div className="settings-layer" role="dialog" aria-modal="true" aria-label="Appearance settings"><button className="settings-scrim" aria-label="Close settings" onClick={() => setSettingsOpen(false)} /><section className="settings-panel"><div className="settings-heading"><div><span>Owner settings</span><h2>Appearance</h2></div><button aria-label="Close settings" onClick={() => setSettingsOpen(false)}><X /></button></div><p>Choose how the Owner Portal looks on this device.</p><div className="theme-options"><button className={theme === "light" ? "selected" : ""} onClick={() => chooseTheme("light")}><Sun /><b>Light theme</b><small>Bright workspace with luxury gold accents</small></button><button className={theme === "dark" ? "selected" : ""} onClick={() => chooseTheme("dark")}><Moon /><b>Dark theme</b><small>Black-and-gold view for low-light use</small></button></div><div className="settings-note"><ConciergeBell /> Your preference is saved automatically.</div></section></div>}
    {open && <button aria-label="Close menu" className="backdrop" onClick={() => setOpen(false)} />}
  </div>;
}
