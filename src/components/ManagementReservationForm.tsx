"use client";

import { PersonNameInput } from "@/components/PersonNameInput";
import { useState, type FormEvent } from "react";
import {roomDisplayLabel} from "@/lib/hotel-room-types";
import { ReservationDepositFields } from "@/components/ReservationDepositFields";
import { readReservationDeposits } from "@/lib/reservation-deposits";
import { useRouter } from "next/navigation";

type Room = { id: string; number: string; displayName?: string | null; status: string; rateMinor:number; roomType: { name: string } };

export function ManagementReservationForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [selected,setSelected]=useState<string[]>([]);
  const [checkIn,setCheckIn]=useState("");
  const [checkOut,setCheckOut]=useState("");
  const nights=(Date.parse(checkOut)-Date.parse(checkIn))/86_400_000;
  const selectedRooms=rooms.filter(room=>selected.includes(room.id));
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function start() {
    setOpen(true);
    setSelected([]);setCheckIn("");setCheckOut("");
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/api/management/reservations", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setRooms(result.rooms);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load rooms.");
    } finally { setPending(false); }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const roomIds = form.getAll("roomIds");
    if (!roomIds.length) { setMessage("Select at least one room."); return; }
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/api/management/reservations", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...Object.fromEntries(form), roomIds,deposits:readReservationDeposits(form,selectedRooms,nights) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setOpen(false);
      setMessage(`Reservation saved. ${result.references.join(", ")}`);
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save reservation.");
    } finally { setPending(false); }
  }

  return <section className="management-reservation">
    {!open && <button className="management-reservation-primary" type="button" onClick={() => void start()}>New Reservation</button>}
    {open && <form onSubmit={save}>
      <h2>New Reservation</h2>
      <fieldset disabled={pending}>
        <label>Guest name<PersonNameInput name="name" required minLength={2} maxLength={120}/></label>
        <label>Phone<input name="phone" type="tel" required minLength={7} maxLength={30}/></label>
        <label>Check-in<input name="checkIn" type="date" value={checkIn} onChange={event=>setCheckIn(event.target.value)} required/></label>
        <label>Check-out<input name="checkOut" type="date" value={checkOut} onChange={event=>setCheckOut(event.target.value)} required/></label>
        <fieldset className="management-reservation-rooms">
          <legend>Rooms</legend>
          {rooms.map(room => <label key={room.id}><input type="checkbox" name="roomIds" value={room.id} checked={selected.includes(room.id)} onChange={event=>setSelected(current=>event.target.checked?[...current,room.id]:current.filter(id=>id!==room.id))} disabled={room.status === "OCCUPIED"||room.rateMinor<=0}/> {roomDisplayLabel(room.number, room.displayName)} · {room.roomType.name}{room.status === "OCCUPIED" && " · Occupied"}</label>)}
          {!rooms.length && !pending && <p>No bookable rooms loaded.</p>}
        </fieldset>
        {nights>0&&<ReservationDepositFields rooms={selectedRooms.map(room=>({...room,label:roomDisplayLabel(room.number,room.displayName)}))} nights={nights}/>}
        <button className="management-reservation-primary" disabled={!selectedRooms.length||!(nights>0)}>Record Payment &amp; Reserve</button>
        <button type="button" onClick={() => { setOpen(false); setMessage(""); }}>Cancel</button>
      </fieldset>
      {pending && <p role="status">Please wait…</p>}
    </form>}
    {message && <p role="status">{message}</p>}
  </section>;
}
