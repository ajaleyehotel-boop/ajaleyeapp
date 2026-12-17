"use client";
import {usePathname,useRouter} from "next/navigation";
import {useEffect,useRef,useState} from "react";

type Scope="staff"|"kitchen"|"manager"|"owner";
type PollResult={cursor:string;events:{id:string;cursor:string}[];resetRequired:boolean;hasMore:boolean;pollAfterMs:number};
type ConnectionState="checking"|"current"|"reconnecting"|"offline"|"paused";
const POLL_MS=5000,RECOVERY_MS=60000,MAX_BACKOFF_MS=30000,RENEW_INTERVAL_MS=12*60*60*1000;

export function LivePortalUpdates({scope}:{scope:Scope}){
 const router=useRouter(),pathname=usePathname(),[state,setState]=useState<ConnectionState>("checking"),abort=useRef<AbortController|null>(null);
 const signingIn=pathname.endsWith("/login");
 useEffect(()=>{let stopped=false,timer:ReturnType<typeof setTimeout>|null=null,cursor:string|null=null,failures=0,lastRecovery=Date.now(),pendingRefresh=false;
  if(signingIn)return;
  const schedule=(ms:number)=>{if(!stopped)timer=setTimeout(()=>void poll(),ms)};
  const poll=async()=>{
   if(stopped)return;
   if(!navigator.onLine){setState("offline");return}
   if(document.visibilityState!=="visible")return;
   abort.current?.abort();const controller=new AbortController();abort.current=controller;
   try{
    const query=new URLSearchParams({scope});if(cursor)query.set("cursor",cursor);
    const response=await fetch(`/api/updates?${query}`,{cache:"no-store",credentials:"same-origin",signal:controller.signal});
    if(response.status===401||response.status===403){failures++;setState(failures<4?"reconnecting":"paused");schedule(Math.min(MAX_BACKOFF_MS,POLL_MS*2**Math.min(failures,3)));return}
    if(!response.ok)throw Error("UPDATE_POLL_FAILED");
    const data=await response.json() as PollResult;
    if(controller.signal.aborted||stopped)return;
    const hadCursor=cursor!==null;
    cursor=data.cursor;failures=0;setState("current");
    pendingRefresh=pendingRefresh||Boolean((!hadCursor&&scope==="kitchen")||(hadCursor&&data.resetRequired)||data.events.length||Date.now()-lastRecovery>=RECOVERY_MS);
    if(pendingRefresh&&!data.hasMore){
     pendingRefresh=false;lastRecovery=Date.now();router.refresh();
    }
    schedule(data.hasMore?50:data.pollAfterMs||POLL_MS);
   }catch{if(controller.signal.aborted||stopped)return;failures++;setState(failures>2?"paused":"reconnecting");schedule(Math.min(MAX_BACKOFF_MS,POLL_MS*2**Math.min(failures,3)))}
  };
  const wake=()=>{
   if(timer)clearTimeout(timer);
   abort.current?.abort();
   if(!navigator.onLine){setState("offline");return}
   if(document.visibilityState!=="visible")return;
   failures=0;
   window.dispatchEvent(new Event("ajaleye-connectivity-restored"));void poll();
  };
  window.addEventListener("online",wake);window.addEventListener("offline",wake);document.addEventListener("visibilitychange",wake);
  schedule(1200);
  return()=>{stopped=true;if(timer)clearTimeout(timer);abort.current?.abort();window.removeEventListener("online",wake);window.removeEventListener("offline",wake);document.removeEventListener("visibilitychange",wake)};
 },[router,scope,signingIn]);
 useEffect(()=>{
  if(signingIn)return;
  const controller=new AbortController();
  let renewedAt=0;
  const renew=()=>{
   if(!navigator.onLine||document.visibilityState!=="visible"||Date.now()-renewedAt<RENEW_INTERVAL_MS)return;
   renewedAt=Date.now();
   void fetch(`/api/session/renew?portal=${scope}`,{cache:"no-store",signal:controller.signal}).then(response=>{
    if(!response.ok)renewedAt=0;
   }).catch(()=>{renewedAt=0;});
  };
  const initial=setTimeout(renew,10000);
  const timer=setInterval(renew,RENEW_INTERVAL_MS);
  window.addEventListener("online",renew);
  document.addEventListener("visibilitychange",renew);
  return()=>{
   clearTimeout(initial);clearInterval(timer);controller.abort();
   window.removeEventListener("online",renew);document.removeEventListener("visibilitychange",renew);
  };
 },[scope,signingIn]);
 const label=state==="current"?"Updates current":state==="offline"?scope==="kitchen"?"Offline — Kitchen saves unavailable":"Offline — saved records retained":state==="paused"?"Updates paused — retrying":state==="checking"?"Checking updates…":"Reconnecting updates…";
 return <span className={`portal-update-state ${state}`} role="status" aria-live="polite">{label}</span>;
}
