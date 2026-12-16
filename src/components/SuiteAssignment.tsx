"use client";

import {useEffect,useState,type FormEvent} from "react";
import {useRouter} from "next/navigation";

type AssignmentOptions={
  rooms:{id:string;number:string}[];
  reservations:{id:string;reference:string;roomId:string;room:{number:string}}[];
};
const endpoint="/api/management/suite-assignment";

export function SuiteAssignment(){
  const router=useRouter();
  const [options,setOptions]=useState<AssignmentOptions|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");

  useEffect(()=>{
    const controller=new AbortController();
    void fetch(endpoint,{signal:controller.signal}).then(async response=>{
      if(!response.ok)throw new Error();
      const data=await response.json();
      if(!controller.signal.aborted)setOptions(data);
    }).catch(()=>{if(!controller.signal.aborted)setMessage("Couldn’t load suite assignments.");});
    return ()=>controller.abort();
  },[]);

  async function assign(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const {roomId,reservationId}=Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setMessage("");
    try{
      const response=await fetch(endpoint,{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({roomId,reservationId}),
      });
      const result=await response.json();
      if(!response.ok){
        setMessage(result.error);
        return;
      }
      setOptions(current=>current&&({
        ...current,reservations:current.reservations.map(stay=>stay.id===reservationId
          ? {...stay,roomId:String(roomId),room:{number:result.room}} : stay),
      }));
      setMessage(`Reservation assigned to Suite ${result.room}.`);
      router.refresh();
    }catch{
      setMessage("Couldn’t confirm the assignment. Try again.");
    }finally{
      setBusy(false);
    }
  }

  return <section className="mgr-upcoming room-configuration-editor">
    <header><div><h2>Assign a Suite</h2><p>Move a confirmed reservation to a suite before lodging payment or check-in.</p></div></header>
    {options&&(options.rooms.length&&options.reservations.length
      ? <form className="room-config-grid" onSubmit={assign}>
        <label>Reservation<select name="reservationId" defaultValue="" required disabled={busy}>
          <option value="" disabled>Choose a reservation</option>
          {options.reservations.map(stay=><option key={stay.id} value={stay.id}>{stay.reference} · Room {stay.room.number}</option>)}
        </select></label>
        <label>Suite<select name="roomId" defaultValue={options.rooms.length===1?options.rooms[0].id:""} required disabled={busy}>
          <option value="" disabled>Choose a suite</option>
          {options.rooms.map(room=><option key={room.id} value={room.id}>{room.number === "Suite" ? "Suite" : `Suite ${room.number}`}</option>)}
        </select></label>
        <button disabled={busy}>{busy?"Assigning…":"Assign Suite"}</button>
      </form>
      : <p>{options.rooms.length?"No eligible confirmed reservations.":"No suite currently available. Check room type and status."}</p>)}
    {message&&<p role="status">{message}</p>}
  </section>;
}
