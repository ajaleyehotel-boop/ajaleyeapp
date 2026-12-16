"use client";

import { roomDisplayLabel } from "@/lib/hotel-room-types";

import { BedDouble, ChefHat, ChevronLeft, ChevronRight, GlassWater, Minus, Plus, ShoppingBag, Utensils } from "lucide-react";
import Image from "next/image";
import { useRef, useState, type TouchEvent } from "react";
import { extraProteinPageSize, groupGuestMenu, isExtraProteinCategory, type GuestMenuCard, type GuestProduct as Product } from "@/lib/guest-menu";
import { MenuMealChoices } from "@/components/MenuMealChoices";
import { MenuQuantity } from "@/components/MenuQuantity";
import styles from "./GuestRoomService.module.css";

type GuestOrder = { reference: string; status: string; totalMinor: number; delivered: boolean; paid:boolean; productionTickets: { status: string; department: string }[] };
type OrderConfirmation = { reference: string | null; totalMinor: number };
const assetRoot = "/guest-room-service";
const money = (minor: number) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: minor % 100 ? 2 : 0 }).format(minor / 100);

function productImage(name: string) {
  if (/zobo/i.test(name)) return "chilled-zobo.png";
  if (/amala/i.test(name) && /gbegiri/i.test(name) && /ewedu/i.test(name)) return "amala-gbegiri-ewedu.png";
}

function MenuCard({ card, controls }: { card: GuestMenuCard; controls: (product: Product) => React.ReactNode }) {
  return <MenuMealChoices card={card}>{(product, selectors) => {
    const image = productImage(product.name);
    return <article className={styles.item}>
    {image ? <Image src={`${assetRoot}/${image}`} alt="" width={82} height={74} /> : <div className={styles.placeholder}>
      {product.productionClass === "FOOD" ? <ChefHat /> : <GlassWater />}
    </div>}
    <div className={styles.choices}>
      <h2>{card.name}</h2><small>{card.category}</small>
      {selectors}
    </div>
    <div className={styles.itemActions}><strong>{money(product.priceMinor)}</strong>{controls(product)}</div>
    </article>;
  }}</MenuMealChoices>;
}

function orderStatus(order: GuestOrder) {
  if (["VOIDED", "CANCELLED"].includes(order.status)) return "Cancelled";
  if (order.delivered) return "Delivered";
  const tickets = order.productionTickets;
  if (!tickets.length && order.status === "OPEN") return "Waiting for Reception";
  if (tickets.length && tickets.every(({ status }) => status === "COLLECTED")) return "Collected for room delivery";
  if (tickets.length && tickets.every(({ status }) => ["READY", "COLLECTED"].includes(status))) return "Ready for collection";
  if (tickets.some(({ status }) => status === "PREPARING")) return "Preparing";
  return "Received";
}

function OrderProgress({ order }: { order: GuestOrder }) {
  if (["VOIDED", "CANCELLED"].includes(order.status)) return null;
  const stages = ["NEW", "ACCEPTED", "PREPARING", "READY", "COLLECTED"];
  const foodLabels = ["Received", "Accepted", "Preparing", "Ready", "Collected for delivery", "Delivered"];
  const food = order.productionTickets.find(ticket => ticket.department === "KITCHEN");
  const drinks = order.productionTickets.filter(ticket => ticket.department !== "KITCHEN");
  const foodStage = order.delivered ? 5 : food ? stages.indexOf(food.status) : -1;
  const drinksAccepted = drinks.length > 0 && drinks.every(ticket => ticket.status !== "NEW");
  const drinksServed = drinks.length > 0 && drinks.every(ticket => ticket.status === "COLLECTED");

  return <div>
    {food && <section aria-label="Kitchen progress">
      <strong>Kitchen</strong>
      <ol>{foodLabels.map((label, index) => <li key={label} aria-current={foodStage === index ? "step" : undefined}>
        {index === foodStage ? <strong>{label} (current)</strong> : index < foodStage ? <>{label} ✓</> : label}
      </li>)}</ol>
    </section>}
    {drinks.length > 0 && <p><strong>Drinks</strong> {order.delivered ? "Delivered" : drinksServed
      ? "Served" : drinksAccepted ? "Accepted by Bar Services" : "Awaiting Bar Services acceptance"}</p>}
  </div>;
}

