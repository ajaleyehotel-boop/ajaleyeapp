"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Minus, Plus, ReceiptText, Search, ShoppingCart, Trash2 } from "lucide-react";

type Catalog = { connected: boolean; staff: { id: string; name: string } | null; outlets: { id: string; name: string; type: string }[]; products: { id: string; name: string; sku: string; category: string; priceMinor: number }[]; error?: string };
type CartItem = Catalog["products"][number] & { quantity: number };
const methods = ["CASH", "BANK_TRANSFER", "POS_CARD", "ROOM_CHARGE", "ONLINE", "COMPLIMENTARY"] as const;
const money = (minor: number) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(minor / 100);

export function NewSaleForm() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [outletId, setOutletId] = useState("");
  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<typeof methods[number]>("CASH");
  const [paymentReference, setPaymentReference] = useState("");
  const [discount, setDiscount] = useState("0");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => { void fetch("/api/pos/catalog", { cache: "no-store" }).then(async (response) => { const data = await response.json() as Catalog; setCatalog(data); if (data.outlets[0]) setOutletId(data.outlets[0].id); }).catch(() => setCatalog({ connected: false, staff: null, outlets: [], products: [], error: "Could not reach the sales database." })); }, []);
  const filtered = useMemo(() => (catalog?.products ?? []).filter((product) => `${product.name} ${product.sku} ${product.category}`.toLowerCase().includes(query.toLowerCase())).slice(0, 30), [catalog, query]);
  const subtotal = cart.reduce((sum, item) => sum + item.priceMinor * item.quantity, 0);
  const discountMinor = Math.max(0, Math.round((Number(discount) || 0) * 100));
  const service = Math.round(Math.max(0, subtotal - discountMinor) * 0.05);
  const tax = Math.round(Math.max(0, subtotal - discountMinor + service) * 0.075);
  const total = Math.max(0, subtotal - discountMinor + service + tax);

  function add(product: Catalog["products"][number]) { setMessage(null); setCart((items) => { const found = items.find((item) => item.id === product.id); return found ? items.map((item) => item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item) : [...items, { ...product, quantity: 1 }]; }); }
  function change(id: string, delta: number) { setCart((items) => items.map((item) => item.id === id ? { ...item, quantity: Math.max(1, item.quantity + delta) } : item)); }
  async function submitSale() {
    setMessage(null);
    if (!outletId || !cart.length) { setMessage({ tone: "error", text: "Select an outlet and add at least one item." }); return; }
    if (discountMinor > subtotal) { setMessage({ tone: "error", text: "Discount cannot exceed the subtotal." }); return; }
    setSubmitting(true);
    try {
      const response = await fetch("/api/pos/sales", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idempotencyKey: crypto.randomUUID(), outletId, paymentMethod, paymentReference: paymentReference || undefined, discountMinor, items: cart.map((item) => ({ productId: item.id, quantity: item.quantity })) }) });
      const result = await response.json() as { reference?: string; totalMinor?: number; error?: string };
      if (!response.ok) throw new Error(result.error || "Sale failed");
      setMessage({ tone: "success", text: `${result.reference} recorded successfully for ${money(result.totalMinor ?? total)}.` });
      setCart([]); setDiscount("0"); setPaymentReference("");
    } catch (error) { setMessage({ tone: "error", text: error instanceof Error ? error.message : "The sale could not be recorded." }); }
    finally { setSubmitting(false); }
  }

  return <div className="new-sale-workspace">
    <section className="sales-heading"><div><Link className="back-link" href="/owner/pos"><ArrowLeft/> Sales overview</Link><span>Persisted transaction entry</span><h1>New POS Sale</h1><p>Every completed sale records its outlet, operator, payment, inventory movement, and audit event.</p></div><div className="operator-card"><small>Current operator</small><b>{catalog?.staff?.name ?? "Not connected"}</b><span>{catalog?.connected ? "Secure owner session" : "Database required"}</span></div></section>
    {catalog === null ? <div className="data-state">Loading outlets and products…</div> : !catalog.connected ? <div className="data-state">{catalog.error ?? "Connect PostgreSQL and apply the migrations before recording sales."}</div> : null}
    {message && <div className={`sale-message ${message.tone}`}>{message.text}</div>}
    <div className="sale-builder">
      <section className="product-browser"><header><div><h2>1. Select outlet and items</h2><p>Prices are loaded from the product database.</p></div><select value={outletId} onChange={(event) => setOutletId(event.target.value)} aria-label="Sale outlet"><option value="">Select outlet</option>{catalog?.outlets.map((outlet) => <option value={outlet.id} key={outlet.id}>{outlet.name} · {outlet.type}</option>)}</select></header><label className="product-search"><Search/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search items by name, SKU or category…"/></label><div className="product-grid">{filtered.map((product) => <button onClick={() => add(product)} key={product.id}><span>{product.category}</span><b>{product.name}</b><small>{product.sku}</small><strong>{money(product.priceMinor)}</strong><Plus/></button>)}</div>{catalog?.connected && !filtered.length && <div className="sales-empty">No active products found. Add products to the database to begin selling.</div>}</section>
      <aside className="sale-cart"><header><ShoppingCart/><div><h2>Current Sale</h2><p>{cart.reduce((sum, item) => sum + item.quantity, 0)} item(s)</p></div><button aria-label="Clear cart" onClick={() => setCart([])}><Trash2/></button></header><div className="cart-lines">{cart.map((item) => <div className="cart-line" key={item.id}><div><b>{item.name}</b><small>{money(item.priceMinor)} each</small></div><div className="quantity-control"><button onClick={() => change(item.id, -1)}><Minus/></button><span>{item.quantity}</span><button onClick={() => change(item.id, 1)}><Plus/></button></div><strong>{money(item.priceMinor * item.quantity)}</strong><button className="remove-line" onClick={() => setCart((items) => items.filter((row) => row.id !== item.id))}><Trash2/></button></div>)}{!cart.length && <div className="empty-cart"><ReceiptText/><b>Your sale is empty</b><span>Select products to add them here.</span></div>}</div><div className="payment-fields"><label>Discount (₦)<input type="number" min="0" step="1" value={discount} onChange={(event) => setDiscount(event.target.value)}/></label><label>Payment method<select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value as typeof paymentMethod)}>{methods.map((method) => <option value={method} key={method}>{method.replaceAll("_", " ")}</option>)}</select></label><label>Payment reference <small>(optional)</small><input value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} placeholder="Bank, POS or external reference"/></label></div><dl className="sale-totals"><div><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div><div><dt>Discount</dt><dd>-{money(discountMinor)}</dd></div><div><dt>Service charge (5%)</dt><dd>{money(service)}</dd></div><div><dt>VAT (7.5%)</dt><dd>{money(tax)}</dd></div><div className="grand-total"><dt>Total</dt><dd>{money(total)}</dd></div></dl><button className="complete-sale" disabled={submitting || !catalog?.connected || !cart.length} onClick={() => void submitSale()}>{submitting ? "Recording sale…" : "Complete & Record Sale"}</button><p className="transaction-note">The operation is transactional: if any stock or payment step fails, nothing is saved.</p></aside>
    </div>
  </div>;
}
