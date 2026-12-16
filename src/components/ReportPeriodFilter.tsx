"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { salesPeriods } from "@/lib/sales-periods";

export function ReportPeriodFilter({ period, from, to, year, currentYear, receipts, roomFilter, children, action: target }: {
  period: string; from?: string; to?: string; year?: string; currentYear: number; receipts?: string;
  children?: ReactNode; action?: "/owner/reconciliation" | "/owner/reports" | "/owner/staff";
  roomFilter?: { value?: string; options: { id: string; name: string }[] };
}) {
  const [selected, setSelected] = useState(period);
  const [start, setStart] = useState(from ?? "");
  const [end, setEnd] = useState(to ?? "");
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const action = target ?? (roomFilter ? "/owner/hotel" : "/owner/money");
  return <form className="money-period-filter dashboard-period-filter" method="get" action={action}
    onSubmit={event => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      const query = new URLSearchParams();
      for (const [key, value] of values) query.set(key, String(value));
      startTransition(() => router.push(`${action}?${query}`, { scroll: false }));
    }}>
    <fieldset disabled={pending}>
      <label>Period<select name="range" value={selected} onChange={event => setSelected(event.target.value)}>
        {salesPeriods.map(item => <option value={item.key} key={item.key}>{item.label}</option>)}
        <option value="specific-year">Choose a year</option>
        <option value="custom">Custom date range</option>
      </select></label>
      {selected === "custom" && <>
        <label>From<input type="date" name="from" value={start} max={end || undefined} required onChange={event => setStart(event.target.value)}/></label>
        <label>To<input type="date" name="to" value={end} min={start || undefined} required onChange={event => setEnd(event.target.value)}/></label>
      </>}
      {selected === "specific-year" && <label>Year<input type="number" name="year" min="1900" max={currentYear} step="1" defaultValue={year ?? currentYear} required/></label>}
      {roomFilter && <label>Room type<select name="roomType" defaultValue={roomFilter.value ?? ""}>
        <option value="">All room types</option>
        {roomFilter.options.map(type => <option value={type.id} key={type.id}>{type.name}</option>)}
      </select></label>}
      {children}
      {receipts && <input type="hidden" name="receipts" value={receipts}/>}
      <button type="submit">{pending ? "Loading…" : "Apply"}</button>
    </fieldset>
    <span role="status">{pending ? "Updating report…" : ""}</span>
  </form>;
}
