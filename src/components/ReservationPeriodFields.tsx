"use client";

import { useState } from "react";
import { reservationPeriods } from "@/lib/reservation-dates";

export function ReservationPeriodFields({ period, date, from, to, year }: {
  period: string; date?: string; from?: string; to?: string; year?: string;
}) {
  const [selected, setSelected] = useState(period);
  const [start, setStart] = useState(from ?? "");
  const [end, setEnd] = useState(to ?? "");
  return <>
    <label className="reservation-calendar">Check-in period<select name="period" value={selected} onChange={event => setSelected(event.target.value)}>
      {reservationPeriods.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
      <option value="date">Specific date</option>
      <option value="specific-year">Specific year</option>
      <option value="custom">Custom date range</option>
    </select></label>
    {selected === "date" && <label className="reservation-calendar">Check-in date<input type="date" name="date" defaultValue={date} required/></label>}
    {selected === "custom" && <>
      <label className="reservation-calendar">From<input type="date" name="from" value={start} max={end || undefined} required onChange={event => setStart(event.target.value)}/></label>
      <label className="reservation-calendar">To<input type="date" name="to" value={end} min={start || undefined} required onChange={event => setEnd(event.target.value)}/></label>
    </>}
    {selected === "specific-year" && <label className="reservation-calendar">Year<input type="number" name="year" min="1900" max="9999" defaultValue={year} required/></label>}
  </>;
}
