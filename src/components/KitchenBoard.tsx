"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChefHat, Clock3, MapPin, Plus, RefreshCw, Search, Server, UserRound } from "lucide-react";
import type { KitchenBoardTicket } from "@/lib/kitchen-board";
import { KitchenOrderAlerts } from "@/components/KitchenOrderAlerts";
import { Badge, money, time } from "@/components/StaffRedesignUI";
import { getKitchenDeviceId, KitchenEmployeeVerification, type KitchenEmployeeProof } from "@/components/KitchenEmployeeVerification";
import "@/app/staff/kitchen-board.css";
import "@/app/kitchen/board.css";

const stages = ["NEW", "ACCEPTED", "PREPARING", "READY", "COLLECTED"] as const;
type Stage = (typeof stages)[number];
type Filter = "ALL" | Stage;
const ticketPageSize = 4;
type PendingAction = { label: string; body: Record<string, unknown>; eventId: string };
const labels: Record<Stage, string> = { NEW: "New", ACCEPTED: "Accepted", PREPARING: "Preparing", READY: "Ready / Issue", COLLECTED: "Issued" };
const tones: Record<Stage, string> = { NEW: "gold", ACCEPTED: "blue", PREPARING: "orange", READY: "green", COLLECTED: "purple" };
function ticketStageLabel(ticket: KitchenBoardTicket, stage = ticket.stage) {
  return ticket.roomService && stage === "COLLECTED" ? "Served to guest" : labels[stage as Stage] ?? stage;
}
const nextAction: Partial<Record<Stage, { action: "ACCEPT" | "PREPARE" | "READY" | "COLLECT"; label: string; help: string }>> = {
  NEW: { action: "ACCEPT", label: "Accept ticket", help: "Confirm that the Kitchen received this server ticket." },
  ACCEPTED: { action: "PREPARE", label: "Start preparing", help: "Record that preparation has begun." },
  PREPARING: { action: "READY", label: "Mark ready", help: "Confirm the quantities prepared now." },
  READY: { action: "COLLECT", label: "Issue order", help: "Confirm the actual quantities issued, then verify with your PIN once." },
};

