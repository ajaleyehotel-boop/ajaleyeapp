"use client";

import { PersonNameInput } from "@/components/PersonNameInput";
import Image from "next/image";
import Link from "next/link";
import { carWashLogout } from "@/app/actions/auth";
import { useEffect, useEffectEvent, useRef, useState, type FormEvent, type ReactNode, type TouchEvent } from "react";
import {
  ChevronLeft, ChevronRight, Coins,
  History, House, KeyRound, Package, Plus, Settings2, X,
} from "lucide-react";
import type { CarWashData } from "@/lib/car-wash-data";
import { carWashPeriods, type CarWashPeriod, type CarWashPortal } from "@/lib/car-wash-policy";
import { staffPaymentLabels, staffPaymentMethods, type StaffPaymentMethod } from "@/lib/staff-payment-method";
import { orderDateKey } from "@/lib/staff-order-view";
import { CarWashStationLogin } from "./CarWashStationLogin";
import { CarWashStaffPinSettings } from "./CarWashStaffPinSettings";
import { CarWashHandoverFilter } from "./CarWashHandoverFilter";
import styles from "./CarWashPortal.module.css";

type Job = CarWashData["jobs"][number];
type StockEntry = CarWashData["stockHistory"][number];
type Rate = CarWashData["services"][number];
type Supply = CarWashData["supplies"][number];
type View = "overview" | "supplies" | "history" | "rates" | "login" | "handover";
type Dialog = { type: "new" } | { type: "job"; job: Job } |
  { type: "stage" | "pay" | "debt"; job: Job } |
  { type: "stock" | "restock"; resource?: Supply["resource"] } |
  { type: "submitHandover" | "confirmHandover" } |
  { type: "editStock" | "removeStock"; entry: StockEntry } |
  { type: "rate"; rate?: Rate; name?: string } | { type: "remove"; rate: Rate };
type Pending = { requestId: string; payload: Record<string, unknown> };

const nav = [
  ["overview", "Washes", House], ["supplies", "Supplies", Package],
  ["handover", "Cash Handover", Coins], ["history", "History", History],
  ["rates", "Services & Rates", Settings2], ["login", "Station Login", KeyRound],
] as const;
const supplies = {
  FUEL: { name: "Fuel", asset: "fuel" },
  LIQUID_WASH: { name: "Liquid Wash", asset: "liquid-wash" },
  ENGINE_OIL: { name: "Engine Oil", asset: "engine-oil" },
};
const formatter = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", minimumFractionDigits: 0, maximumFractionDigits: 2 });
const amount = (minor: number) => formatter.format(minor / 100);
const stamp = (value: string) => new Date(value).toLocaleString("en-GB", {
  timeZone: "Africa/Lagos", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
});
const toMinor = (value: FormDataEntryValue | null) => Math.round(Number(value) * 100);
const pageSize = 5;
const staffPages = ["overview", "supplies", "handover", "history"] as const;

function Pager({ length, page, setPage }: { length: number; page: number; setPage: (value: number) => void }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const lastPage = Math.ceil(length / pageSize) - 1;
  const turn = (step: number) => setPage(Math.max(0, Math.min(lastPage, page + step)));
  function finish(event: TouchEvent) {
    const from = start.current;
    start.current = null;
    const touch = event.changedTouches[0];
    if (!from || !touch) return;
    const dx = touch.clientX - from.x;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(touch.clientY - from.y) * 1.4) turn(dx < 0 ? 1 : -1);
  }
  if (length <= pageSize) return null;
  return <nav className={styles.pager} aria-label="Pages"
    onTouchStart={event => { const touch = event.touches[0]; start.current = touch && event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null; }}
    onTouchEnd={finish} onTouchCancel={() => { start.current = null; }}>
    <button type="button" disabled={page === 0} onClick={() => turn(-1)}><ChevronLeft/>Previous</button>
    <span role="status">{page * pageSize + 1}–{Math.min((page + 1) * pageSize, length)} of {length}</span>
    <button type="button" disabled={page === lastPage} onClick={() => turn(1)}>Next<ChevronRight/></button>
  </nav>;
}

