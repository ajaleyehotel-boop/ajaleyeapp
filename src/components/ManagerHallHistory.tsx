"use client";

import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { hallPeriodBounds, hallPeriods } from "@/lib/hall-period";
import type { ManagerHallHistoryRow } from "@/lib/manager-hall";
import { formatHallBookingWindow, formatLagosHallDate } from "@/lib/manager-hall-calendar";
import { HallRefundAction } from "./HallBookingActions";

const currency = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" });
const eventPeriods = ["all", "yesterday", "today", "week", "lastWeek", "lastMonth", "custom"] as const;
type EventPeriod = typeof eventPeriods[number];

export function ManagerHallHistory({ rows, connected, showRate, now }: {
  rows: ManagerHallHistoryRow[];
  connected: boolean;
  showRate: boolean;
  now: number;
}) {
  const [event, setEvent] = useState("");
  const [period, setPeriod] = useState<EventPeriod>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const bounds = hallPeriodBounds(period, from, to, new Date(now));
  const end = bounds && (period === "week" ? bounds.start.getTime() + 7 * 86_400_000 : bounds.end.getTime());
  const query = event.trim().toLowerCase();
  const matches = rows.filter(row =>
    row.eventName.toLowerCase().includes(query) &&
    (bounds === undefined || (bounds !== null && end != null &&
      Date.parse(row.startsAt) < end && Date.parse(row.endsAt) > bounds.start.getTime())),
  );

  return (
    <section className="mh-panel mh-booking-history" aria-labelledby="hall-history-heading">
      <header><CalendarDays/><h2 id="hall-history-heading">Booking History</h2></header>
      <div className="mh-history-filters">
        <label>Event name<input type="search" value={event} onChange={e => setEvent(e.target.value)} /></label>
        <label>Event date<select value={period} onChange={e => setPeriod(e.target.value as EventPeriod)}>
          {eventPeriods.map(value => <option key={value} value={value}>
            {value === "custom" ? "Custom" : value === "all" ? "All dates" : hallPeriods[value]}
          </option>)}
        </select></label>
        {period === "custom" && <>
          <label>From date<input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
          <label>To date (optional)<input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></label>
        </>}
      </div>
      <div className="mh-history-table" tabIndex={0} role="region" aria-label="Hall booking records">
        <table>
          <thead><tr>
            <th scope="col">Reference</th>
            <th scope="col">Event name</th>
            <th scope="col">Client name</th>
            <th scope="col">Client phone</th>
            <th scope="col">Hall</th>
            <th scope="col">Booking dates</th>
            <th scope="col">Days</th>
            {showRate && <><th scope="col">Agreed rate per day</th><th scope="col">Amount paid</th></>}
            <th scope="col">Status</th>
            {showRate && <><th scope="col">Rental Agreement</th><th scope="col">Refunds (amount and date)</th></>}
          </tr></thead>
          <tbody>
            {matches.map(row => {
              const remainingMinor = (row.paidMinor ?? 0) - row.refunds.reduce((total, refund) => total + refund.amountMinor, 0);
              return <tr key={row.id}>
              <td>{row.reference}</td>
              <td>{row.eventName}</td>
              <td>{row.clientName}</td>
              <td>{row.clientPhone ?? "—"}</td>
              <td>{row.hall}</td>
              <td>{formatHallBookingWindow(row.startsAt, row.endsAt)}</td>
              <td>{row.days}</td>
              {showRate && <td>{row.dailyRateMinor === null ? "—" : currency.format(row.dailyRateMinor / 100)}</td>}
              {showRate && <td>{row.paidMinor === null ? "—" : currency.format(row.paidMinor / 100)}</td>}
              <td>{row.status[0] + row.status.slice(1).toLowerCase()}</td>
              {showRate && <td>{row.clientEmail && <small>{row.clientEmail}</small>}
                {row.status === "CANCELLED" ? "—" : row.clientEmail ? "Awaiting approved template" : "Client email needed"}
              </td>}
              {showRate && <td>
                {row.refunds.map(refund => <div key={refund.id}>
                  {currency.format(refund.amountMinor / 100)} · {formatLagosHallDate(refund.date)}
                </div>)}
                {row.status === "CANCELLED" && remainingMinor > 0
                  ? <HallRefundAction bookingId={row.id} version={row.version} remainingMinor={remainingMinor}/>
                  : !row.refunds.length && "—"}
              </td>}
            </tr>;
            })}
            {!matches.length && <tr><td colSpan={showRate ? 12 : 8}>
              {!connected ? "Booking history is unavailable." : bounds === null ? "Choose a valid date or date range." : rows.length ? "No bookings match these filters." : "No bookings recorded yet."}
            </td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