export function KitchenBoard({ tickets, products }: { tickets: KitchenBoardTicket[]; products: { id: string; name: string }[] }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("ALL");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(tickets[0]?.id ?? "");
  const [ticketPage, setTicketPage] = useState(0);
  const ticketTouch = useRef<{ x: number; y: number } | null>(null);
  const [reasonRequiredOrder, setReasonRequiredOrder] = useState("");
  const [pending, setPending] = useState<PendingAction | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [acceptedHere,setAcceptedHere]=useState<string[]>([]);
  const [refreshing, startRefresh] = useTransition();
  const busy = saving || refreshing;
  const [kitchenOnly, setKitchenOnly] = useState(false);
  const [collectionNote, setCollectionNote] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (pending && dialog && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLInputElement>("input")?.focus();
    }
  }, [pending]);

  const visible = useMemo(() => tickets.filter(ticket => {
    const haystack = `${ticket.reference} ${ticket.location} ${ticket.outlet} ${ticket.originalServer.name} ${ticket.originalServer.staffId ?? ""} ${ticket.items.map(item => item.name).join(" ")}`.toLowerCase();
    return (filter === "ALL" || ticket.stage === filter) && haystack.includes(query.trim().toLowerCase());
  }), [filter, query, tickets]);
  const pageCount = Math.max(1, Math.ceil(visible.length / ticketPageSize));
  const currentPage = Math.min(ticketPage, pageCount - 1);
  const pageStart = currentPage * ticketPageSize;
  const pageTickets = visible.slice(pageStart, pageStart + ticketPageSize);
  const selected = pageTickets.find(ticket => ticket.id === selectedId) ?? pageTickets[0];

  function changeTicketPage(direction: number) {
    const next = Math.min(pageCount - 1, Math.max(0, currentPage + direction));
    if (next === currentPage) return;
    setTicketPage(next);
    setSelectedId("");
    setCollectionNote("");
  }
  const differences = tickets.filter(ticket => ticket.stage === "COLLECTED" && ticket.differenceTotal !== 0).length;
  const awaitingAcceptance = tickets.filter(ticket => ticket.stage === "NEW" && !ticket.cancellationPending && !acceptedHere.includes(ticket.orderId));

  function requestAction(label: string, body: Record<string, unknown>) {
    if (busy) return;
    setMessage("");
    const action = { label, body, eventId: crypto.randomUUID() };
    if (["ACCEPT", "COLLECT", "KITCHEN_ONLY", "ROOM_CASH_PAYMENT", "ROOM_DEBT"].includes(String(body.action))) setPending(action);
    else void send(action);
  }

  async function send(action: PendingAction, proof?: KitchenEmployeeProof) {
    if (saving) return;
    if (!navigator.onLine) {
      setMessage("Kitchen records cannot be saved offline. Reconnect and refresh the ticket before saving.");
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/kitchen/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...action.body, eventId: action.eventId, verificationToken: proof?.token, deviceId: proof?.deviceId ?? getKitchenDeviceId() }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (action.body.action === "CANCEL" && !proof && result.verificationRequired) setPending(action);
        if (action.body.action === "CANCEL" && result.reasonRequired) setReasonRequiredOrder(String(action.body.orderId));
        throw new Error(result.error ?? "The Kitchen action could not be saved.");
      }
      if(action.body.action==="ACCEPT"||result.cancelled)setAcceptedHere(previous=>[...previous,String(action.body.orderId)]);
      setPending(null);
      setMessage(action.body.action === "CANCEL" ? (result.cancelled ? "Order cancelled at the customer’s request."
        : result.itemCancelled ? "Food item cancelled." : "Cancellation sent for manager review.")
        : action.body.action === "ROOM_DEBT" ? "Outstanding balance recorded under Debtors." : `${action.label} saved.`);
      startRefresh(() => router.refresh());
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "The Kitchen action could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  const selectedStage = selected?.stage as Stage | undefined;
  const cancellationNeedsReason = selected?.orderId === reasonRequiredOrder
    || (selectedStage !== undefined && ["PREPARING", "READY", "COLLECTED"].includes(selectedStage));
  const next = selected?.roomService && selectedStage === "READY"
    ? { action: "COLLECT" as const, label: "Confirm served to guest", help: "Once the guest receives the food, confirm the quantities served and verify with your PIN." }
    : selectedStage ? nextAction[selectedStage] : undefined;
  const quantityItems = !selected ? [] : next?.action === "READY"
    ? selected.items.filter(item => item.prepared - item.rejected - item.waste < item.ordered)
    : next?.action === "COLLECT" ? selected.items.filter(item => !item.issueRecorded) : [];
  const missingPrepared = (item: KitchenBoardTicket["items"][number]) => Math.max(0, Math.ceil(item.ordered - item.prepared + item.rejected + item.waste));
  const stageAction = selected ? (
    <form className="kitchen-next-action" key={selected.id + selected.stage + quantityItems.map(item=>item.prepared).join("-")} onSubmit={event => {
      event.preventDefault();
      if (!next) return;
      const fields = new FormData(event.currentTarget);
      const quantities = quantityItems.map(item => ({ itemId: item.id, quantity: Number(fields.get(item.id)) }));
      requestAction(next.label, { action: next.action, orderId: selected.orderId, text: collectionNote, ...(quantities.length ? { quantities } : {}) });
    }}>
      <div>
        <small>Next Kitchen action</small>
        <h3>{next?.label ?? (selected.roomService && selectedStage === "COLLECTED" ? "Food served to guest" : "Kitchen issue completed")}</h3>
        {next && <p>{next.help}</p>}
        {quantityItems.length > 0 && <div className="kitchen-stage-quantities">{quantityItems.map(item => <label key={item.id}>
          {item.name} · {next?.action === "READY" ? "Prepared now" : selected.roomService ? "Served now" : "Issued now"}
          <input type="number" name={item.id} min={next?.action === "READY" ? missingPrepared(item) : 0} max={9999} step={1} required defaultValue={next?.action === "READY" ? missingPrepared(item) : Math.ceil(item.ordered)}/>
        </label>)}</div>}
        {next?.action === "COLLECT" && <label>Issue note for any quantity difference<input value={collectionNote} onChange={event => setCollectionNote(event.target.value)} maxLength={500}/></label>}
      </div>
      {next && <button type="submit" className="r7-gold" disabled={busy}>{next.label}</button>}
    </form>
  ) : null;

  return <section className="kitchen-workspace kitchen-station-board">
    <div className="kitchen-board-toolbar">
      <label className="kitchen-search"><Search size={17}/><input aria-label="Search kitchen tickets" value={query} onChange={event => { setQuery(event.target.value); setTicketPage(0); setSelectedId(""); setCollectionNote(""); }} placeholder="Search tickets, staff, or menu items"/></label>
      <div className="kitchen-heading-actions"><button type="button" onClick={() => window.location.reload()}><RefreshCw size={16}/> Refresh</button><button type="button" aria-expanded={kitchenOnly} onClick={() => setKitchenOnly(value => !value)}><Plus size={16}/> Kitchen-only entry</button></div>
    </div>

    {!pending && message && <p role="status" className="r7-notice">{message}</p>}
    {kitchenOnly && <section className="kitchen-only-panel"><header><div><h3>Kitchen-only production</h3><p>This is not linked to a server order and automatically requires management review.</p></div><button onClick={() => setKitchenOnly(false)}>Close</button></header><form onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); requestAction("Kitchen-only production", { action: "KITCHEN_ONLY", productId: String(form.get("productId")), prepared: Number(form.get("quantity")), text: String(form.get("reason")) }); }}><label>Food item<select name="productId" required><option value="">Select item</option>{products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label><label>Quantity<input type="number" name="quantity" min={1} max={9999} required/></label><label>Reason<textarea name="reason" maxLength={500} required/></label><button className="r7-gold" disabled={busy || !products.length}>Record for management review</button></form></section>}

    <KitchenOrderAlerts incomingIds={awaitingAcceptance.map(ticket => ticket.id)} />
    <nav className="kitchen-filters" aria-label="Kitchen ticket status">{(["ALL", ...stages] as Filter[]).map(stage => <button key={stage} type="button" className={filter === stage ? "active" : ""} aria-pressed={filter === stage} onClick={() => { setFilter(stage); setTicketPage(0); setSelectedId(""); setCollectionNote(""); }}>{stage === "ALL" ? "All tickets" : labels[stage]} <b>{stage === "ALL" ? tickets.length : tickets.filter(ticket => ticket.stage === stage).length}</b></button>)}</nav>
    {differences > 0 && <p className="kitchen-differences">{differences} issued {differences === 1 ? "ticket has" : "tickets have"} a quantity difference.</p>}

    <div className="kitchen-layout"><section className="kitchen-queue kitchen-queue-paged" aria-label="Kitchen ticket queue" onTouchStart={event => { const touch=event.touches[0]; ticketTouch.current=event.touches.length===1&&touch?{x:touch.clientX,y:touch.clientY}:null; }} onTouchCancel={()=>{ticketTouch.current=null}} onTouchEnd={event => { const start=ticketTouch.current; ticketTouch.current=null; const end=event.changedTouches[0]; if(!start||!end)return; const dx=end.clientX-start.x; if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(end.clientY-start.y)*1.4)changeTicketPage(dx<0?1:-1); }}><header><h3>Server tickets</h3><span>{visible.length ? `${pageStart+1}–${pageStart+pageTickets.length} of ${visible.length}` : "0 tickets"}</span></header>{pageCount>1&&<nav className="kitchen-ticket-pagination" aria-label="Server ticket pages"><button type="button" disabled={currentPage===0} onClick={()=>changeTicketPage(-1)}>← Previous</button><span role="status">Page {currentPage+1} of {pageCount}</span><button type="button" disabled={currentPage+1===pageCount} onClick={()=>changeTicketPage(1)}>Next →</button></nav>}{pageTickets.length ? pageTickets.map(ticket => <button key={ticket.id} className={selected?.id === ticket.id ? "selected" : ""} onClick={() => { setSelectedId(ticket.id); setCollectionNote(""); }}><span className="kitchen-ticket-top"><strong>{ticket.reference}</strong><Badge tone={tones[ticket.stage as Stage] ?? "gold"}>{ticketStageLabel(ticket)}</Badge></span><span className="kitchen-ticket-context"><MapPin size={13}/>{ticket.location}<Clock3 size={13}/>{time(ticket.createdAt)}</span><span className="kitchen-ticket-staff"><UserRound size={13}/>Server: {ticket.originalServer.name}{ticket.originalServer.staffId ? ` · ${ticket.originalServer.staffId}` : ""}</span><span className="kitchen-ticket-items">{ticket.items.map(item => <span key={item.id}><b>{item.ordered}×</b> {item.name}<small>{item.issueRecorded ? `${item.issued}/${item.ordered} issued` : `${item.prepared}/${item.ordered} prepared`}</small></span>)}</span></button>) : <p className="kitchen-board-empty">No tickets match this view.</p>}</section>

      <section className="kitchen-detail" aria-label="Selected Kitchen ticket">{selected ? <><header className="kitchen-detail-head"><div><span>Selected server ticket</span><h2>{selected.reference}</h2><p><MapPin size={14}/>{selected.location} · recorded {time(selected.createdAt)}</p></div><Badge tone={tones[selected.stage as Stage] ?? "gold"}>{ticketStageLabel(selected)}</Badge></header>
        {!selected.cancellationPending && selected.roomCashBalanceMinor !== undefined && <section className="kitchen-payment-card"
          key={`${selected.orderId}-${selected.roomCashBalanceMinor}-${selected.roomDebtRecorded}`}
          aria-labelledby="kitchen-payment-title">
          <h3 id="kitchen-payment-title">Room-service payment</h3>
          <dl>
            <div><dt>Amount paid</dt><dd>{money(selected.roomPaidMinor ?? 0)}</dd></div>
            <div><dt>Outstanding balance</dt><dd>{money(selected.roomCashBalanceMinor)}</dd></div>
          </dl>
          {selected.roomCashBalanceMinor === 0 ? <p>Paid in full</p> : <>
            {selected.roomDebtRecorded && <p>Outstanding balance recorded under Debtors.</p>}
            <details name="kitchen-payment-action">
              <summary>{(selected.roomPaidMinor ?? 0) > 0 || selected.roomDebtRecorded ? "Update payment" : "Record cash payment"}</summary>
              <form onSubmit={event => {
                event.preventDefault();
                const amount = Number(new FormData(event.currentTarget).get("cashReceived"));
                requestAction("Cash payment", {
                  action: "ROOM_CASH_PAYMENT", orderId: selected.orderId, amountMinor: Math.round(amount * 100),
                });
              }}>
                <label>New cash received (₦)
                  <input name="cashReceived" type="number" min="0.01" step="0.01"
                    max={selected.roomCashBalanceMinor / 100} required/>
                </label>
                <button className="r7-gold" disabled={busy}>Save payment</button>
              </form>
            </details>
            {!selected.roomDebtRecorded && <details name="kitchen-payment-action">
              <summary>Record outstanding balance as debt</summary>
              <form onSubmit={event => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                requestAction("Verify room-service debt", {
                  action: "ROOM_DEBT", orderId: selected.orderId,
                  phone: fields.get("phone"),
                });
              }}>
                <label>Guest phone (if missing or incorrect) <input name="phone" type="tel" maxLength={30}/></label>
                <button className="r7-gold" disabled={busy}>Record debt</button>
              </form>
            </details>}
          </>}
        </section>}
        <ol className="kitchen-progress" aria-label="Production progress">{stages.map((stage, index) => { const current = stages.indexOf(selected.stage as Stage), done = index < current, active = index === current; return <li key={stage} className={done ? "done" : active ? "active" : ""}><i>{done ? "✓" : index + 1}</i><span>{ticketStageLabel(selected, stage)}</span></li>; })}</ol>
        <div className="kitchen-order-context"><div><small>Original ordering server</small><strong>{selected.originalServer.name}</strong><span>{selected.originalServer.staffId ?? "Staff ID unavailable"}</span></div>{selected.currentServer && (selected.currentServer.staffId!==selected.originalServer.staffId||selected.currentServer.name!==selected.originalServer.name) && <div><small>Current assigned server</small><strong>{selected.currentServer.name}</strong><span>{selected.currentServer.staffId ?? "Staff ID unavailable"}</span></div>}<div><small>Service location</small><strong>{selected.location}</strong><span>{selected.outlet}</span></div></div>
        {selected.notes && <p className="kitchen-server-note"><Server size={16}/><b>Server note:</b> {selected.notes}</p>}
        {selected.cancellationPending ? <p role="status">Cancellation · Reviewing</p> : stageAction}
        {!selected.cancellationPending && <details className="kitchen-quantity-adjustment" key={selected.orderId}>
          <summary>Customer requested cancellation</summary>
          <form onSubmit={event => {
            event.preventDefault();
            const text = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
            requestAction("Confirm customer cancellation", { action: "CANCEL", orderId: selected.orderId, text });
          }}>
            {cancellationNeedsReason && <label>Cancellation reason <input name="reason" required maxLength={500}/></label>}
            <button className="r7-gold" type="submit" disabled={busy}>Record cancellation</button>
          </form>
        </details>}

        <section className="kitchen-items"><header><h3>Kitchen evidence</h3><span>{selected.items.length} item{selected.items.length === 1 ? "" : "s"}</span></header>{selected.items.map(item => <article className="kitchen-evidence-item" key={`${item.id}-${item.prepared}-${item.issued}`}><div className="kitchen-item-title"><div><ChefHat/><span><strong>{item.ordered} × {item.name}</strong><small>Server recorded {item.ordered} · Kitchen prepared {item.prepared} · Kitchen issued {item.issueRecorded ? item.issued : "not recorded"}</small></span></div><Badge tone={item.issueRecorded ? item.difference === 0 ? "green" : "red" : item.prepared >= item.ordered ? "blue" : "orange"}>{item.issueRecorded ? item.difference === 0 ? "Matched" : `Difference ${item.difference > 0 ? "+" : ""}${item.difference}` : "Awaiting issue"}</Badge></div>
          {!selected.cancellationPending && <details className="kitchen-quantity-adjustment">
            <summary>Cancel food item</summary>
            <form onSubmit={event => {
              event.preventDefault();
              const text = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
              requestAction(`Cancel ${item.name}`, { action: "CANCEL", orderId: selected.orderId, itemId: item.id, text });
            }}>
              {cancellationNeedsReason && <label>Cancellation reason <input name="reason" required maxLength={500}/></label>}
              <button type="submit" disabled={busy}>Confirm item cancellation</button>
            </form>
          </details>}
          {selected.stage === "PREPARING" && !selected.cancellationPending && <details className="kitchen-quantity-adjustment"><summary>Record a quantity adjustment</summary><form onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); requestAction("Record preparation", { action: "PRODUCTION", orderId: selected.orderId, itemId: item.id, text: String(form.get("reason") ?? ""), ...Object.fromEntries(["received", "prepared", "rejected", "extras", "remakes", "waste"].map(key => [key, Number(form.get(key))])) }); }}><p className="kitchen-sequence-help">Enter only the new quantities being recorded now. Earlier evidence cannot be overwritten.</p><div className="kitchen-count-grid">{[["received", "Receive now"], ["prepared", "Prepare now"], ["rejected", "Reject now"], ["extras", "Extra now"], ["remakes", "Remake now"], ["waste", "Waste now"]].map(([key, label]) => <label key={key}>{label}<input type="number" name={key} min={0} max={9999} required defaultValue={0}/></label>)}</div><label className="kitchen-reason">Reason or note<input name="reason" maxLength={500} placeholder="Required for rejection, extra, remake or waste"/></label><button className="r7-gold" disabled={busy}>Save prepared quantities</button></form></details>}
        </article>)}</section>

        <section className={`kitchen-reconciliation ${selected.issueComplete ? selected.differenceTotal === 0 ? "matched" : "difference" : "pending"}`}><div><small>Independent comparison</small><strong>Server recorded {selected.orderedTotal}</strong></div><div><small>Kitchen issued</small><strong>{selected.issueComplete ? selected.issuedTotal : "Pending"}</strong></div><div><small>Difference</small><strong>{selected.issueComplete ? `${selected.differenceTotal > 0 ? "+" : ""}${selected.differenceTotal}` : "—"}</strong></div></section>
      </> : <p className="kitchen-board-empty">Select a ticket to view its items.</p>}</section></div>

    {pending && <dialog ref={dialogRef} className="kitchen-action-dialog" aria-labelledby="kitchen-action-title" onCancel={event => { event.preventDefault(); if (!saving) { setPending(null); setMessage(""); } }}>
      <h2 id="kitchen-action-title">{pending.label}</h2>
      {saving ? <p role="status">Saving Kitchen action…</p> : <KitchenEmployeeVerification submitLabel="Verify and save" onVerified={proof => { void send(pending, proof); }}/>}
      {message && <p role="alert">{message}</p>}
      <button type="button" disabled={saving} onClick={() => { setPending(null); setMessage(""); }}>Cancel</button>
    </dialog>}
  </section>;
}
