"use client";

import { useEffect, useState } from "react";
import { ManualPinKeypad } from "@/components/ManualPinKeypad";
import type { OrderCorrection } from "@/lib/order-corrections";

type Row = { id: string; at: string; by: string; correction: OrderCorrection; reason: string; outcome: string;
  decision?: { manager?: string; at: string; note?: string; refundReference?: string } };
const currency = new Intl.NumberFormat("en-NG", { style:"currency", currency:"NGN" });
const time = (value: string) => new Date(value).toLocaleString("en-GB", { timeZone:"Africa/Lagos" });

export function OrderCorrectionsReview({ portal }: { portal: "manager" | "owner" }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [message, setMessage] = useState("");
  const [selected, setSelected] = useState("");
  const [decision, setDecision] = useState("APPROVE");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    const response = await fetch(`/api/management/order-corrections?portal=${portal}`, { cache:"no-store" });
    const data = await response.json();
    if (!response.ok) throw Error(data.error);
    setRows(data.rows);
  }
  useEffect(() => { void load().catch(error => setMessage(error.message)); }, [portal]);
  return <section className={portal === "owner" ? "money-panel" : "staff-panel"}>
    <h2>Order corrections</h2>
    <button type="button" onClick={() => void load().catch(error => setMessage(error.message))}>Refresh corrections</button>
    {message && <p role="status">{message}</p>}
    <div className="table-scroll" style={{ overflowX:"auto" }}><table style={{ minWidth:700 }}>
      <thead><tr>{["Order","Staff / WAT","Original","Proposed","Reason","Decision"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <td>{row.correction.reference}</td><td>{row.by}<br/>{time(row.at)}</td>
        {[row.correction.before,row.correction.after].map((snapshot,index) => <td key={index}>
          {snapshot.item && <div>{snapshot.quantity} × {snapshot.item}</div>}
          <div>{currency.format(Number(snapshot.totalMinor)/100)}</div>
          {snapshot.note && <div>{snapshot.note}</div>}
        </td>)}
        <td>{row.reason}</td><td>{row.outcome}{row.decision && <div>{row.decision.manager} · {time(row.decision.at)}<br/>{row.decision.note} {row.decision.refundReference}</div>}
          {portal === "manager" && row.outcome === "Pending" && <button type="button" onClick={() => {
            setSelected(row.id); setPin(""); setDecision("APPROVE"); setMessage("");
          }}>Review</button>}</td>
      </tr>)}</tbody>
    </table></div>
    {!rows.length && <p>No order corrections recorded.</p>}
    {selected && <form className="staff-handover-filter" onSubmit={async event => {
      event.preventDefault();
      if (pin.length !== 4 || busy) return;
      const fields = new FormData(event.currentTarget);
      const entered = pin;
      setPin(""); setBusy(true); setMessage("");
      try {
        const response = await fetch("/api/management/order-corrections", { method:"POST",
          headers:{"Content-Type":"application/json"}, body:JSON.stringify({
            id:selected, decision, pin:entered, note:fields.get("note"),
            ...(decision === "REFUND" ? { receipt:fields.get("receipt"), amountMinor:Math.round(Number(fields.get("amount"))*100) } : {}),
          }) });
        const data = await response.json();
        if (!response.ok) throw Error(data.error);
        setSelected(""); setMessage(data.outcome); await load();
      } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save decision."); }
      finally { setBusy(false); }
    }} autoComplete="off">
      <p>Orders with payment or production history keep their original records. Use Record refund only after the money has been returned.</p>
      <label>Decision <select value={decision} onChange={event => setDecision(event.target.value)}>
        <option value="APPROVE">Approve correction or record resolution</option><option value="REJECT">Reject</option>
        <option value="REFUND">Record refund</option>
      </select></label>
      {decision === "REFUND" && <>
        <label>Original receipt reference <input name="receipt" required/></label>
        <label>Amount already refunded (₦) <input name="amount" type="number" min="0.01" step="0.01" required/></label>
      </>}
      <label>Decision note <input name="note" minLength={5} maxLength={500} required/></label>
      <ManualPinKeypad label="Manager PIN" value={pin} onChange={setPin} disabled={busy}/>
      <button type="submit" disabled={busy || pin.length !== 4}>Save decision</button>
      <button type="button" onClick={() => { setSelected(""); setPin(""); }}>Close</button>
    </form>}
  </section>;
}
