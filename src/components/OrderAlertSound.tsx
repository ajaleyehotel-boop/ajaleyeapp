"use client";

import Link from "next/link";
import {useEffect,useRef,useState} from "react";
import {Volume2,VolumeX} from "lucide-react";

import "./order-alert-sound.css";

const repeatMs=5000;
const alertGain=.28;
const priorityGain=.75;

type AlertProps = { pending: number; label: string; announcement?: string; announcementAudio?: string;
 ready?: number; priorityReady?: boolean; priorityPending?: boolean; pendingKey?: string };

export function OrderAlertSound({pending,label,announcement,announcementAudio,ready=0,priorityReady=false,priorityPending=false,pendingKey}:AlertProps){
 const audio=useRef<AudioContext|null>(null);
 const[enabled,setEnabled]=useState(false);
 const[unlocked,setUnlocked]=useState(false);
 const[error,setError]=useState("");
 const[recording,setRecording]=useState<{url:string;buffer:AudioBuffer|null}>();
 const clip=recording?.url===announcementAudio?recording?.buffer:undefined;

 useEffect(()=>()=>{if(audio.current){void audio.current.close();audio.current=null;}},[]);

 useEffect(()=>{
  const context=audio.current;
  if(!unlocked||!announcementAudio||!context)return;
  let disposed=false;
  const controller=new AbortController();
  const timeout=window.setTimeout(()=>{
   controller.abort();
   if(!disposed)setRecording({url:announcementAudio,buffer:null});
  },3000);
  void (async()=>{
   try{
    const response=await fetch(announcementAudio,{signal:controller.signal});
    if(!response.ok)throw Error("Announcement unavailable");
    const buffer=await context.decodeAudioData(await response.arrayBuffer());
    if(!disposed&&!controller.signal.aborted)setRecording({url:announcementAudio,buffer});
   }catch{
    if(!disposed)setRecording({url:announcementAudio,buffer:null});
   }finally{
    window.clearTimeout(timeout);
   }
  })();
  return()=>{
   disposed=true;
   window.clearTimeout(timeout);
   controller.abort();
  };
 },[unlocked,announcementAudio]);

 function play(context:AudioContext, volume=alertGain){
  if(context.state!=="running")return;
  const now=context.currentTime;
  const oscillator=context.createOscillator();
  const gain=context.createGain();
  oscillator.frequency.setValueAtTime(660,now);
  oscillator.frequency.setValueAtTime(880,now+.18);
  gain.gain.setValueAtTime(.001,now);
  gain.gain.linearRampToValueAtTime(volume,now+.015);
  gain.gain.setValueAtTime(volume,now+.31);
  gain.gain.exponentialRampToValueAtTime(.001,now+.42);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now+.42);
  oscillator.onended=()=>{oscillator.disconnect();gain.disconnect()};
 }

 const hasPending=pending>0;
 const hasReady=ready>0;
 const priorityAlert = (priorityReady && hasReady) || (priorityPending && hasPending);
 const shouldPlay = enabled || (priorityAlert && unlocked);
 useEffect(()=>{
  if(!shouldPlay||(!hasPending&&!hasReady)||(hasPending&&announcementAudio&&clip===undefined))return;
  const speech = typeof window.SpeechSynthesisUtterance === "function" ? window.speechSynthesis : undefined;
  const message = [
   hasPending ? announcement : undefined,
   hasReady ? "Food is ready" : undefined,
  ].filter(Boolean).join(". ");
  let playingClip:AudioBufferSourceNode|null=null;
  let spoke=false;
  const notify=()=>{
   const context=audio.current;
   if(hasPending&&clip&&context?.state==="running"){
    if(playingClip)return;
    const source=context.createBufferSource();
    source.buffer=clip;
    source.connect(context.destination);
    playingClip=source;
    source.onended=()=>{
     source.disconnect();
     if(playingClip===source)playingClip=null;
    };
    source.start();
    return;
   }
   if(audio.current)play(audio.current, priorityAlert ? priorityGain : alertGain);
   if(speech && message && !speech.speaking && !speech.pending){
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.lang = "en-NG";
    utterance.volume = 1;
    spoke=true;
    speech.speak(utterance);
   }
  };
  notify();
  const interval=window.setInterval(notify,repeatMs);
  return()=>{
   window.clearInterval(interval);
   if(playingClip){playingClip.stop();playingClip=null;}
   if(spoke)speech?.cancel();
  };
 },[shouldPlay,hasPending,hasReady,announcement,announcementAudio,clip,priorityAlert,pendingKey]);

 async function unlock(){
  try{
   const context=audio.current??new AudioContext();
   audio.current=context;
   await context.resume();
   if(context.state!=="running")throw Error("Sound unavailable");
   setError("");
   setUnlocked(true);
   return context;
  }catch{setError("Tap Enable alert sound to allow audio on this device.");return null}
 }

 useEffect(()=>{
  if((!priorityReady&&!priorityPending)||unlocked)return;
  const activate=()=>{void unlock()};
  window.addEventListener("pointerup",activate);
  window.addEventListener("keydown",activate);
  return()=>{
   window.removeEventListener("pointerup",activate);
   window.removeEventListener("keydown",activate);
  };
 },[priorityReady,priorityPending,unlocked]);

 async function toggle(){
  if(enabled){setEnabled(false);return}
  const context=await unlock();
  if(context){
   setEnabled(true);
   if(!hasPending&&!hasReady)play(context);
  }
 }

 if(priorityReady) return hasReady ? <aside className="order-alert-priority" aria-label="Food ready">
  <Link href="/staff/orders"><Volume2 size={16}/> {ready} {ready === 1 ? "order" : "orders"} ready for service</Link>
  {!unlocked && <button type="button" onClick={()=>void unlock()}>Enable alert sound</button>}
  {error && !unlocked && <small role="status">{error}</small>}
 </aside> : null;

 return <div className="order-alert-control">
  <span role="status">{pending} {label}{ready>0 && ` · ${ready} ready for service`}</span>
  {priorityPending ? unlocked ? <span><Volume2 size={16}/> Alert sound on</span>
    : <button type="button" onClick={()=>void unlock()}><VolumeX size={16}/> Enable order alert sound</button>
    : <button type="button" onClick={()=>void toggle()} aria-pressed={enabled}>
      {enabled?<Volume2 size={16}/>:<VolumeX size={16}/>} {enabled?"Mute order alerts":"Enable order alert sound"}
    </button>}
  {error&&<small role="alert">{error}</small>}
 </div>;
}
