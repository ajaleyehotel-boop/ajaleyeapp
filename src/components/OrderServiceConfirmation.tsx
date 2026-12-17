"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ExtraProteinServings } from "@/components/ExtraProteinServings";
import { MenuMealChoices } from "@/components/MenuMealChoices";
import { MenuQuantity } from "@/components/MenuQuantity";
import { groupGuestMenu, isExtraProteinCategory } from "@/lib/guest-menu";
import { StaffServiceVerification } from "@/components/StaffServiceVerification";
import { money, operation } from "@/components/StaffRedesignUI";
import type { CorrectionInput } from "@/lib/order-corrections";
import type { RedesignOrder } from "@/lib/staff-redesign";
import { canRecordService, drinkServiceStatus, productionServiceLabel } from "@/lib/staff-order-view";
import "./order-service-confirmation.css";

type Action = "SERVE" | "DRINK_READY" | "ACCEPT_DRINKS" | "CANCEL_DRINK" |
  "SERVE_ALL_DRINKS" | "CANCEL_ALL_DRINKS" | "CANCEL" | "EDIT_ORDER";
type Selection = { action: Action; label: string; itemId?: string; text?: string; correction?: CorrectionInput };
type MenuItem = { id: string; name: string; category: string; priceMinor: number; productionClass: "FOOD" | "DRINK" };