export function GuestRoomService({ roomId, qrToken, roomNumber, roomName, products, preview = false }: { roomId: string; qrToken?: string; roomNumber: string; roomName?: string | null; products: Product[]; preview?: boolean }) {
  const [view, setView] = useState<"menu" | "review" | "orders">("menu");
  const menuRef = useRef<HTMLDivElement>(null);
  const extraTouch = useRef<{ x: number; y: number } | null>(null);
  const [tab, setTab] = useState<"FOOD" | "DRINK">("FOOD");
  const [page, setPage] = useState(0);
  const [extraPage, setExtraPage] = useState(0);
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const [requestId, setRequestId] = useState("");
  const [message, setMessage] = useState("");
  const [receipt, setReceipt] = useState<OrderConfirmation | null>(null);
  const [orders, setOrders] = useState<GuestOrder[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [category, setCategory] = useState("");
  const pageSize = tab === "FOOD" && isExtraProteinCategory(category) ? extraProteinPageSize : 6;
  const menuProducts = products.filter((product) => product.productionClass === tab);
  const categories = [...new Set(menuProducts.map((product) => product.category))];
  const filtered = groupGuestMenu(menuProducts).filter((card) =>
    (!category || card.category === category) && card.choices.some(({ product }) =>
      `${product.name} ${product.category}`.toLowerCase().includes(search.trim().toLowerCase()),
    ),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const selected = products.filter((p) => cart[p.id] > 0);
  const total = selected.reduce((sum, product) => sum + product.priceMinor * cart[product.id], 0);
  const count = selected.reduce((sum, product) => sum + cart[product.id], 0);
  const extras = products.filter((p) => p.productionClass === "FOOD" && isExtraProteinCategory(p.category));
  const extraPages = Math.max(1, Math.ceil(extras.length / extraProteinPageSize));
  const currentExtraPage = Math.min(extraPage, extraPages - 1);
  const visibleExtras = extras.slice(currentExtraPage * extraProteinPageSize, (currentExtraPage + 1) * extraProteinPageSize);

  function changeView(next: typeof view) {
    setMessage("");
    if (next === "review") setExtraPage(0);
    setView(next);
    window.scrollTo(0, 0);
  }

  function quantity(id: string, step: number) {
    if (busy || requestId) return;
    if (step > 0 && !cart[id] && selected.length >= 30) {
      setMessage("Please place your current order before adding more items.");
      return;
    }
    setCart((previous) => ({ ...previous, [id]: Math.max(0, Math.min(20, (previous[id] ?? 0) + step)) }));
  }

  function swipe(event: TouchEvent) {
    const end = event.changedTouches[0]?.clientX;
    if (touchStart !== null && end !== undefined && Math.abs(end - touchStart) > 65) {
      setPage((previous) => Math.min(pages - 1, Math.max(0, previous + (end < touchStart ? 1 : -1))));
    }
    setTouchStart(null);
  }

  function stepPage(step: number) {
    setPage((previous) => Math.min(pages - 1, Math.max(0, previous + step)));
    menuRef.current?.scrollIntoView({ block: "start" });
  }

  function stepExtras(step: number) {
    setExtraPage(Math.max(0, Math.min(extraPages - 1, currentExtraPage + step)));
  }

  function swipeExtras(event: TouchEvent) {
    const start = extraTouch.current;
    extraTouch.current = null;
    const end = event.changedTouches[0];
    if (!start || !end) return;
    const dx = end.clientX - start.x;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(end.clientY - start.y) * 1.4) stepExtras(dx < 0 ? 1 : -1);
  }

  async function send(action: "order" | "orders") {
    if (busy) return;
    if (preview) {
      if (action === "orders") setOrders([]);
      else {
        setReceipt({ reference: null, totalMinor: total });
        setCart({});
        setNote("");
        changeView("orders");
      }
      return;
    }
    const currentCode = code.trim();
    if (!/^[0-9]{4}$/.test(currentCode)) {
      setMessage("Enter the four-digit room-service PIN from Reception.");
      return;
    }
    const key = action === "order" ? requestId || crypto.randomUUID() : "";
    if (key) setRequestId(key);
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/guest-room-service", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action, code: currentCode, roomId, qrToken,
          ...(action === "order" ? {
            requestId: key, note,
            items: selected.map(({ id, priceMinor }) => ({ productId: id, priceMinor, quantity: cart[id] })),
          } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (action === "order" && response.status < 500) setRequestId("");
        setMessage(data.error);
        return;
      }
      if (action === "orders") setOrders(data.orders);
      else {
        setReceipt({ reference: data.reference, totalMinor: data.totalMinor });
        setCart({});
        setNote("");
        setRequestId("");
        setOrders(null);
        changeView("orders");
      }
    } catch {
      setMessage(action === "order" ? "Couldn’t confirm your order. Retry here to avoid a duplicate." : "Couldn’t load your orders. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const stayCodeField = <label className={styles.field}>4-digit room-service PIN
    <input value={code} onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, "").slice(0, 4))} maxLength={4} type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{4}" disabled={busy} placeholder="Enter your four-digit PIN" />
  </label>;
  const counter = (product: Product) => <div className={styles.counter}>
    {cart[product.id] > 0 && <>
      <button type="button" aria-label={`Remove one ${product.name}`} onClick={() => quantity(product.id, -1)} disabled={busy || !!requestId}><Minus size={16} /></button>
      <span>{cart[product.id]}</span>
    </>}
    <button type="button" aria-label={`Add ${product.name}`} onClick={() => quantity(product.id, 1)} disabled={busy || !!requestId || cart[product.id] >= 20}><Plus size={16} /></button>
  </div>;
  const menuQuantity = (product: Product) => <>
    <MenuQuantity key={product.id} name={product.name} maximum={20-(cart[product.id]??0)}
      disabled={busy||!!requestId} onAdd={(count)=>quantity(product.id,count)}/>
    {cart[product.id]>0&&<small>{cart[product.id]} in order</small>}
  </>;

  return <main className={styles.portal}>
    <header className={styles.header}>
      <button onClick={() => changeView("menu")} disabled={busy || view === "menu"} aria-label="Back to menu"><ChevronLeft /></button>
      <div><strong>AJALEYE</strong><small>HOTEL &amp; SUITES</small></div>
      <button onClick={() => changeView("orders")} disabled={busy} aria-label="Track orders"><ShoppingBag /></button>
    </header>
    <section className={`${styles.hero} ${view === "menu" ? styles.heroImage : ""}`}>
      <span className={styles.room}><BedDouble size={17} /> {roomDisplayLabel(roomNumber, roomName)}</span>
      <h1>{view === "menu" ? "Room service" : view === "review" ? "Review order" : "Your orders"}</h1>
      {view === "menu" && <p>Food and drinks delivered to your room</p>}
    </section>
    <div className={styles.content}>
      {preview && <p>Preview · Orders are disabled</p>}
      {view === "menu" && <>
        <nav className={styles.tabs} aria-label="Menu category">
          {(["FOOD", "DRINK"] as const).map((value) => <button key={value} type="button" aria-pressed={tab === value} onClick={() => { setTab(value); setCategory(""); setPage(0); setSearch(""); }}>
            {value === "FOOD" ? <><Utensils size={18} /> Food</> : <><GlassWater size={18} /> Drinks</>}
          </button>)}
        </nav>
        <label className={styles.field}>Search {tab === "FOOD" ? "food" : "drinks"}<input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} /></label>
        <label className={styles.field}>Category<select value={category} onChange={(event) => { setCategory(event.target.value); setPage(0); }}>
          <option value="">All categories</option>{categories.map((option) => <option key={option}>{option}</option>)}
        </select></label>
        <div ref={menuRef} className={styles.menu} onTouchStart={(event) => setTouchStart(event.touches[0]?.clientX ?? null)} onTouchEnd={swipe}>
          {filtered.slice(page * pageSize, (page + 1) * pageSize).map((card) => <MenuCard key={card.id} card={card} controls={menuQuantity} />)}
          {!filtered.length && <p>No matching items are available.</p>}
        </div>
        {pages > 1 && <nav className={styles.pagination} aria-label="Menu pages">
          <button onClick={() => stepPage(-1)} disabled={page === 0}><ChevronLeft size={16} /> Previous</button>
          <span>Page {page + 1} of {pages}</span>
          <button onClick={() => stepPage(1)} disabled={page + 1 >= pages}>Next <ChevronRight size={16} /></button>
        </nav>}
        <div className={styles.sticky}><button className={styles.gold} disabled={!count} onClick={() => changeView("review")}><ShoppingBag size={18} /> View order {count > 0 && `· ${count} · ${money(total)}`}</button></div>
      </>}
      {view === "review" && <>
        <div className={styles.menu}>{selected.map((product) => <article key={product.id} className={styles.item}>
          <div><h2>{product.name}</h2><small>{money(product.priceMinor)} each</small></div>
          <div className={styles.itemActions}><strong>{money(product.priceMinor * cart[product.id])}</strong>{counter(product)}</div>
        </article>)}</div>
        {!!extras.length && <details className={styles.extras}><summary>Extra protein servings</summary>
          <div className={styles.menu} onTouchStart={(event) => {
            const touch = event.touches[0];
            extraTouch.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
          }} onTouchCancel={() => { extraTouch.current = null; }} onTouchEnd={swipeExtras}>
            {visibleExtras.map((product) => <article key={product.id} className={styles.item}>
              <span>{product.name} · {money(product.priceMinor)} each</span>
              <div className={styles.itemActions}>{menuQuantity(product)}</div>
            </article>)}
          </div>
          {extraPages > 1 && <nav className={styles.pagination} aria-label="Extra protein pages">
            <button type="button" onClick={() => stepExtras(-1)} disabled={currentExtraPage === 0}><ChevronLeft size={16} /> Previous</button>
            <span role="status">Page {currentExtraPage + 1} of {extraPages}</span>
            <button type="button" onClick={() => stepExtras(1)} disabled={currentExtraPage + 1 === extraPages}>Next <ChevronRight size={16} /></button>
          </nav>}
        </details>}
        <label className={styles.field}>Special request (optional)<textarea maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} disabled={busy || !!requestId} /></label>
        {!preview && stayCodeField}
        <div className={styles.total}><span>Order total</span><strong>{money(total)}</strong></div>
        <button className={styles.gold} disabled={busy || !count} onClick={() => void send("order")}>{preview ? "Try placing an order" : busy ? "Submitting…" : requestId ? "Retry order" : "Place order"}</button>
      </>}
      {view === "orders" && <>
        {receipt && <div role="status">
          {receipt.reference
            ? <p>Order received · <strong>{receipt.reference}</strong></p>
            : <p>Preview complete. No order was placed.</p>}
          <div className={styles.total}><span>Order total</span><strong>{money(receipt.totalMinor)}</strong></div>
        </div>}
        {!preview && stayCodeField}
        <button className={styles.gold} disabled={busy} onClick={() => void send("orders")}>{busy ? "Checking…" : orders ? "Refresh orders" : "Show my orders"}</button>
        <div className={styles.menu}>{orders?.map((order) => <article className={styles.item} key={order.reference}>
          <div><strong>{order.reference}</strong><br /><span>{orderStatus(order)}{order.paid&&" · Paid"}</span><OrderProgress order={order}/></div>
          <strong>{money(order.totalMinor)}</strong>
        </article>)}</div>
        {orders?.length === 0 && <p>No room service orders for this stay yet.</p>}
      </>}
      {message && <p className={styles.message} role="alert">{message}</p>}
    </div>
  </main>;
}
