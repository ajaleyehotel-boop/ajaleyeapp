"use client";

import { useRef, useState, type TouchEvent } from "react";
import type { HallBookingRecord } from "@/lib/hall";
import { hallPeriodBounds, hallPeriods, inHallPeriod, type HallPeriod } from "@/lib/hall-period";
import { formatHallBookingWindow } from "@/lib/manager-hall-calendar";
import { HallBookingActions } from "./HallBookingActions";
import styles from "./HallBookingActions.module.css";

const pageSize = 5;
const money = (minor: number) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(minor / 100);
const date = (value: string) => new Date(value).toLocaleDateString("en-NG", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Africa/Lagos" });
const time = (value: string) => new Date(value).toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });

export function HallBookingRegister({ bookings, halls, now }: {
  bookings: HallBookingRecord[];
  halls: { id: string; name: string }[];
  now: number;
}) {
  const [query, setQuery] = useState("");
  const [hallId, setHallId] = useState("");
  const [period, setPeriod] = useState<HallPeriod>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [upcomingPage, setUpcomingPage] = useState(0);
  const [historyPage, setHistoryPage] = useState(0);
  const needle = query.trim().toLowerCase();
  const matching = bookings.filter(booking =>
    (!hallId || booking.hallId === hallId) &&
    [booking.eventName, booking.clientName, booking.reference, booking.hall].some(value => value.toLowerCase().includes(needle)),
  );
  const upcoming = matching.filter(booking =>
    !["CANCELLED", "COMPLETED"].includes(booking.status) && Date.parse(booking.endsAt) >= now,
  );
  const bounds = hallPeriodBounds(period, from, to, new Date(now));
  const history = matching.filter(booking => inHallPeriod(booking.startsAt, bounds)).reverse();
  const bookingValue = history.reduce((sum, booking) => sum + (booking.status === "CANCELLED" ? 0 : booking.bookingMinor), 0);
  const receipts = matching.flatMap(booking => booking.payments).filter(payment => inHallPeriod(payment.receivedAt, bounds));
  const paymentsReceived = receipts.reduce((sum, payment) => sum + payment.amountMinor, 0);

  function resetPages() {
    setUpcomingPage(0);
    setHistoryPage(0);
  }

  return <>
    <section className="hall-panel hall-bookings">
      <header><h2>Upcoming Bookings</h2></header>
      <div className={styles.form}>
        <label>Search bookings<input type="search" autoComplete="off" value={query} placeholder="Event, client or booking reference"
          onChange={event => { setQuery(event.target.value); resetPages(); }}/></label>
        {halls.length > 1 && <label>Hall<select value={hallId} onChange={event => { setHallId(event.target.value); resetPages(); }}>
          <option value="">All halls</option>{halls.map(hall => <option key={hall.id} value={hall.id}>{hall.name}</option>)}
        </select></label>}
        <a href="#hall-booking-history">Booking history</a>
      </div>
      <BookingTable bookings={upcoming} page={upcomingPage} setPage={setUpcomingPage}
        label="Upcoming bookings" canManage={halls.length === 1} empty="No matching upcoming bookings."/>
    </section>
    <section id="hall-booking-history" className="hall-panel hall-bookings">
      <header><h2>Booking History</h2></header>
      <div className={styles.form}>
        <label>Period<select value={period} onChange={event => { setPeriod(event.target.value as HallPeriod); setHistoryPage(0); }}>
          {Object.entries(hallPeriods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        {period === "custom" && <>
          <label>From date<input type="date" value={from} onChange={event => { setFrom(event.target.value); setHistoryPage(0); }}/></label>
          <label>To date (optional)<input type="date" value={to} min={from || undefined} onChange={event => { setTo(event.target.value); setHistoryPage(0); }}/></label>
        </>}
      </div>
      {bounds !== null && <dl className={styles.periodTotals}>
        <div><dt>Booking value by event date</dt><dd>{money(bookingValue)}</dd></div>
        <div><dt>Payments received by date paid</dt><dd>{money(paymentsReceived)} <small>({receipts.length})</small></dd></div>
      </dl>}
      <BookingTable bookings={history} page={historyPage} setPage={setHistoryPage}
        label="Booking history" canManage={halls.length === 1}
        empty={bounds === null ? "Choose a valid calendar date or range." : "No matching bookings with event dates in this period."}/>
    </section>
  </>;
}

function BookingTable({ bookings, page, setPage, label, canManage, empty }: {
  bookings: HallBookingRecord[];
  page: number;
  setPage: (page: number) => void;
  label: string;
  canManage: boolean;
  empty: string;
}) {
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const last = Math.max(0, Math.ceil(bookings.length / pageSize) - 1);
  const current = Math.min(page, last);
  const offset = current * pageSize;
  const visible = bookings.slice(offset, offset + pageSize);
  function turn(step: number) { setPage(Math.max(0, Math.min(last, current + step))); }

  function startSwipe(event: TouchEvent<HTMLElement>) {
    const touch = event.touches[0];
    const surface = event.currentTarget;
    touchStart.current = event.touches.length === 1 && touch && surface.scrollWidth <= surface.clientWidth
      ? { x: touch.clientX, y: touch.clientY } : null;
  }

  function endSwipe(event: TouchEvent<HTMLElement>) {
    const start = touchStart.current;
    touchStart.current = null;
    const end = event.changedTouches[0];
    if (!start || !end) return;
    const dx = end.clientX - start.x;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(end.clientY - start.y) * 1.4) turn(dx < 0 ? 1 : -1);
  }

  if (!visible.length) return <p className={styles.empty}>{empty}</p>;
  const gestures = { onTouchStart: startSwipe, onTouchEnd: endSwipe, onTouchCancel: () => { touchStart.current = null; } };
  return <>
    <div className="table-scroll" {...gestures}><table aria-label={label}>
      <thead><tr>{["#", "Event / Client", "Hall", "Event dates (WAT)", "Booking Value", "Received", "Balance", "Payment Status", "Booking Status", "Rental Agreement", ...(canManage ? ["Actions"] : [])].map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
      <tbody>{visible.map((booking, index) => {
        const status = booking.receivedMinor === 0 ? "Unpaid" : booking.balanceMinor === 0 ? "Paid" : "Part Paid";
        return <tr key={booking.id}>
          <td>{offset + index + 1}</td>
          <td><b>{booking.eventName}</b><small>{booking.clientName} · {booking.reference}</small>{booking.lastModifiedBy&&<small>{booking.lastModifiedBy}</small>}<small><a href={`/owner/audit?range=all&entity=${encodeURIComponent(booking.id)}`}>Change history</a></small></td>
          <td>{booking.hall}</td>
          <td>{formatHallBookingWindow(booking.startsAt,booking.endsAt)}</td>
          <td>{money(booking.bookingMinor)}</td>
          <td>{money(booking.receivedMinor)}{booking.payments.length > 0 && <details>
            <summary>Payment history ({booking.payments.length})</summary>
            <ul>{booking.payments.map(payment => <li key={payment.reference}>
              <time dateTime={payment.receivedAt}>{date(payment.receivedAt)}{payment.paymentTimeRecorded ? ` · ${time(payment.receivedAt)} WAT` : ""}</time>
              {!payment.paymentTimeRecorded && <small>Time unavailable</small>}
              {" · "}{money(payment.amountMinor)}<small>{payment.reference}</small>
            </li>)}</ul>
          </details>}</td>
          <td>{money(booking.balanceMinor)}</td>
          <td><span className={`hall-payment ${status === "Paid" ? "paid" : status === "Part Paid" ? "partial" : "unpaid"}`}>{status}</span></td>
          <td>{booking.status[0] + booking.status.slice(1).toLowerCase()}</td>
          <td>{booking.clientEmail && <small>{booking.clientEmail}</small>}
            {booking.status === "CANCELLED" ? "—" : booking.clientEmail ? "Awaiting approved template" : "Client email needed"}
          </td>
          {canManage && <td><HallBookingActions booking={booking} editable={["ENQUIRY", "TENTATIVE", "CONFIRMED"].includes(booking.status)
            ? { ...booking, clientPhone: booking.clientPhone ?? null } : undefined}/></td>}
        </tr>;
      })}</tbody>
    </table></div>
    <nav className={styles.pager} aria-label={`${label} pages`} {...gestures}>
      <button type="button" onClick={() => turn(-1)} disabled={current === 0}>Previous</button>
      <span role="status">{offset + 1}–{offset + visible.length} of {bookings.length}</span>
      <button type="button" onClick={() => turn(1)} disabled={current >= last}>Next</button>
    </nav>
  </>;
}
