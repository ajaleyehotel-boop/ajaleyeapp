"use client";

import { useEffect, useMemo, useState } from "react";
import { ChefHat, Clock3, MapPin, Plus, RefreshCw, Search, Server, UserRound } from "lucide-react";
import type { KitchenBoardTicket } from "@/lib/kitchen-board";
import { Badge, Empty, Metric, time } from "@/components/StaffRedesignUI";
import { KitchenEmployeeVerification, type KitchenEmployeeProof } from "@/components/KitchenEmployeeVerification";
import "@/app/staff/kitchen-board.css";
import "@/app/kitchen/board.css";

const stages = ["NEW", "ACCEPTED", "PREPARING", "READY", "COLLECTED"] as const;
type Stage = (typeof stages)[number];
type Filter = "ALL" | Stage;
const labels: Record<Stage, string> = { NEW: "New", ACCEPTED: "Accepted", PREPARING: "Preparing", READY: "Ready / Issue", COLLECTED: "Issued" };
const tones: Record<Stage, string> = { NEW: "gold", ACCEPTED: "blue", PREPARING: "orange", READY: "green", COLLECTED: "purple" };
const nextAction: Partial<Record<Stage, { action: "ACCEPT" | "PREPARE" | "READY" | "COLLECT"; label: string; help: string }>> = {
  NEW: { action: "ACCEPT", label: "Accept ticket", help: "Confirm that the Kitchen received this server ticket." },
  ACCEPTED: { action: "PREPARE", label: "Start preparing", help: "Record that preparation has begun." },
  PREPARING: { action: "READY", label: "Mark ready to issue", help: "Available after all ordered portions are recorded as prepared." },
  READY: { action: "COLLECT", label: "Finish issue", help: "Record actual portions issued for every item before closing the ticket." },
};

