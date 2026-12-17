"use client";
import { PortalIdleSession } from "@/components/PortalIdleSession";
import Link from "next/link";
import { StaffNavigationIcon } from "@/components/StaffNavigationIcon";
import { StaffPendingSync } from "@/components/StaffPendingSync";
import { usePathname } from "next/navigation";
import { useContext,useEffect,useLayoutEffect,useState,useSyncExternalStore } from "react";
import { Bell,ChevronDown,LockKeyhole,Menu,Monitor,MoreHorizontal,UserRound } from "lucide-react";
import { staffLogout } from "@/app/actions/auth";
import { StaffWorkspaceContext } from "@/components/StaffWorkspaceContext";
import { StaffRouteLink } from "@/components/StaffRouteLink";
import { staffNavigation } from "@/lib/staff-navigation";
import type { StaffContext } from "@/lib/staff-access";
import "@/app/staff/redesign.css";
import "@/app/staff/home-reference.css";
import "@/app/staff/remaining.css";

type ShellProps={context:StaffContext;title:string;subtitle:string;children:React.ReactNode};
const subscribeOnline=(notify:()=>void)=>{window.addEventListener("online",notify);window.addEventListener("offline",notify);return()=>{window.removeEventListener("online",notify);window.removeEventListener("offline",notify)}};
const onlineSnapshot=()=>navigator.onLine;
const serverOnlineSnapshot=()=>true;
export function StaffRedesignShell(props:ShellProps){const workspace=useContext(StaffWorkspaceContext);const path=usePathname();useLayoutEffect(()=>{workspace?.publish({context:props.context,title:props.title,subtitle:props.subtitle,path})},[workspace,props.context,props.title,props.subtitle,path]);return workspace?.ready?<>{props.children}</>:<StaffChrome {...props}/>}
export function StaffChrome({context,title,subtitle,children}:ShellProps){
 const posArea=({"RCP-01":"Reception","IBR-01":"Indoor Bar","LNG-01":"Lounge"} as Record<string,string>)[context.user.staffId??""];
 const path=usePathname();const[menu,setMenu]=useState(false);const[collapsed,setCollapsed]=useState(false);const[locked,setLocked]=useState(false);const online=useSyncExternalStore(subscribeOnline,onlineSnapshot,serverOnlineSnapshot);
 useEffect(()=>{
  const configure=()=>{
   try{
    const prefs=JSON.parse(localStorage.getItem("ajaleye-staff-preferences")??"{}");
    document.documentElement.dataset.staffTheme=prefs.theme==="light"?"light":"dark";
    document.documentElement.dataset.staffDensity=prefs.density==="comfortable"?"comfortable":"compact";
    document.documentElement.dataset.staffText=prefs.text==="large"?"large":"normal";
    document.documentElement.dataset.staffMotion=String(!!prefs.motion);
   }catch{ /* Defaults apply when device preferences are unavailable. */ }
  };
  configure();
  window.addEventListener("ajaleye-preferences-changed",configure);
  return()=>window.removeEventListener("ajaleye-preferences-changed",configure);
 },[]);
 function lock(){setLocked(true)}
 function toggleSidebar(){if(window.matchMedia("(min-width:761px)").matches)setCollapsed(value=>!value);else setMenu(value=>!value)}
 useEffect(()=>{const onLock=()=>setLocked(true);window.addEventListener("ajaleye-lock-request",onLock);const onEscape=(event:KeyboardEvent)=>{if(event.key==="Escape"){setMenu(false);setLocked(false)}};window.addEventListener("keydown",onEscape);return()=>{window.removeEventListener("ajaleye-lock-request",onLock);window.removeEventListener("keydown",onEscape)}},[]);
 const links=staffNavigation.filter(item=>item.id!=="kitchen").map(item=>{const allowed=context.allowed.includes(item.id);const href=item.href;return allowed?<StaffRouteLink key={item.id} title={item.label} href={href} onClick={()=>setMenu(false)} aria-current={path===href?"page":undefined}><StaffNavigationIcon section={item.id}/><span>{item.label}</span>{item.id==="clarifications"&&context.clarifications>0&&<em>{context.clarifications}</em>}</StaffRouteLink>:<span key={item.id} className="r7-nav-locked" title="This staff responsibility is not registered"><StaffNavigationIcon section={item.id}/><span>{item.label}</span><LockKeyhole size={13}/></span>});
 return <PortalIdleSession portal="staff"><div className={`r7${path==="/staff/home"?" r7-home-route":""}${collapsed?" r7-collapsed":""}`}><aside className={menu?"r7-sidebar open":"r7-sidebar"}><div className="r7-brand"><button onClick={toggleSidebar} aria-expanded={!collapsed} aria-label="Toggle sidebar"><Menu/></button><img src="/ajaleye/brand/wordmark-dark.webp" alt="Ajaleye Hotel · Bar · Lounge"/></div><nav aria-label="Staff sections">{links}</nav><div className="r7-sidebar-user"><span className="r7-avatar"><UserRound/></span><div>{context.user.name}<small>{context.user.staffId} · service station</small></div></div></aside>{menu&&<button className="r7-scrim" onClick={()=>setMenu(false)} aria-label="Close menu"/>}<div className="r7-main"><header className="r7-header"><button className="r7-menu" onClick={toggleSidebar} aria-label="Open menu"><Menu/></button><img className="r7-mobile-logo" src="/ajaleye/brand/wordmark-dark.webp" alt="Ajaleye"/><div className="r7-heading"><h1>{title}</h1><p>{subtitle}</p></div><div className="r7-header-state"><span className={online?"r7-dot":"r7-dot offline"}/>{online?"Online":"Offline"}<small>{online?"Connected":"Changes pending connection"}</small></div><span className="r7-device"><Monitor/>{context.user.staffId??"This device"}</span><Link className="r7-bell" href="/staff/clarifications" aria-label={`${context.clarifications} clarifications`}><Bell/>{context.clarifications>0&&<em>{context.clarifications}</em>}</Link><button onClick={lock} title="Lock device" aria-label="Lock device"><LockKeyhole size={18}/></button><Link href="/staff/profile" className="r7-header-person"><span className="r7-avatar"><UserRound/></span><span>{context.user.name}<small>{context.user.staffId}</small></span><ChevronDown size={14}/></Link></header><div className="r7-identity"><span className="r7-avatar large"><UserRound/></span><div><h2>{context.user.name}</h2><p><span>POS ID: {context.user.staffId??"—"}</span><i/><span>Duty: Staff verification for payments and service actions</span><i/><span>Service area: {posArea??"Unassigned"}</span></p></div><div className="r7-identity-device"><Monitor/><span>This device<strong>{context.user.staffId??"service station"}</strong><small>{online?"Online":"Offline"}</small></span></div></div>{!online&&<div className="r7-notice">Device offline. Submitted records cannot reach Kitchen or POS until a connection is restored.</div>}<main className="r7-content"><StaffPendingSync staffId={context.user.id}/>{children}</main></div><nav className="r7-bottom" aria-label="Mobile navigation">{[{href:"/staff/home",label:"Home",icon:"home"},{href:"/staff/orders",label:"Orders",icon:"orders"}].filter(x=>x.label!=="Orders"||context.allowed.includes("orders")).map(x=><Link href={x.href} aria-current={path===x.href?"page":undefined} key={x.label}><img src={`/ajaleye/icons/${x.icon}.svg`} alt=""/>{x.label}</Link>)}<button onClick={toggleSidebar}><MoreHorizontal/>More</button></nav>{locked&&<div className="r7-lockscreen" role="dialog" aria-modal="true" aria-label="Device locked"><LockKeyhole size={42}/><h2>Lock this device?</h2><p>Your session will end. Sign in again to resume work as {context.user.name}.</p><button onClick={()=>setLocked(false)}>Cancel</button><form action={staffLogout}><button className="r7-gold">Lock Device</button></form></div>}</div></PortalIdleSession>
}
export function LockedSection(){return <div className="r7-empty"><LockKeyhole/><h2>Service unavailable at this centre</h2><p>This service station is not authorized for the requested service.</p><Link className="r7-gold" href="/staff/home">Return Home</Link></div>}
