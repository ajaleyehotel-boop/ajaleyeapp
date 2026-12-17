"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ManualPinKeypad } from "@/components/ManualPinKeypad";
import type { OrderCorrection } from "@/lib/order-corrections";

type Row = { id: string; at: string; by: string; reference: string; correction?: OrderCorrection; wholeCancellation?: boolean; itemCancellation?: boolean; reason: string; outcome: string; foodCancellation?: boolean;
  decision?: { manager?: string; at: string; note?: string; refundReference?: string } };
const currency = new Intl.NumberFormat("en-NG", { style:"currency", currency:"NGN" });
const time = (value: string) => new Date(value).toLocaleString("en-GB", { timeZone:"Africa/Lagos" });

export function OrderCorrectionsReview({ portal }: { portal: "manager" | "owner" }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [message, setMessage] = useState("");
  const [selected, setSelected] = useState("");
  const [decision, setDecision] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const requestRef = useRef<AbortController | null>(null);
  const openedLink = useRef("");
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const selectedRow = rows.find(row => row.id === selected && row.outcome === "Pending");
  const selectedId = selectedRow?.id;
  const needsPin = decision === "REFUND" || (!selectedRow?.wholeCancellation && !selectedRow?.itemCancellation);
  const load = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    try {
      const response = await fetch(`/api/management/order-corrections?portal=${portal}`, { cache:"no-store", signal:controller.signal });
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      if (!controller.signal.aborted) {
        setRows(data.rows);
        setLoaded(true);
        setLoadError("");
      }
    } catch (error) {
      if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : "Could not load order corrections.");
    }
  }, [portal]);
  useEffect(() => {
    const refreshVisible = () => { if (document.visibilityState === "visible") void load(); };
    void load();
    const timer = window.setInterval(refreshVisible, 10000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
      requestRef.current?.abort();
    };
  }, [load]);
  useEffect(() => {
    if (portal !== "manager") return;
    const openLinkedRequest = () => {
      const hash = window.location.hash;
      if (hash === openedLink.current) return;
      const row = rows.find(item => hash === `#correction-${item.id}` && item.outcome === "Pending");
      if (!row) return;
      openedLink.current = hash;
      setSelected(row.id);
      setDecision("");
      setPin("");
      setMessage("");
    };
    openLinkedRequest();
    window.addEventListener("hashchange", openLinkedRequest);
    return () => window.removeEventListener("hashchange", openLinkedRequest);
  }, [portal, rows]);
  useEffect(() => {
    if (!selectedId) return;
    reviewHeading.current?.scrollIntoView?.({ block: "center" });
    reviewHeading.current?.focus({ preventScroll: true });
  }, [selectedId]);
  const pendingOrders = new Set(rows.filter(row =>
    row.outcome === "Pending" && (row.wholeCancellation || row.itemCancellation)).map(row => row.reference)).size;

  return <section id="order-corrections" className={portal === "owner" ? "money-panel" : "staff-panel"}>
    <h2>Order cancellations and corrections</h2>
    {portal === "manager" && loaded && <p role="status">
      {pendingOrders} {pendingOrders === 1 ? "order" : "orders"} awaiting cancellation review
    </p>}
    <button type="button" onClick={() => void load()}>Refresh requests</button>
    {loadError && <p role="alert">{loadError}</p>}
    {message && <p role="status">{message}</p>}
    <div className="table-scroll" style={{ overflowX:"auto" }}><table style={{ minWidth:700 }}>
      <thead><tr>{["Order","Staff / WAT","Original","Proposed","Reason","Decision"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.id} id={`correction-${row.id}`}>
        <td>{row.reference}</td><td>{row.by}<br/>{time(row.at)}</td>
        {row.correction ? [row.correction.before,row.correction.after].map((snapshot,index) => <td key={index}>
          {snapshot.item && <div>{snapshot.quantity} × {snapshot.item}</div>}
          <div>{currency.format(Number(snapshot.totalMinor)/100)}</div>
          {snapshot.note && <div>{snapshot.note}</div>}
        </td>) : <><td>Whole order</td><td>Cancel order</td></>}
        <td>{row.reason}</td><td>{row.outcome}{row.decision && <div>{row.decision.manager} · {time(row.decision.at)}<br/>{row.decision.note} {row.decision.refundReference}</div>}
          {portal === "manager" && row.outcome === "Pending" && <button type="button" aria-expanded={selectedId === row.id} disabled={busy} onClick={() => {
            setSelected(row.id); setPin(""); setDecision(""); setMessage("");
          }}>{selectedId === row.id ? "Reviewing…" : "Review"}</button>}</td>
      </tr>)}</tbody>
    </table></div>
    {!loadError && !loaded && <p role="status">Loading order corrections…</p>}
    {!loadError && loaded && !rows.length && <p>No submitted cancellations or corrections.</p>}
    {selectedRow && <form className="staff-handover-filter" key={selectedRow.id} onSubmit={async event => {
      event.preventDefault();
      if (!decision || (needsPin && pin.length !== 6) || busy) return;
      const fields = new FormData(event.currentTarget);
      const entered = pin;
      setPin(""); setBusy(true); setMessage("");
      try {
        const response = await fetch(selectedRow.wholeCancellation ? "/api/manager/order-cancellations" : "/api/management/order-corrections", { method:"POST",
          headers:{"Content-Type":"application/json"}, body:JSON.stringify({
            id:selectedRow.id, decision, ...(needsPin ? { pin:entered } : {}), note:fields.get("note"),
            ...(decision === "REFUND" ? { receipt:fields.get("receipt"), amountMinor:Math.round(Number(fields.get("amount"))*100) } : {}),
          }) });
        const data = await response.json();
        if (!response.ok) {
          if (response.status === 409) {
            setSelected("");
            await load();
          }
          throw Error(data.error);
        }
        const outcome = selectedRow.wholeCancellation ? (decision === "APPROVE" ? "Approved" : "Rejected") : data.outcome;
        setRows(current => current.map(row => row.id === selectedRow.id ? { ...row, outcome } : row));
        setSelected(""); setMessage(data.outcome); await load();
      } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save decision."); }
      finally { setBusy(false); }
    }} autoComplete="off">
      <h3 tabIndex={-1} ref={reviewHeading}>Reviewing {selectedRow.reference}</h3>
      <p>{selectedRow.reason}</p>
      {selectedRow.foodCancellation
        ? <p>Approval removes an unpaid, unserved food item and keeps its preparation history. Record any refund after returning the money.</p>
        : selectedRow.correction?.protectedRecord && <p>Approval records the resolution. Use Record refund after returning the money.</p>}
      <label>Decision <select required value={decision} onChange={event => setDecision(event.target.value)}>
        <option value="" disabled>Select a decision</option>
        <option value="APPROVE">{selectedRow.wholeCancellation ? "Approve order cancellation" : selectedRow.foodCancellation ? "Approve food cancellation" : selectedRow.correction?.protectedRecord ? "Accept and record resolution" : "Accept and apply correction"}</option><option value="REJECT">Reject</option>
        {!selectedRow.wholeCancellation && <option value="REFUND">Record refund</option>}
      </select></label>
      {decision === "REFUND" && <>
        <label>Original receipt reference <input name="receipt" required/></label>
        <label>Amount already refunded (₦) <input name="amount" type="number" min="0.01" step="0.01" required/></label>
      </>}
      <label>Decision note <input name="note" minLength={5} maxLength={500} required/></label>
      {needsPin && <ManualPinKeypad label="Manager PIN" digits={6} value={pin} onChange={setPin} disabled={busy}/>}
      <button type="submit" disabled={busy || !decision || (needsPin && pin.length !== 6)}>Save decision</button>
      <button type="button" onClick={() => { setSelected(""); setPin(""); }}>Close</button>
    </form>}
  </section>;
}