function JobTable({ jobs, select, choosePayment, changeStage, empty }: {
  jobs: Job[]; select: (job: Job) => void; choosePayment: (job: Job, choice: StaffPaymentMethod | "debt") => void;
  changeStage: (job: Job) => void; empty: string;
}) {
  return <table className={styles.registerTable} aria-label="Wash register">
    <thead><tr><th scope="col" className={styles.registerWide}>Time</th><th scope="col">Washed</th><th scope="col">Price</th><th scope="col">Payment</th><th scope="col" className={styles.registerWide}>Status</th></tr></thead>
    <tbody>{jobs.length ? jobs.map(job => {
      const methods = [...new Set(job.payments.map(payment => payment.method))];
      const paid = methods.length > 1 ? "Mixed" : staffPaymentLabels[methods[0] as StaffPaymentMethod] ?? "Paid";
      const payment = job.balanceMinor === 0 ? paid : job.hasDebt ? "Debt" : job.balanceMinor < job.priceMinor ? "Part paid" : "Unpaid";
      const stageControl = job.stage === "COLLECTED" ? "Done" : <button type="button" onClick={() => changeStage(job)}>Mark done</button>;
      return <tr key={job.id}>
        <td className={styles.registerWide}>{stamp(job.createdAt)}</td>
        <th scope="row">{job.vehicleType}<small>{job.vehicleRef}</small><span className={styles.registerNarrow}>{stageControl}</span></th>
        <td>{amount(job.priceMinor)}</td>
        <td><select value="" aria-label={`Payment for ${job.vehicleType}, ${job.reference}`}
            onChange={event => {
              const choice = event.target.value;
              if (choice === "details") select(job);
              else if (choice) choosePayment(job, choice as StaffPaymentMethod | "debt");
            }}>
            <option value="" disabled>{payment}</option>
            {job.balanceMinor > 0 && <>
              {staffPaymentMethods.map(method => <option key={method} value={method}>{method === "BANK_TRANSFER" ? "Transfer" : method === "POS_CARD" ? "POS" : "Cash"}</option>)}
              <option value="debt">Debt</option>
            </>}
            <option value="details">View details</option>
          </select></td>
        <td className={styles.registerWide}>{stageControl}</td>
      </tr>;
    }) : <tr><td colSpan={5}>{empty}</td></tr>}</tbody>
  </table>;
}

function SupplyCards({ stock, purchases, open }: { stock: Supply[]; purchases: StockEntry[]; open?: (resource: Supply["resource"]) => void }) {
  return <div className={styles.supplyList}>{stock.map(item => {
    const details = supplies[item.resource];
    const totals = purchases.filter(entry => entry.resource === item.resource).reduce(
      (total, entry) => ({ litres: total.litres + entry.litres, cost: total.cost + (entry.costMinor ?? 0) }),
      { litres: 0, cost: 0 },
    );
    const content = <>
      <Image src={`/car-wash/${details.asset}.webp`} alt="" width={100} height={66}/>
      <span>
        <strong>{details.name}</strong>
        <small>{totals.litres.toLocaleString("en-NG", { maximumFractionDigits: 3 })} L bought · {amount(totals.cost)} spent</small>
        {item.needsRestock && <small className={styles.restockNeeded}>Restock requested</small>}
      </span>
    </>;
    return open
      ? <button type="button" className={styles.supply} key={item.resource} onClick={() => open(item.resource)}>{content}<ChevronRight aria-hidden="true"/></button>
      : <div className={styles.supply} key={item.resource}>{content}</div>;
  })}</div>;
}

function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);
  return <dialog ref={dialogRef} className={styles.modal} aria-label={title}
    onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className={styles.modalBody}>
      <header><h2>{title}</h2><button type="button" onClick={close} aria-label="Close"><X/></button></header>
      {children}
    </div>
  </dialog>;
}

