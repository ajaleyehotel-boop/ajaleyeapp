"use client";

import {useEffect,useRef,useState} from "react";
import {Volume2,VolumeX} from "lucide-react";

import "./order-alert-sound.css";

const repeatMs=5000;
const alertGain=.28;

export function OrderAlertSound({pending,label}:{pending:number;label:string}){
 const audio=useRef<AudioContext|null>(null);
 const[enabled,setEnabled]=useState(false);
 const[error,setError]=useState("");

 useEffect(()=>()=>{if(audio.current)void audio.current.close();},[]);

 function play(context:AudioContext){
  if(context.state!=="running")return;
  const now=context.currentTime;
  const oscillator=context.createOscillator();
  const gain=context.createGain();
  oscillator.frequency.setValueAtTime(660,now);
  oscillator.frequency.setValueAtTime(880,now+.18);
  gain.gain.setValueAtTime(.001,now);
  gain.gain.linearRampToValueAtTime(alertGain,now+.015);
  gain.gain.setValueAtTime(alertGain,now+.31);
  gain.gain.exponentialRampToValueAtTime(.001,now+.42);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now+.42);
  oscillator.onended=()=>{oscillator.disconnect();gain.disconnect()};
 }

 const hasPending=pending>0;
 useEffect(()=>{
  if(!enabled||!hasPending)return;
  const notify=()=>{if(audio.current)play(audio.current)};
  notify();
  const interval=window.setInterval(notify,repeatMs);
  return()=>window.clearInterval(interval);
 },[enabled,hasPending]);

 async function toggle(){
  if(enabled){setEnabled(false);return}
  try{
   const context=audio.current??new AudioContext();
   audio.current=context;
   await context.resume();
   if(context.state!=="running")throw Error("Sound unavailable");
   setError("");
   setEnabled(true);
   if(!hasPending)play(context);
  }catch{setError("Sound is unavailable on this device.");}
 }

 return <div className="order-alert-control">
  <span role="status">{pending} {label}</span>
  <button type="button" onClick={()=>void toggle()} aria-pressed={enabled}>
   {enabled?<Volume2 size={16}/>:<VolumeX size={16}/>} {enabled?"Mute order alerts":"Enable order alert sound"}
  </button>
  {error&&<small role="alert">{error}</small>}
 </div>;
}
