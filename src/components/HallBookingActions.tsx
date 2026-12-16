"use client";

import { PersonNameInput } from "@/components/PersonNameInput";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { hallBookedMessage, hallDailyWindow, hallDateKey, hallDaysBooked, hallIsBooked, type HallDayBlock } from "@/lib/hall-availability";
import styles from "./HallBookingActions.module.css";

type Booking = { id: string; version: number; status: string; balanceMinor: number };
type Action = Record<string, unknown>;
const toMinor = (value: FormDataEntryValue | null) => Math.round(Number(value) * 100);

function HallActionForm({ children, submitLabel, actionFor, secondaryAction, owner = true, monthFor, onSaved }: {
  children?: ReactNode;
  submitLabel: string;
  actionFor: (fields: FormData) => Action;
  secondaryAction?: { label: string; body: Action };
  owner?: boolean;
  monthFor?: (fields: FormData) => string;
  onSaved?: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const attempt = useRef<{ payload: string; key: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setMessage("");
    try {
      const submitter = (event.nativeEvent as SubmitEvent).submitter;
      const body = secondaryAction && submitter?.getAttribute("value") === "secondary"
        ? secondaryAction.body
        : actionFor(fields);
      const payload = JSON.stringify(body);
      if (attempt.current?.payload !== payload) attempt.current = { payload, key: crypto.randomUUID() };
      const response = await fetch("/api/manager/property-services" + (owner ? "?portal=owner" : ""), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, idempotencyKey: attempt.current.key }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      attempt.current = null;
      setMessage(body.action === "HALL_REFUND" ? "Refund recorded." : data.booking.status === "CANCELLED" ? "Booking cancelled." : data.booking.status === "CONFIRMED" ? "Booking confirmed." : "Saved.");
      form.reset();
      onSaved?.();
      const month = monthFor?.(fields);
      if (month) router.replace(`/owner/hall?month=${month}`);
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Couldn’t save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <form className={styles.form} onSubmit={submit}>
    {children}
    {secondaryAction ? <div className={styles.paymentButtons}>
      <button type="submit" disabled={busy}>{busy ? "Saving…" : submitLabel}</button>
      <button type="submit" value="secondary" formNoValidate disabled={busy}>{secondaryAction.label}</button>
    </div> : <button disabled={busy}>{busy ? "Saving…" : submitLabel}</button>}
    {message && <span role="status">{message}</span>}
  </form>;
}

export function NewHallBooking({ owner = true, blocked = [] }: { owner?: boolean; blocked?: HallDayBlock[] }) {
  const [eventDate, setEventDate] = useState("");
  const [days, setDays] = useState("1");
  const [rate, setRate] = useState("");
  const range = hallDailyWindow(eventDate, Number(days));
  const shownAsBooked = range && hallIsBooked(range.start, range.end, blocked);
  const total = Math.round(Number(rate) * 100) * Number(days);

  return <HallActionForm owner={owner} submitLabel="Save Booking Request"
    onSaved={() => { setEventDate(""); setDays("1"); setRate(""); }}
    monthFor={owner ? fields => String(fields.get("date")).slice(0, 7) : undefined}
    actionFor={fields => {
      if (!range) throw new Error("Enter a valid date and number of days.");
      if (shownAsBooked) throw new Error(hallBookedMessage);
      return {
        action: "HALL_CREATE",
        eventName: fields.get("event"),
        clientName: fields.get("client"),
        clientPhone: fields.get("phone"),
        clientEmail: String(fields.get("email")).trim() || undefined,
        bookingDate: eventDate,
        bookingDays: Number(days),
        dailyRateMinor: toMinor(fields.get("rate")),
      };
    }}>
    <label>Event name<input name="event" required minLength={3} maxLength={120}/></label>
    <label>Client name<PersonNameInput name="client" required minLength={2} maxLength={120}/></label>
    <label>Client phone<input name="phone" type="tel" maxLength={30}/></label>
    <label>Client email<input name="email" type="email" maxLength={254} autoComplete="email"/></label>
    <label>First booking date<input name="date" type="date" value={eventDate} onChange={event=>setEventDate(event.target.value)} required/></label>
    <label>Number of days<input name="days" type="number" min="1" step="1" value={days} onChange={event=>setDays(event.target.value)} required/></label>
    <label>Agreed rate per day (₦)<input name="rate" type="number" min="0.01" step="0.01" value={rate} onChange={event=>setRate(event.target.value)} required/></label>
    <p>Total <strong>{new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" }).format(total / 100)}</strong></p>
    {shownAsBooked && <span role="status">{hallBookedMessage}</span>}
  </HallActionForm>;
}

type EditableBooking = {
  eventName: string;
  clientName: string;
  clientPhone: string | null;
  clientEmail?: string | null;
  startsAt: string;
  endsAt: string;
  bookingMinor: number;
};

export function HallRefundAction({ bookingId, version, remainingMinor }: {
  bookingId: string;
  version: number;
  remainingMinor: number;
}) {
  return <details key={version}>
    <summary>Record refund</summary>
    <HallActionForm owner={false} submitLabel="Save refund" actionFor={fields => ({
      action: "HALL_REFUND",
      bookingId,
      expectedVersion: version,
      refundMinor: toMinor(fields.get("amount")),
      refundDate: fields.get("date"),
      reason: fields.get("reason"),
    })}>
      <label>Refund amount (₦)<input name="amount" type="number" min="0.01" max={remainingMinor / 100} step="0.01" required/></label>
      <label>Date refunded<input name="date" type="date" max={hallDateKey(new Date())} required/></label>
      <label>Refund reason<input name="reason" minLength={5} maxLength={500} required/></label>
    </HallActionForm>
  </details>;
}

export function HallBookingActions({ booking, owner = true, editable }: {
  booking: Booking;
  owner?: boolean;
  editable?: EditableBooking;
}) {
  const [method, setMethod] = useState("CASH");
  const pending = ["ENQUIRY", "TENTATIVE"].includes(booking.status);
  const details = { bookingId: booking.id, expectedVersion: booking.version };
  const confirmation = { ...details, action: "HALL_CONFIRM" };
  if (!pending && booking.status !== "CONFIRMED") return null;

  const cancellation = <details>
    <summary>Cancel booking</summary>
    <HallActionForm owner={owner} submitLabel="Confirm cancellation" actionFor={fields => ({
      ...details, action: "HALL_CANCEL", reason: fields.get("reason"),
    })}>
      <label>Cancellation reason<input name="reason" required minLength={5} maxLength={500}/></label>
      <p>Cancelling releases the dates. Any payments already recorded stay in the booking history.</p>
    </HallActionForm>
  </details>;

  return <><details className={styles.actions}>
    <summary>Manage</summary>
    {editable && <EditHallBooking key={booking.version} booking={editable} details={details} owner={owner}/>}
    {booking.status === "ENQUIRY" && <HallActionForm owner={owner} submitLabel="Hold for 24 hours" actionFor={() => ({ ...details, action: "HALL_TENTATIVE" })}/>}
    {booking.balanceMinor > 0 && <details className={styles.bookingPayment}>
      <summary>Update payment details</summary>
      <HallActionForm owner={owner} key={`payment-${booking.version}`} submitLabel="Validate Payment"
        secondaryAction={pending ? { label: "Confirm Booking", body: confirmation } : undefined}
        actionFor={fields => ({
        ...details,
        action: "HALL_VALIDATE_PAYMENT",
        paymentMinor: toMinor(fields.get("amount")),
        paymentMethod: fields.get("method"),
        paymentReference: String(fields.get("reference")).trim() || undefined,
        paymentVerified: fields.get("received") === "on",
      })}>
        <label>Amount received (₦)<input name="amount" type="number" min="0.01" max={booking.balanceMinor / 100} step="0.01" required/></label>
        <label>Payment method<select name="method" value={method} onChange={event => setMethod(event.target.value)}>
          <option value="CASH">Cash</option><option value="POS_CARD">POS card</option><option value="BANK_TRANSFER">Bank transfer</option>
        </select></label>
        <label>Payment reference (optional)<input name="reference" maxLength={100}/></label>
        <label className={styles.checkbox}><input name="received" type="checkbox" required/> I verified receipt of this payment.</label>
      </HallActionForm>
    </details>}
    {pending && booking.balanceMinor <= 0 && <HallActionForm owner={owner} submitLabel="Confirm Booking" actionFor={() => confirmation}/>}
    {owner && cancellation}
  </details>{!owner && cancellation}</>;
}

function EditHallBooking({ booking, details, owner }: { booking: EditableBooking; details: Action; owner: boolean }) {
  const start = new Date(booking.startsAt);
  const days = hallDaysBooked(start, new Date(booking.endsAt));
  return <details className={styles.editBooking}>
    <summary>Edit booking</summary>
    <HallActionForm owner={owner} submitLabel="Save changes" actionFor={fields => ({
      ...details,
      action: "HALL_EDIT",
      eventName: fields.get("event"),
      clientName: fields.get("client"),
      clientPhone: String(fields.get("phone")).trim() || undefined,
      clientEmail: String(fields.get("email")).trim() || null,
      bookingDate: fields.get("date"),
      bookingDays: Number(fields.get("days")),
      dailyRateMinor: fields.get("rate") ? toMinor(fields.get("rate")) : undefined,
    })}>
      <label>Event name<input name="event" defaultValue={booking.eventName} required minLength={3} maxLength={120}/></label>
      <label>Client name<PersonNameInput name="client" defaultValue={booking.clientName} required minLength={2} maxLength={120}/></label>
      <label>New client phone<input name="phone" type="tel" placeholder={booking.clientPhone ?? undefined} maxLength={30}/></label>
      <label>Client email<input name="email" type="email" defaultValue={booking.clientEmail ?? ""} maxLength={254} autoComplete="email"/></label>
      <label>First booking date<input name="date" type="date" defaultValue={hallDateKey(start)} required/></label>
      <label>Number of days<input name="days" type="number" min="1" step="1" defaultValue={days} required/></label>
      <label>New rate per day (₦)<input name="rate" type="number" min="0.01" step="0.01" placeholder={days > 0 ? (booking.bookingMinor / days / 100).toFixed(2) : undefined}/></label>
      <p>Leave the new phone or rate blank to keep its current value.</p>
    </HallActionForm>
  </details>;
}