export function OrderServiceConfirmation({ order }: { order: RedesignOrder }) {
  const router = useRouter();
  const [open, setOpen] = useState<Selection | null>(null);
  const [message, setMessage] = useState("");
  const [submittedId, setSubmittedId] = useState<string>();
  const [cancelReasonRequired, setCancelReasonRequired] = useState(false);
  const [cancelVerificationRequired, setCancelVerificationRequired] = useState(false);
  const [saving, setBusy] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const busy = saving || refreshing;
  const confirmation = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open) confirmation.current?.scrollIntoView?.({ block: "start" });
  }, [open]);
  const [editing, setEditing] = useState<"add" | "edit" | null>(null);
  const [editItem, setEditItem] = useState("");
  const [products, setProducts] = useState<MenuItem[] | null>(null);
  const [menuTab, setMenuTab] = useState<"FOOD" | "DRINK">("FOOD");
  const [menuSearch, setMenuSearch] = useState("");
  const [menuIndex, setMenuIndex] = useState(0);
  const addition = useRef<{ key: string; id: string } | null>(null);
  const menuCards = groupGuestMenu((products ?? []).filter(item => item.productionClass === menuTab && !isExtraProteinCategory(item.category)))
    .filter(card => card.choices.some(({ product }) => product.name.toLowerCase().includes(menuSearch.trim().toLowerCase())));
  const menuPages = Math.max(1, Math.ceil(menuCards.length / 6));
  const menuPage = Math.min(menuIndex, menuPages - 1);
  const extras = (products ?? []).filter(item => item.productionClass === "FOOD" && isExtraProteinCategory(item.category));
  const drinks = order.items.filter(item => item.destination !== "KITCHEN");
  const food = order.items.find(item => item.destination === "KITCHEN");
  const closed = ["CANCELLED", "VOIDED"].includes(order.status);
  const serviceOnHold = closed || order.awaitingForward || order.cancelRequested;
  const active = !serviceOnHold && !order.served && !["DRAFT", "CANCELLED", "VOIDED", "COMPLETED"].includes(order.status);
  const pending = !serviceOnHold && !order.served && !["DRAFT", "CANCELLED", "VOIDED"].includes(order.status)
    ? drinks.filter(item => drinkServiceStatus(order, item) === "Not served") : [];
  const serviceAllowed = !serviceOnHold && Boolean(food) && canRecordService(order);
  const finishPaidDrinks = !serviceOnHold && !food && order.served && order.paymentStatus === "Paid" && !["DRAFT","CANCELLED","VOIDED","COMPLETED"].includes(order.status);
  const roomService = order.device === "guest-room-service";
  const preparationStarted = order.items.some(item => item.destination === "KITCHEN"
    && ["PREPARING", "READY", "COLLECTED"].includes(item.productionStage));

  function selectCancellation(label: string, itemId?: string) {
    setEditing(null);
    setCancelReasonRequired(false);
    setCancelVerificationRequired(false);
    select("CANCEL", label, itemId);
  }

  function select(action: Action, label: string, itemId?: string) {
    setOpen({ action, label, itemId });
    setMessage("");
  }

  async function showMenu(mode: "add" | "edit" = "add") {
    setEditing(editing === mode ? null : mode);
    setMessage("");
    setOpen(null);
    if (products !== null) return;
    try {
      const response = await fetch("/api/staff/operations", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      setProducts(result.products);
    } catch {
      setMessage("The menu could not load. Try again.");
    }
  }

  async function addMenuItem(product: Pick<MenuItem, "id" | "name">, quantity: number) {
    if (busy) return;
    const key = `${order.id}:${product.id}:${quantity}`;
    if (addition.current?.key !== key) addition.current = { key, id: crypto.randomUUID() };
    setBusy(true);
    setMessage("");
    try {
      await operation({ action: "ADD_ITEM", eventId: addition.current.id, orderId: order.id, productId: product.id, quantity });
      addition.current = null;
      setMessage(`Added ${quantity} × ${product.name}.`);
      router.refresh();
    } catch (failure) {
      setMessage(failure instanceof Error ? failure.message : "The order could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function saveAction(selection: Selection, proof?: { token: string; deviceId: string }) {
    setBusy(true);
    setMessage("");
    try {
      const result = await operation({ ...selection, orderId: order.id, verificationToken: proof?.token, deviceId: proof?.deviceId });
      setOpen(null);
      setEditing(null);
      if (result.correctionId) setSubmittedId(result.correctionId);
      setMessage(result.orderCompleted ? "Order completed." : selection.action === "CANCEL" ? (result.cancelled ? "Order cancelled at the customer’s request."
        : result.itemCancelled ? "Food item cancelled." : "Cancellation sent for manager review.")
        : selection.action === "EDIT_ORDER" ? "Correction submitted."
        : selection.action === "SERVE_ALL_DRINKS" ? "Remaining drinks marked as served." : "Order updated.");
      startRefresh(() => router.refresh());
    } catch (failure) {
      if (selection.action === "CANCEL" && !proof) setCancelVerificationRequired(failure instanceof Error && failure.message.startsWith("Kitchen preparation has started."));
      if (selection.action === "CANCEL" && failure instanceof Error
        && failure.message === "Enter a cancellation reason for manager review.") {
        setCancelReasonRequired(true);
        setOpen({ ...selection, text: undefined });
      }
      setMessage(failure instanceof Error ? failure.message : "The order could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  const needsReason = open?.action === "CANCEL" && (preparationStarted || cancelReasonRequired) && !open.text;
  const confirmAtStation = open && (open.action === "CANCEL_DRINK" || open.action === "CANCEL_ALL_DRINKS"
    || (open.action === "CANCEL" && !preparationStarted && !cancelReasonRequired && !cancelVerificationRequired)) ? open : null;

  const latestCorrection = submittedId && submittedId !== order.latestCorrection?.id
    ? { id: submittedId, status: "Pending" } : order.latestCorrection;

  const cancellationDecision = order.history.filter(event => event.action === "REVIEW_CANCELLATION").at(-1);

  return <div className="order-service-confirmation">
    {order.cancelRequested ? <p role="status">Cancellation · Reviewing</p>
      : cancellationDecision && <p role="status">{cancellationDecision.description}</p>}
    {latestCorrection && <p role="status">{latestCorrection.status === "Pending" ? <>
      Correction awaiting manager review.{" "}
      <a href={`/manager/orders#correction-${latestCorrection.id}`} target="_blank" rel="noopener">Open manager review</a>
    </> : `Correction: ${latestCorrection.status}`}</p>}
    {!food && order.served && order.paymentStatus !== "Paid" && <p role="status">Drinks served. Payment is outstanding.</p>}
    {roomService && pending.some(item => item.productionStage === "NEW") &&
      <button type="button" disabled={busy} onClick={() => select("ACCEPT_DRINKS", "Accept drinks order")}>Accept Drinks Order</button>}
    {order.items.length > 0 && <div className="r7-table-wrap drink-service-table">
      <table aria-label="Order items">
        <thead><tr>{["Item", "Amount", "Status", "Cancel"].map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
        <tbody>{order.items.map(item => {
          const foodItem = item.destination === "KITCHEN";
          const status = foodItem
            ? order.served ? "Served" : serviceAllowed && roomService ? "Ready for room delivery" : productionServiceLabel({ stage: item.productionStage })
            : drinkServiceStatus(order, item);
          return <tr key={item.id}>
            <th scope="row">{item.quantity} × {item.name}</th><td>{money(item.totalMinor)}</td>
            <td>{status}</td>
            <td>{foodItem && !serviceOnHold && !["DRAFT", "CANCELLED", "VOIDED"].includes(order.status)
              ? <button type="button" disabled={busy || !!open} aria-label={`Cancel ${item.name}`}
                onClick={() => selectCancellation(`Cancel ${item.name}`, item.id)}>Cancel</button>
              : active && pending.includes(item) ? <button type="button" disabled={busy || !!open} aria-label={`Cancel ${item.name}`}
                onClick={() => select("CANCEL_DRINK", `Cancel ${item.name}`, item.id)}>Cancel</button> : "—"}</td>
          </tr>;
        })}
        </tbody>
      </table>
    </div>}
    <div className="drink-service-actions">
      {pending.length > 0 && <button type="button" className="r7-gold" disabled={busy || !!open}
        onClick={() => select("SERVE_ALL_DRINKS", `Confirm serving ${pending.reduce((sum, item) => sum + item.quantity, 0)} remaining drinks`)}>Serve remaining drinks</button>}
      {active && pending.length > 0 && <button type="button" disabled={busy || !!open}
        onClick={() => select("CANCEL_ALL_DRINKS", "Cancel all unserved drinks")}>Cancel all drinks</button>}
      {serviceAllowed && <button type="button" className="r7-gold" disabled={busy} onClick={() => select("SERVE", "Confirm food served")}>Confirm food served</button>}
      {finishPaidDrinks && <button type="button" className="r7-gold" disabled={busy} onClick={() => select("DRINK_READY", "Complete paid order")}>Complete paid order</button>}
      {active && <button type="button" disabled={busy} onClick={() => void showMenu()}>Add items</button>}
      {order.updatedAt && !order.awaitingForward && order.status !== "DRAFT" &&
        <button type="button" disabled={busy || serviceOnHold} onClick={() => void showMenu("edit")}>Edit order</button>}
      {!["DRAFT", "CANCELLED", "VOIDED"].includes(order.status) && !order.cancelRequested &&
        <button type="button" disabled={busy} onClick={() => selectCancellation("Confirm customer cancellation")}>Cancel order</button>}
    </div>
    {!serviceOnHold && editing === "add" && (products ? <section className="drink-service-menu" aria-label="Add items to order">
      <div className="drink-service-actions">
        <button type="button" aria-pressed={menuTab === "FOOD"} onClick={() => { setMenuTab("FOOD"); setMenuIndex(0); }}>Food</button>
        <button type="button" aria-pressed={menuTab === "DRINK"} onClick={() => { setMenuTab("DRINK"); setMenuIndex(0); }}>Drinks</button>
        <label>Search menu <input type="search" value={menuSearch} onChange={event => { setMenuSearch(event.target.value); setMenuIndex(0); }}/></label>
      </div>
      <div className="drink-service-menu-grid">{menuCards.slice(menuPage * 6, (menuPage + 1) * 6).map(card =>
        <MenuMealChoices key={card.id} card={card}>{(product, selectors) => <article>
          <h3>{card.name}</h3>{selectors}<strong>{money(product.priceMinor)}</strong>
          <MenuQuantity key={product.id} name={product.name} maximum={99} disabled={busy} onAdd={count => void addMenuItem(product, count)}/>
        </article>}</MenuMealChoices>)}</div>
      {!menuCards.length && <p>No matching menu items.</p>}
      {menuPages > 1 && <nav className="r7-menu-pagination" aria-label="Add items menu pages">
        <button type="button" disabled={menuPage === 0} onClick={() => setMenuIndex(menuPage - 1)}>Previous</button>
        <span>Page {menuPage + 1} of {menuPages}</span>
        <button type="button" disabled={menuPage + 1 === menuPages} onClick={() => setMenuIndex(menuPage + 1)}>Next</button>
      </nav>}
      <ExtraProteinServings products={extras} quantity={() => 0} onAdd={(product, count) => void addMenuItem(product, count)} disabled={busy}/>
    </section> : !message && <p>Loading menu…</p>)}
    {!serviceOnHold && editing === "edit" && order.updatedAt && <form className="drink-service-actions" onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const text = String(fields.get("reason") ?? "").trim();
      setMessage("");
      if (text.length < 5) {
        setMessage("Enter a reason of at least five characters.");
        return;
      }
      if (!order.updatedAt) {
        setMessage("Refresh this order before submitting a correction.");
        return;
      }
      setOpen({ action:"EDIT_ORDER", label:"Verify order correction", text, correction:{
        updatedAt: order.updatedAt, note: String(fields.get("note") ?? ""),
        ...(editItem ? { itemId:editItem, quantity:Number(fields.get("quantity")), productId:String(fields.get("replacement") || "") || undefined } : {}),
      } });
    }}>
      <label>Item to correct <select value={editItem} onChange={event => setEditItem(event.target.value)}>
        <option value="">Update the order note only</option>
        {order.items.map(item => <option key={item.id} value={item.id}>{item.quantity} × {item.name}</option>)}
      </select></label>
      {editItem && <div key={editItem} className="drink-service-actions">
        <label>Correct quantity <input name="quantity" type="number" min={0} max={99} required defaultValue={order.items.find(item => item.id === editItem)?.quantity}/></label>
        <label>Replacement <select name="replacement"><option value="">Keep this item</option>
          {(products ?? []).filter(product => product.productionClass === (order.items.find(item => item.id === editItem)?.destination === "KITCHEN" ? "FOOD" : "DRINK"))
            .map(product => <option key={product.id} value={product.id}>{product.name} · {money(product.priceMinor)}</option>)}</select></label>
      </div>}
      <label>Order note <input name="note" maxLength={200} defaultValue={order.notes ?? ""}/></label>
      <label>Reason for correction <input name="reason" required minLength={5} maxLength={500}/></label>
      <button type="submit" disabled={busy || !!open}>{open?.action === "EDIT_ORDER" ? "Reviewing…" : "Review correction"}</button>
    </form>}
    {!closed && open && <section ref={confirmation} className="drink-service-confirmation">
      <p>{open.action === "EDIT_ORDER" ? "Verify your staff details to submit this correction." : open.label}</p>
      <button type="button" onClick={() => setOpen(null)} disabled={busy}>Go back</button>
      {needsReason ? <form className="drink-service-actions" onSubmit={event => {
        event.preventDefault();
        const text = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
        if (text) setOpen({ ...open, text });
      }}>
        <label>Cancellation reason <input name="reason" maxLength={500} required/></label>
        <button type="submit" disabled={busy}>Continue to staff verification</button>
      </form> : confirmAtStation
        ? <button type="button" className="r7-gold" disabled={busy} onClick={() => void saveAction(confirmAtStation)}>Confirm cancellation</button>
        : <StaffServiceVerification key={`${open.action}-${open.itemId ?? ""}`} purpose="ORDER" submitLabel={open.action === "EDIT_ORDER" ? "Verify and send to manager" : "Verify and save"}
          onVerified={proof => saveAction(open, proof)}/>}
    </section>}
    {message && <p role="status">{message}</p>}
  </div>;
}