export function CarWashPortal({ portal, initial, cacheScope, canManageStock = false, showHandover = false }: { portal: CarWashPortal; initial: CarWashData | null; cacheScope?: string; canManageStock?: boolean; showHandover?: boolean }) {
  const management = portal !== "staff";
  const sections = nav.filter(([id]) => management
    ? ["supplies", "handover", "rates", "login"].includes(id) : ["overview", "supplies", "handover"].includes(id));
  const [data, setData] = useState(initial);
  const [view, setView] = useState<View>(management ? showHandover ? "handover" : "supplies" : "overview");
  const staffPageIndex = staffPages.findIndex(page => page === view);
  const previousStaffPage = staffPages[staffPageIndex - 1];
  const nextStaffPage = staffPages[staffPageIndex + 1];
  const [period, setPeriod] = useState<CarWashPeriod>("today");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [stale, setStale] = useState(!initial);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [feedback, setFeedback] = useState(initial ? "" : "Car wash data is unavailable. Try refreshing.");
  const [error, setError] = useState("");
  const [method, setMethod] = useState<StaffPaymentMethod>("CASH");
  const [vehicle, setVehicle] = useState("");
  const [resource, setResource] = useState<Supply["resource"]>("FUEL");
  const [cashCount, setCashCount] = useState("");
  const [showHandoverDetail, setShowHandoverDetail] = useState(true);
  const selection = useRef<CarWashPeriod>("today");
  const handoverDate = useRef("");

  function cacheKey(next: CarWashPeriod) {
    return cacheScope ? `ajaleye:car-wash:2:${portal}:${cacheScope}:${next}:${handoverDate.current}` : null;
  }

  function remember(next: CarWashPeriod, report: CarWashData) {
    const key = cacheKey(next);
    if (!key) return;
    try { localStorage.setItem(key, JSON.stringify({ data: report, savedAt: new Date().toISOString() })); }
    catch { /* The report remains available in this tab if storage is disabled. */ }
  }

  function restore(next: CarWashPeriod) {
    const key = cacheKey(next);
    if (!key) return false;
    try {
      const cached = JSON.parse(localStorage.getItem(key) ?? "null") as { data: CarWashData; savedAt: string } | null;
      if (!cached?.data || !Number.isFinite(Date.parse(cached.savedAt))) return false;
      setData(cached.data);
      setPeriod(next);
      setCachedAt(cached.savedAt);
      return true;
    } catch { return false; }
  }

  const receiveInitial = useEffectEvent((report: CarWashData | null) => {
    if (!management) return;
    if (report) {
      if (!handoverDate.current) remember("today", report);
      setData(current => selection.current === "today" && !handoverDate.current || !current ? report : { ...current, supplies: report.supplies });
      if (selection.current === "today" && !handoverDate.current) {
        setPeriod("today");
        setStale(false);
        setCachedAt(null);
      }
    } else {
      setStale(true);
      restore(selection.current);
    }
  });
  useEffect(() => { receiveInitial(initial); }, [initial, cacheScope]);

  const reconnect = useEffectEvent(() => {
    if (stale && !loading && navigator.onLine && document.visibilityState === "visible") {
      void load(selection.current);
    }
  });
  useEffect(() => {
    const retry = () => reconnect();
    const timer = window.setInterval(retry, 20_000);
    window.addEventListener("online", retry);
    window.addEventListener("ajaleye-connectivity-restored", retry);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", retry);
      window.removeEventListener("ajaleye-connectivity-restored", retry);
    };
  }, []);

  function go(next: View) {
    if (dialog?.type === "new" && !busy) close();
    setView(next);
    setPage(0);
    setQuery("");
    if (!management && next !== "history" && next !== "handover" && (selection.current !== "today" || handoverDate.current)) void load("today", "");
    if (next === "handover" && view !== "handover") {
      setShowHandoverDetail(true);
      void load(selection.current, "");
    }
    window.scrollTo({ top: 0 });
  }

  async function load(next = period, day = handoverDate.current) {
    selection.current = next;
    handoverDate.current = day;
    setLoading(true);
    try {
      const result = await fetch(`/api/car-wash?portal=${portal}&period=${next}${day ? `&handoverDay=${encodeURIComponent(day)}` : ""}`, { cache: "no-store" });
      const body = await result.json();
      if (!result.ok) throw new Error(body.error);
      if (selection.current === next && handoverDate.current === day) {
        setData(body);
        setPeriod(next);
        remember(next, body);
        setStale(false);
        setCachedAt(null);
      }
    } catch (failure) {
      if (selection.current === next && handoverDate.current === day) {
        setStale(true);
        if (management && restore(next)) setFeedback("");
        else setFeedback(management ? "Couldn’t reach the database. No saved report is available for the requested period." : failure instanceof Error ? failure.message : "Couldn’t refresh car wash data.");
      }
    } finally {
      if (selection.current === next && handoverDate.current === day) setLoading(false);
    }
  }

  async function save(attempt: Pending) {
    setBusy(true);
    setError("");
    try {
      const result = await fetch("/api/car-wash", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ portal, ...attempt }),
      });
      const body = await result.json();
      if (!result.ok) throw new Error(body.error);
      setPending(null);
      setDialog(null);
      setFeedback(attempt.payload.action === "PAY_JOB" ? "Payment recorded." : "Saved.");
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function submit(payload: Record<string, unknown>) {
    if (busy) return;
    const attempt = pending && JSON.stringify(pending.payload) === JSON.stringify(payload)
      ? pending : { requestId: crypto.randomUUID(), payload };
    setError("");
    setPending(attempt);
    void save(attempt);
  }

  function open(value: Dialog) {
    if (management && stale) return;
    setError("");
    setPending(null);
    if (value.type === "new") {
      const rates = data?.services.filter(rate => rate.active && rate.name.trim().toLowerCase() !== "rug washing") ?? [];
      setVehicle(rates.find(rate => rate.name.toLowerCase() === "car")?.id ?? rates[0]?.id ?? "rug-washing");
    }
    if (value.type === "pay") setMethod("CASH");
    if (value.type === "stock" || value.type === "restock") setResource(value.resource ?? "FUEL");
    if (value.type === "submitHandover") setCashCount(data?.handover.submitted ? String(data.handover.submitted.countedMinor / 100) : "");
    if (value.type === "confirmHandover") setCashCount(String((data?.handover.submitted?.countedMinor ?? 0) / 100));
    setDialog(value);
  }

  function close() {
    if (busy) return;
    setPending(null);
    setDialog(null);
    setError("");
  }

  function onForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog) return;
    const fields = new FormData(event.currentTarget);
    switch (dialog.type) {
      case "new":
        submit({ action: "CREATE_JOB", rateId: vehicle, agreedPriceMinor: vehicle === "rug-washing" ? toMinor(fields.get("agreedPrice")) : undefined, vehicleRef: fields.get("vehicleRef") });
        break;
      case "stage":
        submit({ action: "FINISH_JOB", jobId: dialog.job.id, expectedStage: dialog.job.stage });
        break;
      case "pay":
        submit({ action: "PAY_JOB", jobId: dialog.job.id, method, amountMinor: toMinor(fields.get("amount")), confirmed: fields.has("confirmed"), reference: fields.get("reference") || undefined });
        break;
      case "debt":
        submit({ action: "SAVE_DEBT", jobId: dialog.job.id, name: fields.get("name"), phone: fields.get("phone") });
        break;
      case "rate":
        submit({ action: "SAVE_RATE", rateId: dialog.rate?.id, name: fields.get("name"), priceMinor: toMinor(fields.get("rate")) });
        break;
      case "remove":
        submit({ action: "REMOVE_RATE", rateId: dialog.rate.id });
        break;
      case "editStock":
        submit({ action: "EDIT_STOCK", entryId: dialog.entry.id, reason: fields.get("reason"), litres: Number(fields.get("litres")),
          costMinor: toMinor(fields.get("cost")), paidFromTill: fields.get("paidFromTill") === "yes", note: fields.get("note") || undefined });
        break;
      case "removeStock":
        submit({ action: "REMOVE_STOCK", entryId: dialog.entry.id, reason: fields.get("reason") });
        break;
      case "stock":
        submit({ action: "RECORD_STOCK", resource, type: "PURCHASE", litres: Number(fields.get("litres")),
          costMinor: toMinor(fields.get("cost")), paidFromTill: fields.get("paidFromTill") === "yes", note: fields.get("note") || undefined });
        break;
      case "restock":
        submit({ action: "REQUEST_RESTOCK", resource });
        break;
      case "submitHandover":
        if (data) submit({ action: "SUBMIT_HANDOVER", day: data.handover.day, expectedMinor: data.handover.expectedMinor, countedMinor: toMinor(fields.get("cash")) });
        break;
      case "confirmHandover":
        if (data) submit({ action: "CONFIRM_HANDOVER", day: data.handover.day, receivedMinor: toMinor(fields.get("cash")) });
        break;
    }
  }

  const jobs = (data?.jobs ?? []).filter(job =>
    (job.inPeriod || view === "overview" && (job.stage !== "COLLECTED" || job.balanceMinor > 0)) &&
    [job.vehicleType, job.vehicleRef, job.reference, job.staff].some(value => value.toLowerCase().includes(query.trim().toLowerCase())));
  const ledger = data?.stockHistory.filter(entry => entry.type === "PURCHASE") ?? [];
  const length = view === "supplies" ? ledger.length : jobs.length;
  const activePage = Math.min(page, Math.max(0, Math.ceil(length / pageSize) - 1));
  const shown = <JobTable jobs={jobs.slice(activePage * pageSize, (activePage + 1) * pageSize)}
    select={job => open({ type: "job", job })} changeStage={job => open({ type: "stage", job })}
    choosePayment={(job, choice) => {
      if (choice === "debt") open({ type: "debt", job });
      else { open({ type: "pay", job }); setMethod(choice); }
    }}
    empty={query ? "No matching wash jobs." : "No wash jobs here yet."}/>;
  const showWashForm = dialog?.type === "new";
  const activeRate = data?.services.find(rate => rate.id === vehicle && rate.active);
  const first = view === "overview";
  const modalTitle = dialog?.type === "new" ? "New Wash" : dialog?.type === "job" ? dialog.job.reference :
    dialog?.type === "stage" ? "Mark done" : dialog?.type === "pay" ? "Record Payment" :
    dialog?.type === "debt" ? "Save as Debt" : dialog?.type === "rate" ? (dialog.rate ? "Edit Service Rate" : "Add Service") :
    dialog?.type === "editStock" ? "Edit Stock Entry" : dialog?.type === "removeStock" ? "Delete Stock Entry" :
    dialog?.type === "remove" ? "Remove Service" : dialog?.type === "stock" ? "Record Purchase" : dialog?.type === "restock" ? "Request Restock" :
    dialog?.type === "submitHandover" ? "Submit cash handover" : dialog?.type === "confirmHandover" ? "Confirm cash received" : "";
  const restockPending = dialog?.type === "restock" && data?.supplies.some(item => item.resource === resource && item.needsRestock);
  const handover = data?.handover;
  const submittedHandover = handover?.submitted;
  const variance = submittedHandover
    ? (submittedHandover.receivedMinor ?? submittedHandover.countedMinor) - Math.max(0, submittedHandover.expectedMinor) : 0;
  const cashChanged = !!handover && !!submittedHandover &&
    (handover.cashMinor !== submittedHandover.cashMinor || handover.tillCostsMinor !== submittedHandover.tillCostsMinor);
  const cashDifference = handover && cashCount !== ""
    ? Math.round(Number(cashCount) * 100) - Math.max(0, handover.expectedMinor) : null;

  return <div className={`${styles.shell} ${management ? styles.management : styles.staffRegister}`}>
    <main className={management ? `${styles.main} sales-page` : styles.main}>
      {management ? <header className={styles.top}><h1>Car Wash Management</h1></header> : <>
        <header className={styles.registerTop}>
          <div className={styles.registerIdentity}><span aria-hidden="true">A</span><div><strong>Ajaleye</strong><h1>Car Wash Register</h1></div></div>
          <time dateTime={orderDateKey(new Date().toISOString())}>{new Intl.DateTimeFormat("en-GB", {
            timeZone: "Africa/Lagos", day: "2-digit", month: "2-digit", year: "numeric",
          }).format(new Date())}</time>
        </header>
        <nav className={styles.registerNav} aria-label="Car wash sections">
          {sections.map(([id, label]) => <button type="button" key={id} aria-current={view === id ? "page" : undefined}
            onClick={() => go(id)}>{label}</button>)}
        </nav>
      </>}
      {management && <Link className="view-all-link" href={`/${portal}/car-wash/financials`}>View financials</Link>}
      {management && <nav className={styles.managementNav} aria-label="Car wash management">
        {sections.map(([id, label, Icon]) => <button type="button" key={id} aria-current={view === id ? "page" : undefined} onClick={() => go(id)}><Icon/>{label}</button>)}
      </nav>}
      {(feedback || management && stale) && <p role="status" className={styles.feedback}>
        {management && stale && data ? cachedAt ? "Showing saved records from " + stamp(cachedAt) + ". Changes require a connection." : "Showing the last loaded records. Changes require a connection." : feedback}
        {stale && <> <button type="button" disabled={loading} onClick={() => void load(selection.current)}>{loading ? "Connecting…" : "Retry"}</button></>}
      </p>}
      {!management && first && <>
        <section className={styles.panel}>
          <div className={styles.registerHeading}><h2>Today’s washes</h2>
            <button type="button" className={styles.gold} aria-expanded={showWashForm}
              onClick={() => showWashForm ? close() : open({ type: "new" })}><Plus/>{showWashForm ? "Close form" : "Add wash"}</button>
          </div>
          {showWashForm && <form className={styles.inlineWashForm} onSubmit={onForm}>
            <div className={styles.inlineWashFields}>
              <label>What was washed<select value={vehicle} onChange={event => setVehicle(event.target.value)} required>
                <option value="">Select a service</option>
                {data?.services.filter(rate => rate.active && rate.name.trim().toLowerCase() !== "rug washing").map(rate => <option key={rate.id} value={rate.id}>{rate.name}</option>)}
                <option value="rug-washing">Rug</option>
              </select></label>
              {vehicle === "rug-washing"
                ? <label>Agreed price (₦)<input name="agreedPrice" type="number" min=".01" step=".01" inputMode="decimal" required/></label>
                : <label>Price (₦)<input value={activeRate ? activeRate.priceMinor / 100 : ""} readOnly/></label>}
            </div>
            <details><summary>Add a reference (optional)</summary>
              <label>{vehicle === "rug-washing" ? "Rug reference" : "Number plate or ticket"}<input name="vehicleRef" maxLength={24}/></label>
            </details>
            <button type="submit" className={styles.gold} disabled={!vehicle || busy}>{busy ? "Saving…" : "Save wash"}</button>
            {error && <p role="alert" className={styles.error}>{error}</p>}
          </form>}
          {shown}<Pager length={jobs.length} page={activePage} setPage={setPage}/>
        </section>
        {data && <dl className={styles.registerTotals}>
          <div><dt>Payments received</dt><dd>{amount(data.handover.cashMinor + data.handover.nonCashMinor)}</dd></div>
          <div><dt>Cash to hand over</dt><dd>{amount(Math.max(0, data.handover.expectedMinor))}</dd></div>
        </dl>}
      </>}
      {!management && view === "history" && <section className={styles.panel}>
        <div className={styles.filters}>
          <label>Search jobs<input type="search" value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} placeholder="Vehicle, ticket, or attendant"/></label>
          <label>Period<select value={period} disabled={loading} onChange={event => { setPage(0); void load(event.target.value as CarWashPeriod); }}>
            {Object.entries(carWashPeriods).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          {data && <p className={styles.total}>Payments received <strong>{amount(data.salesMinor)}</strong></p>}
        </div>
        {shown}<Pager length={jobs.length} page={activePage} setPage={setPage}/>
      </section>}
      {!management && view === "supplies" && <section className={styles.panel}>
        <div className={styles.registerHeading}><h2>Supplies bought today</h2><button className={styles.gold} type="button" onClick={() => open({ type: "stock" })}>Add purchase</button></div>
        <table className={styles.registerTable} aria-label="Supply purchases">
          <thead><tr><th scope="col">Supply</th><th scope="col">Litres</th><th scope="col">Cost</th><th scope="col">From till</th></tr></thead>
          <tbody>{ledger.length ? ledger.slice(activePage * pageSize, (activePage + 1) * pageSize).map(entry => <tr key={entry.id}>
            <th scope="row">{supplies[entry.resource].name}</th><td>{entry.litres}</td><td>{amount(entry.costMinor ?? 0)}</td><td>{entry.paidFromTill ? "Yes" : "No"}</td>
          </tr>) : <tr><td colSpan={4}>No purchases recorded today.</td></tr>}</tbody>
          <tfoot><tr><th scope="row" colSpan={2}>Total spending</th><td>{amount(data?.spendingMinor ?? 0)}</td><td/></tr></tfoot>
        </table>
        <Pager length={ledger.length} page={activePage} setPage={setPage}/>
        <div className={styles.actions}><button type="button" onClick={() => open({ type: "restock" })}>Request restock</button></div>
      </section>}
      {view === "handover" && data && <section className={styles.panel}>
        <CarWashHandoverFilter portal={portal} day={data.handover.day} loading={loading}
          refreshKey={data.handover.submitted?.confirmedAt ?? data.handover.submitted?.submittedAt ?? ""}
          onDay={day => { if (day !== data.handover.day || stale) void load(period, day); }}
          onDetailVisibility={setShowHandoverDetail} formatMoney={amount}/>
        {showHandoverDetail && (loading ? <p role="status">Loading handover…</p> : <>
        <table className={`${styles.registerTable} ${styles.handoverDetail}`} aria-label="Daily handover details">
          <caption>{new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(`${data.handover.day}T12:00:00+01:00`))}</caption>
          <thead><tr><th scope="col">Handover detail</th><th scope="col">Amount (₦)</th></tr></thead>
          <tbody>
          <tr><th scope="row">Cash received</th><td>{amount(data.handover.cashMinor)}</td></tr>
          <tr><th scope="row">Transfer and POS</th><td>{amount(data.handover.nonCashMinor)}</td></tr>
          <tr><th scope="row">Purchases paid from till</th><td>−{amount(data.handover.tillCostsMinor)}</td></tr>
          <tr className={styles.handoverDue}><th scope="row">Cash to hand over</th><td>{amount(Math.max(0, data.handover.expectedMinor))}</td></tr>
          {submittedHandover && <>
            <tr><th scope="row">Expected at submission</th><td>{amount(Math.max(0, submittedHandover.expectedMinor))}</td></tr>
            <tr><th scope="row">Cash counted</th><td>{amount(submittedHandover.countedMinor)}</td></tr>
            {submittedHandover.receivedMinor !== null && <tr><th scope="row">Cash received by manager</th><td>{amount(submittedHandover.receivedMinor)}</td></tr>}
            <tr><th scope="row">Difference</th><td className={variance ? styles.handoverVariance : undefined}>
              {variance ? `${amount(Math.abs(variance))} ${variance < 0 ? "short" : "over"}` : "Cash matches"}
            </td></tr>
          </>}
        </tbody></table>
        {data.handover.expectedMinor < 0 && <p>Purchases exceeded cash received by {amount(-data.handover.expectedMinor)}.</p>}
        {data.handover.submitted && (() => {
          const record = data.handover.submitted;
          return <div className={styles.handoverRecord}>
            <p><strong>{record.confirmedAt ? "Confirmed" : "Awaiting manager confirmation"}</strong> · {stamp(record.confirmedAt ?? record.submittedAt)}</p>
            {cashChanged && <p className={styles.costDiscrepancy}>{record.confirmedAt ? "Cash totals changed after this handover was confirmed." : "Cash totals changed. Staff must update the handover before confirmation."}</p>}
          </div>;
        })()}
        <div className={styles.actions}>
          {!management && !data.handover.submitted?.confirmedAt && <button type="button" className={styles.gold} disabled={loading || stale}
            onClick={() => open({ type: "submitHandover" })}>{data.handover.submitted ? "Update handover" : "Submit handover"}</button>}
          {canManageStock && data.handover.submitted && !data.handover.submitted.confirmedAt && <button type="button" className={styles.gold}
            disabled={loading || stale || cashChanged} onClick={() => open({ type: "confirmHandover" })}>Confirm cash received</button>}
        </div>
        </>)}
      </section>}
      {management && data && view === "supplies" && <>
        <section className={styles.panel}>
          <h2>Supply Status</h2>
          <p className={styles.supplyPeriod}>Purchases · {carWashPeriods[period]}</p>
          <SupplyCards stock={data.supplies}
            purchases={ledger}
            open={canManageStock ? kind => open({ type: "stock", resource: kind }) : undefined}/>
          {canManageStock && <div className={styles.actions}>
            <button type="button" className={styles.gold} onClick={() => open({ type: "stock" })}>Record Purchase</button>
            <button type="button" onClick={() => open({ type: "restock" })}>Request Restock</button>
          </div>}
        </section>
        <section className={styles.panel}>
          <div className={styles.filters}>
            <h2>Stock History</h2>
            <label><select aria-label="History date filter" value={period} disabled={loading} onChange={event => { setPage(0); void load(event.target.value as CarWashPeriod); }}>
              {Object.entries(carWashPeriods).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label>
          </div>
          <div className="table-scroll"><table className={styles.stockHistory} aria-label="Stock history">
            <thead><tr><th scope="col">Stock</th><th scope="col">Litres</th><th scope="col">Cost</th>{canManageStock && <th scope="col">Actions</th>}</tr></thead>
            <tbody>{ledger.length === 0 ? <tr><td colSpan={canManageStock ? 4 : 3} className={styles.empty}>No entries in this period.</td></tr> :
              ledger.slice(activePage * pageSize, (activePage + 1) * pageSize).map(entry => <tr key={entry.id}>
                <th scope="row">{supplies[entry.resource].name}<small>{stamp(entry.recordedAt)}</small>{entry.note && <small>{entry.note}</small>}</th>
                <td>{entry.litres.toLocaleString("en-NG")}</td>
                <td>{entry.costMinor == null ? "—" : amount(entry.costMinor)}
                  {entry.paidFromTill && <small>Paid from till</small>}
                  {entry.originalCostMinor != null && entry.originalCostMinor !== entry.costMinor &&
                    <small className={styles.costDiscrepancy}>Cost discrepancy<br/>Originally {amount(entry.originalCostMinor)}</small>}
                </td>
                {canManageStock && <td><div className={styles.actions}><button type="button" onClick={() => open({ type: "editStock", entry })}>Edit</button>
                  <button type="button" onClick={() => open({ type: "removeStock", entry })}>Delete</button></div></td>}
              </tr>)}</tbody>
            <tfoot><tr>
              <th scope="row" colSpan={2}>Total spending · {carWashPeriods[period]}</th>
              <td>{amount(data.spendingMinor)}</td>
              {canManageStock && <td/>}
            </tr></tfoot>
          </table></div>
          <Pager length={ledger.length} page={activePage} setPage={setPage}/>
          {data.dailyBalances.length > 0 && <div className="table-scroll"><table className={styles.dailyBalances}>
            <caption>Daily wash receipts after supply purchases</caption>
            <thead><tr><th scope="col">Date (WAT)</th><th scope="col">Wash receipts</th><th scope="col">Purchases</th><th scope="col">Net after purchases</th></tr></thead>
            <tbody>{data.dailyBalances.map(day => <tr key={day.date}>
              <td>{day.date}</td><td>{amount(day.receiptsMinor)}</td><td>{amount(day.purchasesMinor)}</td><td>{amount(day.netMinor)}</td>
            </tr>)}</tbody>
          </table></div>}
        </section>
      </>}
      {portal !== "staff" && view === "login" && <>
        <CarWashStationLogin/>
        <CarWashStaffPinSettings portal={portal}/>
      </>}
      {management && data && view === "rates" && <section className={styles.panel}>
        <div className={styles.filters}><h2>Services &amp; Rates</h2><button type="button" className={styles.gold} onClick={() => open({ type: "rate" })}><Plus/>Add Service</button></div>
        <div className="table-scroll"><table className={styles.serviceRates} aria-label="Services and rates">
          <thead><tr><th scope="col">Service</th><th scope="col">Rate</th><th scope="col">Edit</th><th scope="col">Delete</th></tr></thead>
          <tbody>{data.services.filter(rate => rate.active && rate.name.trim().toLowerCase() !== "rug washing").map(rate => <tr key={rate.id}>
            <th scope="row">{rate.name}</th><td>{amount(rate.priceMinor)}</td>
            <td><button type="button" aria-label={`Edit ${rate.name}`} onClick={() => open({ type: "rate", rate })}>Edit</button></td>
            <td><button type="button" aria-label={`Delete ${rate.name}`} onClick={() => open({ type: "remove", rate })}>Delete</button></td>
          </tr>)}</tbody>
        </table></div>
      </section>}
      {!management && <nav className={styles.registerPageArrows} aria-label="Register page navigation">
        <button type="button" disabled={!previousStaffPage} onClick={() => previousStaffPage && go(previousStaffPage)}><ChevronLeft aria-hidden="true"/>Back</button>
        <button type="button" disabled={!nextStaffPage} onClick={() => nextStaffPage && go(nextStaffPage)}>Next<ChevronRight aria-hidden="true"/></button>
      </nav>}
      {!management && <footer className={styles.registerFooter}>
        <button type="button" aria-current={view === "history" ? "page" : undefined} onClick={() => go("history")}>History</button>
        <a href="/car-wash/offline.html">Offline register</a>
        <form action={carWashLogout}><button type="submit">Sign out</button></form>
      </footer>}
    </main>
    {dialog && !showWashForm && <Modal title={modalTitle} close={close}>
      {dialog.type === "job" ? <>
          <dl className={styles.facts}>
            <div><dt>Vehicle</dt><dd>{dialog.job.vehicleType} · {dialog.job.vehicleRef}</dd></div>
            <div><dt>Attendant</dt><dd>{dialog.job.staff}</dd></div>
            <div><dt>Status</dt><dd>{dialog.job.stage === "COLLECTED" ? "Done" : "Open"}</dd></div>
            <div><dt>Outstanding</dt><dd>{amount(dialog.job.balanceMinor)}</dd></div>
          </dl>
          {dialog.job.payments.length > 0 && <ul className={styles.ledger}>{dialog.job.payments.map(payment => <li key={payment.reference}>
            <span>{staffPaymentLabels[payment.method as StaffPaymentMethod] ?? payment.method}<small>{stamp(payment.paidAt)} · {payment.reference}</small></span><strong>{amount(payment.amountMinor)}</strong>
          </li>)}</ul>}
          <div className={styles.actions}>
            {dialog.job.stage !== "COLLECTED" && <button type="button" className={styles.gold} onClick={() => open({ type: "stage", job: dialog.job })}>Mark done</button>}
            {dialog.job.balanceMinor > 0 && <>
              <button type="button" onClick={() => open({ type: "pay", job: dialog.job })}>Record Payment</button>
              <button type="button" onClick={() => open({ type: "debt", job: dialog.job })}>{dialog.job.hasDebt ? "Update Debt" : "Save as Debt"}</button>
            </>}
          </div>
        </> : <form className={styles.form} onSubmit={onForm}>
          {dialog.type === "stage" && <p>{dialog.job.vehicleType} · {dialog.job.vehicleRef}</p>}
          {dialog.type === "pay" && <>
            <p>Outstanding {amount(dialog.job.balanceMinor)}</p>
            <label>Amount received (₦)<input name="amount" type="number" min=".01" max={dialog.job.balanceMinor / 100} step=".01" defaultValue={dialog.job.balanceMinor / 100} required/></label>
            <label>Payment method<select value={method} onChange={event => setMethod(event.target.value as StaffPaymentMethod)}>
              {staffPaymentMethods.map(item => <option key={item} value={item}>{staffPaymentLabels[item]}</option>)}
            </select></label>
            {method !== "CASH" && <label>{method === "BANK_TRANSFER" ? "Bank transfer reference" : "Terminal reference"} (optional)<input name="reference" maxLength={100}/></label>}
            <label className={styles.checkbox}><input name="confirmed" type="checkbox" required/> {method === "BANK_TRANSFER" ? "I verified receipt in the hotel bank account." : method === "POS_CARD" ? "The terminal approved the payment." : "I received the cash."}</label>
          </>}
          {dialog.type === "debt" && <>
            <p>Unpaid balance {amount(dialog.job.balanceMinor)}</p>
            <label>Customer name<PersonNameInput name="name" minLength={2} maxLength={120} required/></label>
            <label>Phone number<input name="phone" type="tel" minLength={7} maxLength={30} required/></label>
          </>}
          {(dialog.type === "submitHandover" || dialog.type === "confirmHandover") && data && <>
            <p>Cash to hand over <strong>{amount(Math.max(0, data.handover.expectedMinor))}</strong></p>
            <label>{dialog.type === "submitHandover" ? "Cash counted (₦)" : "Cash received (₦)"}
              <input name="cash" type="number" min="0" max="100000000" step=".01"
                value={cashCount} onChange={event => setCashCount(event.target.value)} required/>
            </label>
            {cashDifference !== null && <p role="status" className={cashDifference ? styles.error : undefined}>
              {cashDifference ? `${amount(Math.abs(cashDifference))} ${cashDifference < 0 ? "short" : "over"}` : "Cash matches"}
            </p>}
          </>}
          {dialog.type === "rate" && <>
            <label>Service<input name="name" defaultValue={dialog.rate?.name ?? dialog.name} required minLength={2} maxLength={70}/></label>
            <label>Price per wash (₦)<input name="rate" type="number" step=".01" min=".01" defaultValue={dialog.rate ? dialog.rate.priceMinor / 100 : undefined} required/></label>
          </>}
          {dialog.type === "remove" && <p>Remove {dialog.rate.name} from new wash jobs? Past jobs keep their recorded price.</p>}
          {(dialog.type === "editStock" || dialog.type === "removeStock") && <>
            <p>{supplies[dialog.entry.resource].name} · {stamp(dialog.entry.recordedAt)}</p>
            {dialog.type === "editStock" && <>
              <label>Litres<input name="litres" type="number" min=".001" step=".001" defaultValue={dialog.entry.litres} required/></label>
              <label>Total cost (₦)<input name="cost" type="number" min=".01" step=".01" defaultValue={(dialog.entry.costMinor ?? 0) / 100} required/></label>
              <label>Paid from till?<select name="paidFromTill" defaultValue={dialog.entry.paidFromTill ? "yes" : "no"}><option value="yes">Yes</option><option value="no">No</option></select></label>
              <label>Note (optional)<input name="note" maxLength={300} defaultValue={dialog.entry.note ?? ""}/></label>
            </>}
            <label>Reason for correction<input name="reason" minLength={2} maxLength={160} required/></label>
          </>}
          {(dialog.type === "stock" || dialog.type === "restock") && <>
            <label>Supply<select value={resource} onChange={event => setResource(event.target.value as Supply["resource"])}>
              {Object.entries(supplies).map(([key, value]) => <option key={key} value={key}>{value.name}</option>)}
            </select></label>
            {dialog.type === "stock" ? <>
              <label>Litres purchased<input name="litres" type="number" min=".001" step=".001" required/></label>
              <label>Total cost (₦)<input name="cost" type="number" min=".01" step=".01" required/></label>
              <label>Paid from today’s till?<select required name="paidFromTill" defaultValue=""><option value="">Choose Yes or No</option><option value="yes">Yes</option><option value="no">No</option></select></label>
              <label>Note (optional)<input name="note" maxLength={300}/></label>
            </> : <p>{restockPending ? "Restock already requested for this supply." : "Flag this supply for the owner and manager to see."}</p>}
          </>}
          <button type="submit" className={styles.gold} disabled={busy || restockPending}>{busy ? "Saving…" : dialog.type === "restock" ? "Request restock" : dialog.type === "removeStock" ? "Confirm deletion" : "Save"}</button>
        </form>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
    </Modal>}
  </div>;
}
