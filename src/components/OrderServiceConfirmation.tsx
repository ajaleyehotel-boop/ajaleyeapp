"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { StaffServiceVerification } from "@/components/StaffServiceVerification";
import { money, operation } from "@/components/StaffRedesignUI";
import type { RedesignOrder } from "@/lib/staff-redesign";
import { canRecordService, drinkServiceStatus, productionServiceLabel } from "@/lib/staff-order-view";
import "./order-service-confirmation.css";

type Action = "SERVE" | "DRINK_READY" | "ACCEPT_DRINKS" | "SERVE_DRINK" | "CANCEL_DRINK" |
  "SERVE_ALL_DRINKS" | "CANCEL_ALL_DRINKS" | "ADD_ITEM" | "CANCEL";
type Selection = { action: Action; label: string; itemId?: string; productId?: string; quantity?: number; text?: string };
type MenuItem = { id: string; name: string; priceMinor: number; productionClass: "FOOD" | "DRINK" };

export function OrderServiceConfirmation({ order }: { order: RedesignOrder }) {
  const router = useRouter();
  const [open, setOpen] = useState<Selection | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<"add" | "cancel" | null>(null);
  const [products, setProducts] = useState<MenuItem[] | null>(null);
  const drinks = order.items.filter(item => item.destination !== "KITCHEN");
  const food = order.items.find(item => item.destination === "KITCHEN");
  const cancelledDrinks = order.cancelledDrinks ?? [];
  const active = !order.served && !["DRAFT", "CANCELLED", "VOIDED", "COMPLETED"].includes(order.status);
  const pending = !order.served && !["DRAFT", "CANCELLED", "VOIDED"].includes(order.status)
    ? drinks.filter(item => drinkServiceStatus(order, item) === "Not served") : [];
  const serviceAllowed = Boolean(food) && canRecordService(order);
  const finishPaidDrinks = !food && order.served && order.paymentStatus === "Paid" && !["DRAFT","CANCELLED","VOIDED","COMPLETED"].includes(order.status);
  const roomService = order.device === "guest-room-service";

  function select(action: Action, label: string, itemId?: string) {
    setOpen({ action, label, itemId });
    setMessage("");
  }

  async function showMenu() {
    setEditing(editing === "add" ? null : "add");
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

  return <div className="order-service-confirmation">
    {food && <p role="status"><strong>Food service</strong> {order.served ? "Served"
      : serviceAllowed ? (roomService ? "Ready for room delivery" : "Ready to serve")
      : productionServiceLabel({ stage: food.productionStage })}</p>}
    {roomService && pending.some(item => item.productionStage === "NEW") &&
      <button type="button" disabled={busy} onClick={() => select("ACCEPT_DRINKS", "Accept drinks order")}>Accept Drinks Order</button>}
    {(drinks.length > 0 || cancelledDrinks.length > 0) && <div className="r7-table-wrap drink-service-table">
      <table aria-label="Drinks service">
        <thead><tr>{["Drink", "Price", "Serve", "Cancel"].map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
        <tbody>{drinks.map(item => {
          const status = drinkServiceStatus(order, item);
          const actionable = pending.includes(item);
          return <tr key={item.id}>
            <th scope="row">{item.quantity} × {item.name}</th><td>{money(item.totalMinor)}</td>
            <td>{actionable ? <button type="button" disabled={busy} aria-label={`Serve ${item.name}`}
              onClick={() => select("SERVE_DRINK", `Serve ${item.name}`, item.id)}>Serve</button> : status}</td>
            <td>{actionable && active ? <button type="button" disabled={busy} aria-label={`Cancel ${item.name}`}
              onClick={() => select("CANCEL_DRINK", `Cancel ${item.name}`, item.id)}>Cancel</button> : "—"}</td>
          </tr>;
        })}
        {cancelledDrinks.map(item => <tr key={item.id}>
          <th scope="row">{item.quantity} × {item.name}</th><td><s>{money(item.totalMinor)}</s></td><td>—</td><td>Cancelled</td>
        </tr>)}</tbody>
        {pending.length > 0 && <tfoot><tr><th scope="row" colSpan={2}>Unserved drinks</th>
          <td><button type="button" disabled={busy} onClick={() => select("SERVE_ALL_DRINKS", "Serve all unserved drinks")}>Serve all</button></td>
          <td>{active && <button type="button" disabled={busy} onClick={() => select("CANCEL_ALL_DRINKS", "Cancel all unserved drinks")}>Cancel all</button>}</td>
        </tr></tfoot>}
      </table>
    </div>}
    <div className="drink-service-actions">
      {serviceAllowed && <button type="button" className="r7-gold" disabled={busy} onClick={() => select("SERVE", "Confirm food served")}>Confirm food served</button>}
      {finishPaidDrinks && <button type="button" className="r7-gold" disabled={busy} onClick={() => select("DRINK_READY", "Complete paid order")}>Complete paid order</button>}
      {active && <button type="button" disabled={busy} onClick={() => void showMenu()}>Add items</button>}
      {!["DRAFT", "CANCELLED", "VOIDED", "COMPLETED"].includes(order.status) && !order.cancelRequested &&
        <button type="button" disabled={busy} onClick={() => { setOpen(null); setEditing(editing === "cancel" ? null : "cancel"); }}>Cancel order</button>}
    </div>
    {editing === "add" && (products ? <form className="drink-service-actions" onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const product = products.find(item => item.id === fields.get("product"));
      if (!product) return;
      const quantity = Number(fields.get("quantity"));
      setOpen({ action: "ADD_ITEM", label: `Add ${quantity} × ${product.name}`, productId: product.id, quantity });
    }}>
      <label>Menu item <select name="product" required defaultValue="">
        <option value="" disabled>Select a menu item</option>
        {products.map(product => <option key={product.id} value={product.id}>{product.name} · {money(product.priceMinor)}</option>)}
      </select></label>
      <label>Quantity <input name="quantity" type="number" min={1} max={99} defaultValue={1} required/></label>
      <button type="submit" disabled={busy || !products.length}>Review addition</button>
    </form> : !message && <p>Loading menu…</p>)}
    {editing === "cancel" && <form className="drink-service-actions" onSubmit={event => {
      event.preventDefault();
      const text = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
      if (text) setOpen({ action: "CANCEL", label: "Request cancellation of the whole order", text });
    }}>
      <label>Cancellation reason <input name="reason" maxLength={500} required/></label>
      <button type="submit" disabled={busy}>Review cancellation</button>
    </form>}
    {open && <section>
      <p>{open.label}</p>
      <button type="button" onClick={() => setOpen(null)} disabled={busy}>Go back</button>
      <StaffServiceVerification key={`${open.action}-${open.itemId ?? open.productId ?? ""}`} purpose="ORDER" submitLabel="Verify and save" onVerified={async proof => {
        setBusy(true);
        setMessage("");
        try {
          const result = await operation({ ...open, orderId: order.id, verificationToken: proof.token, deviceId: proof.deviceId });
          setOpen(null);
          setEditing(null);
          setMessage(result.orderCompleted ? "Order completed." : open.action === "CANCEL" ? "Cancellation sent for approval." : "Order updated.");
          router.refresh();
        } catch (failure) {
          setMessage(failure instanceof Error ? failure.message : "The order could not be updated.");
        } finally {
          setBusy(false);
        }
      }}/>
    </section>}
    {message && <p role="status">{message}</p>}
  </div>;
}
