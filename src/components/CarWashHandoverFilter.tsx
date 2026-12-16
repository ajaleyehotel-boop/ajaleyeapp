"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { CarWashHandoverHistory } from "@/lib/car-wash-handover";
import type { CarWashPortal } from "@/lib/car-wash-policy";
import { businessRangeBounds } from "@/lib/date-range";
import { orderDateKey } from "@/lib/staff-order-view";
import styles from "./CarWashPortal.module.css";

const options = { today: "Today", yesterday: "Yesterday", lastWeek: "Last week", month: "This month", custom: "Custom" } as const;
type Filter = keyof typeof options;
type Range = { from: string; to: string };
const asDay = (date: Date) => orderDateKey(date.toISOString());

function rangeFor(filter: Filter): Range | null {
  if (filter === "custom") return null;
  const bounds = businessRangeBounds(filter === "lastWeek" ? "week" : filter);
  if (filter === "lastWeek") {
    return { from: asDay(new Date(bounds.start.getTime() - 7 * 86_400_000)), to: asDay(new Date(bounds.start.getTime() - 1)) };
  }
  return { from: asDay(bounds.start), to: asDay(new Date(bounds.end.getTime() - 1)) };
}

export function CarWashHandoverFilter({ portal, day, loading, refreshKey, onDay, onDetailVisibility, formatMoney }: {
  portal: CarWashPortal; day: string; loading: boolean; refreshKey: string;
  onDay: (day: string) => void; onDetailVisibility: (visible: boolean) => void; formatMoney: (minor: number) => string;
}) {
  const [filter, setFilter] = useState<Filter>("today");
  const [range, setRange] = useState<Range | null>(null);
  const [rows, setRows] = useState<CarWashHandoverHistory | null>(null);
  const [error, setError] = useState("");
  const [[from, to], setCustom] = useState<[string, string]>(["", ""]);
  const today = asDay(new Date());

  useEffect(() => {
    if (!range) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ portal, handoverFrom: range.from, handoverTo: range.to });
    void fetch(`/api/car-wash?${params}`, { signal: controller.signal }).then(async response => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      if (!controller.signal.aborted) setRows(body.rows);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load handovers.");
    });
    return () => controller.abort();
  }, [portal, range, refreshKey]);

  function changeFilter(next: Filter) {
    setFilter(next);
    setError("");
    setRows(null);
    const nextRange = rangeFor(next);
    if (next === "today" || next === "yesterday") {
      setRange(null);
      onDay(nextRange!.from);
      onDetailVisibility(true);
    } else {
      setRange(nextRange);
      onDetailVisibility(false);
    }
  }

  function applyCustom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setRows(null);
    setRange({ from, to });
    onDetailVisibility(false);
  }

  return <>
    <div className={`${styles.registerHeading} ${styles.handoverFilter}`}>
      <h2>Daily handover</h2>
      <select aria-label="Filter handovers by date" value={filter} disabled={loading} onChange={event => changeFilter(event.target.value as Filter)}>
        {Object.entries(options).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </div>
    {filter === "custom" && <form className={styles.handoverRange} onSubmit={applyCustom}>
      <label>From <input type="date" value={from} max={to || today} onChange={event => setCustom([event.target.value, to])} required/></label>
      <label>To <input type="date" value={to} min={from || undefined} max={today} onChange={event => setCustom([from, event.target.value])} required/></label>
      <button type="submit">Apply</button>
    </form>}
    {range && <div className={styles.handoverScroll}>
      <table className={styles.registerTable} aria-label="Daily handover history">
        <thead><tr>{["Date", "Cash received", "Transfer and POS", "Till purchases", "Cash due", "Status"].map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>{rows?.length ? rows.map(row => <tr key={row.day}>
          <th scope="row"><button type="button" disabled={loading} aria-pressed={day === row.day} onClick={() => { onDay(row.day); onDetailVisibility(true); }}>{row.day}</button></th>
          <td>{formatMoney(row.cashMinor)}</td><td>{formatMoney(row.nonCashMinor)}</td><td>{formatMoney(row.tillCostsMinor)}</td>
          <td>{formatMoney(Math.max(0, row.cashMinor - row.tillCostsMinor))}</td>
          <td>{row.receivedMinor !== null ? "Confirmed" : row.countedMinor !== null ? "Submitted" : "Open"}</td>
        </tr>) : <tr><td colSpan={6}>{error || (rows ? "No handovers or till activity in this range." : "Loading handovers…")}</td></tr>}</tbody>
      </table>
    </div>}
  </>;
}
