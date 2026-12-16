"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import styles from "./ManagerActivity.module.css";

type Change = { id:string; module:string; description:string; at:string; actor:string };
const date = new Intl.DateTimeFormat("en-NG",{day: "2-digit", month: "2-digit", year: "numeric",hour: "2-digit", minute: "2-digit",timeZone:"Africa/Lagos"});
const audit = "/owner/audit?actor=manager&range=all";

export function ManagerActivity(){
  const [changes,setChanges] = useState<Change[]|null>(null);
  const [unavailable,setUnavailable] = useState(false);

  useEffect(()=>{
    let controller:AbortController|undefined;
    async function refresh(){
      if(document.hidden)return;
      controller?.abort();
      const request=new AbortController();
      controller=request;
      try{
        const response=await fetch("/api/owner/manager-activity",{signal:request.signal});
        if(!response.ok)throw new Error("Manager activity is unavailable");
        const data=await response.json();
        if(!request.signal.aborted){setChanges(data.changes);setUnavailable(false);}
      }catch{
        if(!request.signal.aborted)setUnavailable(true);
      }
    }
    void refresh();
    const timer=window.setInterval(refresh,30_000);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{
      controller?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange",refresh);
    };
  },[]);

  return <section className={`workspace-card ${styles.panel}`} aria-labelledby="manager-activity-title">
    <header><h2 id="manager-activity-title">Manager Activity</h2><Link href={audit}>View all</Link></header>
    {unavailable&&<p role="status">{changes?.length?"Showing the last loaded activity.":"Manager activity is unavailable."}</p>}
    {!unavailable&&changes===null&&<p role="status">Loading manager activity…</p>}
    {!unavailable&&changes?.length===0&&<p>No manager changes recorded yet.</p>}
    {!!changes?.length&&<ul>{changes.map(change=><li key={change.id}>
      <Link href={`${audit}&selected=${encodeURIComponent(change.id)}#activity-details`}>{change.description}</Link>
      <small>{change.actor} · {change.module} · <time dateTime={change.at}>{date.format(new Date(change.at))} WAT</time></small>
    </li>)}</ul>}
  </section>;
}
