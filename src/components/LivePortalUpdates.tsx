"use client";
import {usePathname,useRouter} from "next/navigation";
import {useEffect,useRef,useState} from "react";

type Scope="staff"|"kitchen"|"manager"|"owner-operational"|"owner-financial";
type PollResult={cursor:string;events:{id:string;cursor:string}[];resetRequired:boolean;hasMore:boolean;pollAfterMs:number};
type ConnectionState="checking"|"current"|"reconnecting"|"offline"|"paused";
const POLL_MS=5000,RECOVERY_MS=60000,MAX_BACKOFF_MS=30000;

export function LivePortalUpdates({scope}:{scope:Scope}){
 const router=useRouter(),pathname=usePathname(),[state,setState]=useState<ConnectionState>("checking"),abort=useRef<AbortController|null>(null);
 useEffect(()=>{let stopped=false,timer:ReturnType<typeof setTimeout>|null=null,cursor:string|null=null,failures=0,lastRecovery=Date.now();
  if(scope==="staff"&&pathname==="/staff/login"||scope==="kitchen"&&pathname==="/kitchen/login")return;
  const schedule=(ms:number)=>{if(!stopped)timer=setTimeout(()=>void poll(),ms)};
  const poll=async()=>{
   if(stopped)return;
   if(!navigator.onLine){setState("offline");schedule(POLL_MS);return}
   if(document.visibilityState!=="visible"){schedule(POLL_MS);return}
   abort.current?.abort();const controller=new AbortController();abort.current=controller;
   try{
    const query=new URLSearchParams({scope});if(cursor)query.set("cursor",cursor);
    const response=await fetch(`/api/updates?${query}`,{cache:"no-store",credentials:"same-origin",signal:controller.signal});
    if(response.status===401||response.status===403){failures++;setState(failures<4?"reconnecting":"paused");schedule(Math.min(MAX_BACKOFF_MS,1500*failures));return}
    if(!response.ok)throw Error("UPDATE_POLL_FAILED");
    const data=await response.json() as PollResult;cursor=data.cursor;failures=0;setState("current");
    if(data.resetRequired||data.events.length||Date.now()-lastRecovery>=RECOVERY_MS){lastRecovery=Date.now();router.refresh()}
    schedule(data.hasMore?50:data.pollAfterMs||POLL_MS);
   }catch{if(controller.signal.aborted||stopped)return;failures++;setState(failures>2?"paused":"reconnecting");schedule(Math.min(MAX_BACKOFF_MS,POLL_MS*2**Math.min(failures,3)))}
  };
  const wake=()=>{if(document.visibilityState==="visible"&&navigator.onLine){if(timer)clearTimeout(timer);failures=0;setState("reconnecting");window.dispatchEvent(new Event("ajaleye-connectivity-restored"));void poll()}else if(!navigator.onLine)setState("offline")};
  window.addEventListener("online",wake);window.addEventListener("offline",wake);document.addEventListener("visibilitychange",wake);void poll();
  return()=>{stopped=true;if(timer)clearTimeout(timer);abort.current?.abort();window.removeEventListener("online",wake);window.removeEventListener("offline",wake);document.removeEventListener("visibilitychange",wake)};
 },[pathname,router,scope]);
 const label=state==="current"?"Updates current":state==="offline"?scope==="kitchen"?"Offline — Kitchen saves unavailable":"Offline — saved records retained":state==="paused"?"Updates paused — retrying":state==="checking"?"Checking updates…":"Reconnecting updates…";
 return <span className={`portal-update-state ${state}`} role="status" aria-live="polite">{label}</span>;
}
