"use client";

import {useEffect,useState,type FormEvent} from "react";
import {useRouter} from "next/navigation";
import {SuiteAssignment} from "@/components/SuiteAssignment";
import {roomDisplayLabel} from "@/lib/hotel-room-types";

type Room={number:string;typeName:string;displayName?:string|null};
type Configuration={rooms:Room[];roomTypes:string[];ratesMinor:Record<string,number>;canEditNames?:boolean};
const newTypeOption = "__new_room_type__";

export function RoomConfigurationEditor(){
 const router=useRouter();
 const[revision,setRevision]=useState(0);
 const[config,setConfig]=useState<Configuration|null>(null);
 const[loadError,setLoadError]=useState("");
 const[messages,setMessages]=useState({rates:"",types:""});
 const[editing,setEditing]=useState({rates:false,types:false});
 const[saving,setSaving]=useState<"rates"|"types"|null>(null);
 const[customTypes,setCustomTypes]=useState<{name:string;rateMinor:number}[]>([]);
 const[newType,setNewType]=useState<{room:string;name:string;rate:string}|null>(null);
 const typeOptions=[...(config?.roomTypes??[]),...customTypes.map(type=>type.name)];

 useEffect(()=>{
  void fetch("/api/management/room-configuration",{cache:"no-store"}).then(async response=>{
   const body=await response.json();
   if(!response.ok)throw Error(body.error);
   setConfig(body);
  }).catch(error=>setLoadError(error instanceof Error?error.message:"Room configuration is unavailable."));
 },[]);

 async function save(section:"rates"|"types",method:"PUT"|"PATCH",data:object,onSaved?:()=>void){
  setSaving(section);
  setMessages(previous=>({...previous,[section]:""}));
  try{
   const response=await fetch("/api/management/room-configuration",{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
   const body=await response.json();
   if(!response.ok)throw Error(body.error);
   onSaved?.();
   setEditing(previous=>({...previous,[section]:false}));
   setMessages(previous=>({...previous,[section]:section==="rates"?"Nightly room rates saved.":"Room types saved."}));
   if(section==="types")setRevision(value=>value+1);
   router.refresh();
  }catch(error){setMessages(previous=>({...previous,[section]:error instanceof Error?error.message:"Room configuration could not be saved."}))}
  finally{setSaving(null)}
 }

 function setRoomType(number:string,typeName:string){
  setConfig(previous=>previous&&({...previous,rooms:previous.rooms.map(room=>room.number===number?{...room,typeName}:room)}));
 }

 function addCustomType(){
  if(!newType)return;
  const name=newType.name.trim();
  const rateMinor=Math.round(Number(newType.rate)*100);
  if(!name||name.length>60||name===newTypeOption||!Number.isSafeInteger(rateMinor)||rateMinor<=0){
   setMessages(previous=>({...previous,types:"Enter a room type name and a positive nightly rate."}));
   return;
  }
  const existing=typeOptions.find(type=>type.toLowerCase()===name.toLowerCase());
  if(!existing)setCustomTypes(previous=>[...previous,{name,rateMinor}]);
  setRoomType(newType.room,existing??name);
  setNewType(null);
  setMessages(previous=>({...previous,types:""}));
 }

 function saveTypes(){
  if(!config||newType)return;
  const used=customTypes.filter(type=>config.rooms.some(room=>room.typeName===type.name));
  const rooms=config.rooms.map(({number,typeName,displayName})=>({
   number,typeName,...(config.canEditNames?{displayName:displayName?.trim()??""}:{}),
  }));
  void save("types","PATCH",{rooms,customTypes:used},()=>{
   setConfig(previous=>previous&&({
    ...previous,
    roomTypes:[...previous.roomTypes,...used.map(type=>type.name)],
    ratesMinor:{...previous.ratesMinor,...Object.fromEntries(used.map(type=>[type.name,type.rateMinor]))},
   }));
   setCustomTypes([]);
  });
 }

 function saveRates(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!config||!editing.rates||saving)return;
  const fields=new FormData(event.currentTarget);
  const ratesMinor=Object.fromEntries(config.roomTypes.map(name=>[name,Math.round(Number(fields.get(name))*100)]));
  void save("rates","PUT",{ratesMinor});
 }

 function edit(section:"rates"|"types"){
  setEditing(previous=>({...previous,[section]:true}));
  setMessages(previous=>({...previous,[section]:""}));
 }

 return <>
  <section id="room-configuration" className="mgr-upcoming room-configuration-editor">
   <h2>Nightly Room Rates</h2>
   {config&&<form onSubmit={saveRates}>
    <div className="room-config-grid">
     {config.roomTypes.map(name=><label key={name}><b>{name} (₦ per night)</b>
      <input name={name} type="number" min="0.01" step="0.01" required readOnly={!editing.rates||saving==="rates"} defaultValue={config.ratesMinor[name]/100}/>
     </label>)}
    </div>
    {editing.rates
     ? <button key="save" type="submit" disabled={!!saving}>{saving==="rates"?"Saving…":"Save nightly rates"}</button>
     : <button key="edit" type="button" disabled={!!saving} onClick={()=>edit("rates")}>Edit nightly rates</button>}
   </form>}
   {(loadError||messages.rates)&&<p role="status">{loadError||messages.rates}</p>}
  </section>
  <section className="mgr-upcoming room-configuration-editor">
   <header><h2>Room Type Configuration</h2>{editing.types
    ? <button type="button" disabled={!!saving||!!newType||!config?.rooms.length||config.rooms.some(room=>!room.typeName)}
      onClick={saveTypes}>{saving==="types"?"Saving…":"Save room types"}</button>
    : <button type="button" disabled={!!saving||!config?.rooms.length} onClick={()=>edit("types")}>Edit room types</button>}</header>
   <div className="room-config-grid">{config?.rooms.map(room=><div key={room.number}>
    <label><b>{roomDisplayLabel(room.number,editing.types?undefined:room.displayName)}</b>
    <select aria-label={`Room ${room.number} type`} value={newType?.room===room.number?newTypeOption:room.typeName} disabled={!editing.types||saving==="types"||(!!newType&&newType.room!==room.number)}
     onChange={event=>{
      const typeName=event.target.value;
      if(typeName===newTypeOption)setNewType({room:room.number,name:"",rate:String(config.ratesMinor[room.typeName]/100||"")});
      else{setNewType(null);setRoomType(room.number,typeName);}
     }}>
     <option value="">Select room type</option>{typeOptions.map(type=><option key={type}>{type}</option>)}
     {editing.types&&<option value={newTypeOption}>Add custom room type…</option>}
    </select></label>
    {editing.types&&config.canEditNames&&<label>Display name
     <input aria-label={`Display name for ${roomDisplayLabel(room.number)}`} maxLength={60}
      placeholder={roomDisplayLabel(room.number)} disabled={!!saving}
      value={room.displayName??""}
      onChange={event=>{
       const displayName=event.target.value;
       setConfig(previous=>previous&&({...previous,rooms:previous.rooms.map(row=>row.number===room.number?{...row,displayName}:row)}));
      }}/>
    </label>}
   </div>)}</div>
   {newType&&<div className="room-config-grid">
    <label>New type for Room {newType.room}<input autoFocus maxLength={60} value={newType.name} onChange={event=>setNewType({...newType,name:event.target.value})}/></label>
    <label>Initial nightly rate (₦)<input type="number" min="0.01" step="0.01" value={newType.rate} onChange={event=>setNewType({...newType,rate:event.target.value})}/></label>
    <div><button type="button" onClick={addCustomType}>Use room type</button> <button type="button" onClick={()=>setNewType(null)}>Cancel</button></div>
   </div>}
   {messages.types&&<p role="status">{messages.types}</p>}
  </section>
  <SuiteAssignment key={revision}/>
 </>;
}
