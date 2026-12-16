"use client";

import {useEffect,useRef,useState} from "react";
import {Volume2,VolumeX} from "lucide-react";

import "./order-alert-sound.css";

const repeatMs=5000;
const alertGain=.28;

type AlertProps = { pending: number; label: string; announcement?: string; ready?: number };

export function OrderAlertSound({pending,label,announcement,ready=0}:AlertProps){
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
 const hasReady=ready>0;
 useEffect(()=>{
  if(!enabled||(!hasPending&&!hasReady))return;
  const speech = typeof window.SpeechSynthesisUtterance === "function" ? window.speechSynthesis : undefined;
  const message = [
   hasPending ? announcement : undefined,
   hasReady ? "Food is ready" : undefined,
  ].filter(Boolean).join(". ");
  const notify=()=>{
   if(audio.current)play(audio.current);
   if(speech && message && !speech.speaking && !speech.pending){
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.lang = "en-NG";
    utterance.volume = 1;
    speech.speak(utterance);
   }
  };
  notify();
  const interval=window.setInterval(notify,repeatMs);
  return()=>{
   window.clearInterval(interval);
   if(message) speech?.cancel();
  };
 },[enabled,hasPending,hasReady,announcement]);

 async function toggle(){
  if(enabled){setEnabled(false);return}
  try{
   const context=audio.current??new AudioContext();
   audio.current=context;
   await context.resume();
   if(context.state!=="running")throw Error("Sound unavailable");
   setError("");
   setEnabled(true);
   if(!hasPending&&!hasReady)play(context);
  }catch{setError("Sound is unavailable on this device.");}
 }

 return <div className="order-alert-control">
  <span role="status">{pending} {label}{ready>0 && ` · ${ready} ready for service`}</span>
  <button type="button" onClick={()=>void toggle()} aria-pressed={enabled}>
   {enabled?<Volume2 size={16}/>:<VolumeX size={16}/>} {enabled?"Mute order alerts":"Enable order alert sound"}
  </button>
  {error&&<small role="alert">{error}</small>}
 </div>;
}