export function KitchenBoard({ tickets, products }: { tickets: KitchenBoardTicket[]; products: { id: string; name: string }[] }) {
  const [filter, setFilter] = useState<Filter>("ALL");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(tickets[0]?.id ?? "");
  const [proof, setProof] = useState<KitchenEmployeeProof | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [kitchenOnly, setKitchenOnly] = useState(false);
  const [collectionNote, setCollectionNote] = useState("");

  useEffect(() => {
    if (!proof) return;
    const timer = setTimeout(() => setProof(null), Math.max(0, proof.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [proof]);

  const visible = useMemo(() => tickets.filter(ticket => {
    const haystack = `${ticket.reference} ${ticket.location} ${ticket.outlet} ${ticket.originalServer.name} ${ticket.originalServer.staffId ?? ""} ${ticket.items.map(item => item.name).join(" ")}`.toLowerCase();
    return (filter === "ALL" || ticket.stage === filter) && haystack.includes(query.trim().toLowerCase());
  }), [filter, query, tickets]);
  const selected = tickets.find(ticket => ticket.id === selectedId) ?? visible[0] ?? tickets[0];
  const metrics = [
    { label: "New", value: tickets.filter(ticket => ticket.stage === "NEW").length, tone: "gold", icon: "orders" },
    { label: "Preparing", value: tickets.filter(ticket => ["ACCEPTED", "PREPARING"].includes(ticket.stage)).length, tone: "orange", icon: "kitchen" },
    { label: "Ready to issue", value: tickets.filter(ticket => ticket.stage === "READY").length, tone: "green", icon: "check" },
    { label: "Issued", value: tickets.filter(ticket => ticket.stage === "COLLECTED").length, tone: "purple", icon: "food" },
    { label: "Issue differences", value: tickets.filter(ticket => ticket.stage === "COLLECTED" && ticket.differenceTotal !== 0).length, tone: "red", icon: "warning" },
  ];

  async function send(body: Record<string, unknown>) {
    if (!proof) {
      setProof(null);
      setMessage("Verify the Kitchen employee with Staff ID and PIN for this action.");
      return;
    }
    if (!navigator.onLine) {
      setMessage("Kitchen records cannot be saved offline. Reconnect and refresh the ticket before saving.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/kitchen/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, eventId: crypto.randomUUID(), verificationToken: proof.token, deviceId: proof.deviceId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "The Kitchen action could not be saved.");
      setProof(null);
      window.location.reload();
    } catch (reason) {
      setProof(null);
      setMessage(reason instanceof Error ? reason.message : "The Kitchen action could not be saved.");
      setBusy(false);
    }
  }

  const selectedStage = selected?.stage as Stage | undefined;
  const next = selectedStage ? nextAction[selectedStage] : undefined;
  const readyForStage = selected?.items.every(item => item.prepared - item.rejected - item.waste >= item.ordered) ?? false;
  const issueComplete = selected?.issueComplete ?? false;

  return <section className="kitchen-workspace kitchen-station-board">
    <header className="kitchen-heading"><div><span>Independent production record</span><h2>Kitchen Board</h2><p>Server tickets arrive automatically. Kitchen records what was prepared and what was actually issued; no prices or payments are shown.</p></div><div className="kitchen-heading-actions"><button onClick={() => window.location.reload()}><RefreshCw size={16}/> Refresh</button><button className="kitchen-only-toggle" onClick={() => setKitchenOnly(value => !value)}><Plus size={16}/> Kitchen-only entry</button></div></header>

    {proof ? <div className="kitchen-verified"><span>Verified for one action</span><strong>{proof.employee.name} · {proof.employee.staffId}</strong><button onClick={() => setProof(null)}>Cancel verification</button></div> : <KitchenEmployeeVerification onVerified={setProof}/>}
    <div className="r7-metrics kitchen-metrics">{metrics.map(metric => <Metric key={metric.label} {...metric}/>)}</div>
    {message && <p role="status" className="r7-notice">{message}</p>}

    <nav className="kitchen-filters" aria-label="Kitchen ticket status">{(["ALL", ...stages] as Filter[]).map(stage => <button key={stage} className={filter === stage ? "active" : ""} onClick={() => setFilter(stage)}>{stage === "ALL" ? "All tickets" : labels[stage]} <b>{stage === "ALL" ? tickets.length : tickets.filter(ticket => ticket.stage === stage).length}</b></button>)}</nav>
    <label className="kitchen-search"><Search size={17}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search ticket, server, item or location"/></label>

    <div className="kitchen-layout"><section className="kitchen-queue" aria-label="Kitchen ticket queue"><header><h3>Server tickets</h3><span>{visible.length} shown · newest first</span></header>{visible.length ? visible.map(ticket => <button key={ticket.id} className={selected?.id === ticket.id ? "selected" : ""} onClick={() => { setSelectedId(ticket.id); setCollectionNote(""); }}><span className="kitchen-ticket-top"><strong>{ticket.reference}</strong><Badge tone={tones[ticket.stage as Stage] ?? "gold"}>{labels[ticket.stage as Stage] ?? ticket.stage}</Badge></span><span className="kitchen-ticket-context"><MapPin size={13}/>{ticket.location}<Clock3 size={13}/>{time(ticket.createdAt)}</span><span className="kitchen-ticket-staff"><UserRound size={13}/>Server: {ticket.originalServer.name}{ticket.originalServer.staffId ? ` · ${ticket.originalServer.staffId}` : ""}</span><span className="kitchen-ticket-items">{ticket.items.map(item => <span key={item.id}><b>{item.ordered}×</b> {item.name}<small>{item.issueRecorded ? `${item.issued}/${item.ordered} issued` : `${item.prepared}/${item.ordered} prepared`}</small></span>)}</span></button>) : <Empty title="No matching Kitchen tickets" detail="New food tickets appear automatically when a server records an order."/>}</section>

      <section className="kitchen-detail" aria-label="Selected Kitchen ticket">{selected ? <><header className="kitchen-detail-head"><div><span>Selected server ticket</span><h2>{selected.reference}</h2><p><MapPin size={14}/>{selected.location} · recorded {time(selected.createdAt)}</p></div><Badge tone={tones[selected.stage as Stage] ?? "gold"}>{labels[selected.stage as Stage] ?? selected.stage}</Badge></header>
        <ol className="kitchen-progress" aria-label="Production progress">{stages.map((stage, index) => { const current = stages.indexOf(selected.stage as Stage), done = index < current, active = index === current; return <li key={stage} className={done ? "done" : active ? "active" : ""}><i>{done ? "✓" : index + 1}</i><span>{labels[stage]}</span></li>; })}</ol>
        <div className="kitchen-order-context"><div><small>Original ordering server</small><strong>{selected.originalServer.name}</strong><span>{selected.originalServer.staffId ?? "Staff ID unavailable"}</span></div><div><small>Current assigned server</small><strong>{selected.currentServer?.name ?? selected.originalServer.name}</strong><span>{selected.currentServer?.staffId ?? selected.originalServer.staffId ?? "Staff ID unavailable"}</span></div><div><small>Service location</small><strong>{selected.location}</strong><span>{selected.outlet}</span></div></div>
        {selected.notes && <p className="kitchen-server-note"><Server size={16}/><b>Server note:</b> {selected.notes}</p>}

        <section className="kitchen-items"><header><h3>Kitchen evidence</h3><span>{selected.items.length} item{selected.items.length === 1 ? "" : "s"}</span></header>{selected.items.map(item => <article className="kitchen-evidence-item" key={`${item.id}-${item.prepared}-${item.issued}`}><div className="kitchen-item-title"><div><ChefHat/><span><strong>{item.ordered} × {item.name}</strong><small>Server recorded {item.ordered} · Kitchen prepared {item.prepared} · Kitchen issued {item.issueRecorded ? item.issued : "not recorded"}</small></span></div><Badge tone={item.issueRecorded ? item.difference === 0 ? "green" : "red" : item.prepared >= item.ordered ? "blue" : "orange"}>{item.issueRecorded ? item.difference === 0 ? "Matched" : `Difference ${item.difference > 0 ? "+" : ""}${item.difference}` : "Awaiting issue"}</Badge></div>
          {selected.stage === "PREPARING" && <form onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); void send({ action: "PRODUCTION", orderId: selected.orderId, itemId: item.id, text: String(form.get("reason") ?? ""), ...Object.fromEntries(["received", "prepared", "rejected", "extras", "remakes", "waste"].map(key => [key, Number(form.get(key))])) }); }}><p className="kitchen-sequence-help">Enter only the new quantities being recorded now. Earlier evidence cannot be overwritten.</p><div className="kitchen-count-grid">{[["received", "Receive now"], ["prepared", "Prepare now"], ["rejected", "Reject now"], ["extras", "Extra now"], ["remakes", "Remake now"], ["waste", "Waste now"]].map(([key, label]) => <label key={key}>{label}<input type="number" name={key} min={0} max={9999} required defaultValue={0}/></label>)}</div><label className="kitchen-reason">Reason or note<input name="reason" maxLength={500} placeholder="Required for rejection, extra, remake or waste"/></label><button className="r7-gold" disabled={busy || !proof}>{proof ? "Save production evidence" : "Verify employee above to save"}</button></form>}
          {selected.stage === "READY" && <form className="kitchen-issue-form" onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); void send({ action: "ISSUE", orderId: selected.orderId, itemId: item.id, issued: Number(form.get("issued")), text: String(form.get("reason") ?? "") }); }}><label>Actual portions issued now<input name="issued" type="number" min={0} max={9999} required defaultValue={Math.max(0, item.ordered - item.issued)}/></label><label>Issue note<input name="reason" maxLength={500} placeholder="Required when recording zero or an exception"/></label><button className="r7-gold" disabled={busy || !proof}>{proof ? "Record actual issue" : "Verify employee above to issue"}</button></form>}
        </article>)}</section>

        <section className={`kitchen-reconciliation ${selected.issueComplete ? selected.differenceTotal === 0 ? "matched" : "difference" : "pending"}`}><div><small>Independent comparison</small><strong>Server recorded {selected.orderedTotal}</strong></div><div><small>Kitchen issued</small><strong>{selected.issueComplete ? selected.issuedTotal : "Pending"}</strong></div><div><small>Difference</small><strong>{selected.issueComplete ? `${selected.differenceTotal > 0 ? "+" : ""}${selected.differenceTotal}` : "—"}</strong></div></section>
        <form className="kitchen-next-action" onSubmit={event => { event.preventDefault(); if (next) void send({ action: next.action, orderId: selected.orderId, text: collectionNote }); }}><div><small>Next Kitchen action</small><h3>{next?.label ?? "Kitchen issue completed"}</h3><p>{next?.help ?? "Manager and owner can now compare the server record with Kitchen issue evidence."}</p>{next?.action === "COLLECT" && <label>Final issue / variance note<input value={collectionNote} onChange={event => setCollectionNote(event.target.value)} maxLength={500} placeholder={selected.differenceTotal === 0 ? "Optional when quantities match" : "Required because quantities differ"}/></label>}</div>{next && <button className="r7-gold" disabled={busy || !proof || (next.action === "READY" && !readyForStage) || (next.action === "COLLECT" && !issueComplete)}>{next.label}</button>}</form>
        {next?.action === "READY" && !readyForStage && <p className="kitchen-blocked">Record the full usable prepared quantity for every item before marking the ticket ready.</p>}
        {next?.action === "COLLECT" && !issueComplete && <p className="kitchen-blocked">Record the actual issued quantity—even zero—for every item before finishing the issue.</p>}
      </> : <Empty title="Select a Kitchen ticket" detail="Choose a server ticket to inspect its items and record independent Kitchen evidence."/>}</section></div>

    {kitchenOnly && <section className="kitchen-only-panel"><header><div><h3>Kitchen-only production</h3><p>This is not linked to a server order and automatically requires management review.</p></div><button onClick={() => setKitchenOnly(false)}>Close</button></header><form onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); void send({ action: "KITCHEN_ONLY", productId: String(form.get("productId")), prepared: Number(form.get("quantity")), text: String(form.get("reason")) }); }}><label>Food item<select name="productId" required><option value="">Select item</option>{products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label><label>Quantity<input type="number" name="quantity" min={1} max={9999} required/></label><label>Reason<textarea name="reason" maxLength={500} required/></label><button className="r7-gold" disabled={busy || !proof || !products.length}>{proof ? "Record for management review" : "Verify employee above first"}</button></form></section>}
  </section>;
}
