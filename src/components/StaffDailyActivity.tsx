"use client";

import { useEffect, useRef, useState } from "react";
import { Empty, Panel } from "@/components/StaffRedesignUI";
import { day, Modal, ServiceGate, useStaffService } from "@/components/StaffRemainingShared";
import { activityFilter, activityPeriods, type ActivityFilter } from "@/lib/staff-activity-range";
import type { StaffActivityReport } from "@/lib/staff-activity-report";
import "@/app/staff/activity-report.css";

const pageSize = 5;
const amount = (minor: number) => new Intl.NumberFormat("en-NG", {
  style: "currency", currency: "NGN", minimumFractionDigits: 0, maximumFractionDigits: 2,
}).format(minor / 100);
const clock = (value: string) => new Date(value).toLocaleTimeString("en-GB", {
  timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit",
});
const labels: Record<string, string> = { CASH: "Cash", BANK_TRANSFER: "Transfer", POS_CARD: "POS", ROOM_CHARGE: "Room charge" };
const label = (value: string) => labels[value] ?? value.toLowerCase().replaceAll("_", " ").replace(/^./, char => char.toUpperCase());

function Pager({ page, count, change }: { page: number; count: number; change: (page: number) => void }) {
  if (count <= pageSize) return null;
  return <nav className="orders-pagination" aria-label="Table pages">
    <button type="button" disabled={page === 0} onClick={() => change(page - 1)}>Previous</button>
    <span>{page * pageSize + 1}–{Math.min((page + 1) * pageSize, count)} of {count}</span>
    <button type="button" disabled={(page + 1) * pageSize >= count} onClick={() => change(page + 1)}>Next</button>
  </nav>;
}

export function StaffDailyActivity() {
  const session = useStaffService("PERSONAL");
  const token = session.proof?.token;
  const [draft, setDraft] = useState<ActivityFilter>({ period: "today" });
  const [filter, setFilter] = useState<ActivityFilter>({ period: "today" });
  const [record, setRecord] = useState<{ token: string; filter: ActivityFilter; report: StaffActivityReport } | null>(null);
  const [handoverMessage, setHandoverMessage] = useState("");
  const [handoverBusy, setHandoverBusy] = useState(false);
  const handoverRequest = useRef<{ key: string; id: string } | null>(null);
  const [history, setHistory] = useState(false);
  const [activityPage, setActivityPage] = useState(0);
  const [debtPage, setDebtPage] = useState(0);
  const [openedRow, setOpenedRow] = useState<string | null>(null);
  const report = token && record?.token === token && record.filter === filter ? record.report : null;
  const opened = report?.activity.find(row => row.id === openedRow);
  const validFilter = activityFilter.safeParse(draft).success;

  useEffect(() => {
    if (!token) return;
    let current = true;
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      const result = await session.send({ action: "READ_DAILY_ACTIVITY", filter }, true, true);
      loading = false;
      if (current && result?.report) setRecord({ token, filter, report: result.report });
    };
    void load();
    const timer = filter.period === "today" ? setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) void load();
    }, 20000) : undefined;
    return () => { current = false; clearInterval(timer); };
  }, [token, filter]);

  const remitted = report?.handovers.reduce((sum, row) => sum + row.amountMinor, 0) ?? 0;
  const remaining = (report?.netCash ?? 0) - remitted;
  const debts = report?.debts.filter(debt => history
    ? debt.recordedAt >= report.from && debt.recordedAt <= report.to
    : debt.balance > 0) ?? [];
  const page = Math.min(activityPage, Math.max(0, Math.ceil((report?.activity.length ?? 0) / pageSize) - 1));
  const debtorPage = Math.min(debtPage, Math.max(0, Math.ceil(debts.length / pageSize) - 1));

  return <div className="st8 staff-activity-report">
    <ServiceGate session={session} purpose="PERSONAL"/>
    <Panel title="My Activity & Cash">
      {token ? <form className="staff-report-filters" onSubmit={event => {
        event.preventDefault();
        if (!validFilter) return;
        setFilter({ ...draft });
        setActivityPage(0);
        setDebtPage(0);
        setOpenedRow(null);
      }}>
        <label>Period <select value={draft.period} onChange={event => setDraft({ period: event.target.value as ActivityFilter["period"] })}>
          {Object.entries(activityPeriods).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select></label>
        {(draft.period === "custom" || draft.period === "day") && <label>{draft.period === "day" ? "Date" : "From"}
          <input type="date" required value={draft.from ?? ""} onChange={event => setDraft({ ...draft, from: event.target.value })}/>
        </label>}
        {draft.period === "custom" && <label>To
          <input type="date" required min={draft.from} value={draft.to ?? ""} onChange={event => setDraft({ ...draft, to: event.target.value })}/>
        </label>}
        {draft.period === "selectedYear" && <label>Year
          <input type="number" required min="1900" max="9998" value={draft.year ?? ""} onChange={event => setDraft({ ...draft, year: event.target.valueAsNumber || undefined })}/>
        </label>}
        <button className="r7-gold" disabled={session.busy || !validFilter}>Apply</button>
      </form> : <Empty title="Verify your staff PIN to see your activity, cash and debtors"/>}
      {token && !report && !session.message && <Empty title="Loading activity"/>}
      {report && <>
        <p className="staff-report-date">{day(report.from)}{day(report.from) !== day(report.to) && ` – ${day(report.to)}`} · WAT</p>
        <div className="r7-table-wrap" tabIndex={0} aria-label="Scrollable activity and cash table"><table className="staff-report-table">
          <thead><tr>{["Order / Receipt", "Date", "Time", "Items ordered", "Activity", "Status", "Method", "Amount", "Cash effect"].map(text => <th scope="col" key={text}>{text}</th>)}</tr></thead>
          <tbody>{report.activity.slice(page * pageSize, (page + 1) * pageSize).map(row => <tr key={row.id}>
            <th scope="row">{row.reference ?? row.receipt ?? "—"}{row.reference && row.receipt && <small>{row.receipt}</small>}</th>
            <td>{day(row.at)}</td><td>{clock(row.at)}</td>
            <td>{row.items.length ? <>
              {row.items.slice(0, 2).map((item, index) => <div key={index}>{item.quantity} × {item.name}</div>)}
              {row.items.length > 2 && <button type="button" onClick={() => setOpenedRow(row.id)}>+ {row.items.length - 2} more</button>}
            </> : "—"}</td>
            <td>{row.activity}</td><td>{label(row.status)}</td><td>{row.method ? label(row.method) : "—"}</td>
            <td>{row.amount === null ? "—" : amount(row.amount)}</td>
            <td>{row.cashEffect === null ? "—" : amount(row.cashEffect)}</td>
          </tr>)}
          {!report.activity.length && <tr><td colSpan={9}>No activity recorded for this period.</td></tr>}</tbody>
          <tfoot>
            <tr><th scope="row" colSpan={8}>Total cash received</th><td>{amount(report.cashReceived)}</td></tr>
            <tr><th scope="row" colSpan={8}>Less cash refunds</th><td>{amount(report.cashRefunded)}</td></tr>
            {filter.period === "today" && <tr><th scope="row" colSpan={8}>Cash received by manager</th><td>{amount(remitted)}</td></tr>}
            <tr><th scope="row" colSpan={8}>{filter.period === "today" ? remaining < 0 ? "Cash difference to review" : "Cash remaining to remit today" : "Net cash for selected period"}</th><td>{amount(filter.period === "today" ? remaining : report.netCash)}</td></tr>
          </tfoot>
        </table></div>
        <Pager page={page} count={report.activity.length} change={setActivityPage}/>
      </>}
    </Panel>
    {report && filter.period === "today" && <Panel title="Cash handover">
      {remaining > 0 && <form key={token} className="staff-report-filters" autoComplete="off" onSubmit={async event => {
        event.preventDefault();
        const proof = session.proof;
        if (!proof || handoverBusy) return;
        const form = event.currentTarget;
        const fields = new FormData(form);
        const pinFields = Array.from(form.querySelectorAll<HTMLInputElement>("[data-manager-pin-digit]"));
        const pin = pinFields.map(field => field.value).join("");
        pinFields.forEach(field => { field.value = ""; });
        const details = {
          day: report.from, amountMinor: Math.round(Number(fields.get("received")) * 100),
          managerCode: String(fields.get("managerCode") ?? ""), note: String(fields.get("note") ?? "").trim(),
        };
        const key = JSON.stringify([proof.staff.staffId, details]);
        if (handoverRequest.current?.key !== key) handoverRequest.current = { key, id: crypto.randomUUID() };
        setHandoverBusy(true);
        setHandoverMessage("");
        try {
          const response = await fetch("/api/staff/daily-cash-handover", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...details, requestId: handoverRequest.current.id, pin, verificationToken: proof.token, deviceId: proof.deviceId }),
          });
          const result = await response.json();
          if (!response.ok) {
            if (response.status === 403) session.setProof(null);
            throw new Error(result.error ?? "Cash handover could not be saved.");
          }
          handoverRequest.current = null;
          form.reset();
          setHandoverMessage("Cash receipt confirmed by the manager.");
          setFilter(current => ({ ...current }));
        } catch (failure) {
          setHandoverMessage(failure instanceof Error ? failure.message : "Cash handover could not be saved.");
        } finally {
          setHandoverBusy(false);
        }
      }}>
        <label>Cash handed over (₦)<input name="received" type="number" required step="0.01" min="0.01" max={remaining / 100}/></label>
        <label>Manager staff ID<input name="managerCode" required maxLength={80} autoComplete="off"/></label>
        <fieldset className="staff-handover-pin">
          <legend>Manager PIN</legend>
          {[1, 2, 3, 4].map(index => <input key={index} aria-label={`Manager PIN digit ${index}`}
            data-manager-pin-digit type="password" inputMode="numeric" pattern="[0-9]" required maxLength={1}
            autoComplete="off" onPaste={event => event.preventDefault()} onDrop={event => event.preventDefault()}
            onChange={event => {
              const field = event.currentTarget;
              if (!/^[0-9]$/.test(field.value)) { field.value = ""; return; }
              const next = field.nextElementSibling;
              if (next instanceof HTMLInputElement) next.focus();
            }}/>)}
        </fieldset>
        <label>Note (optional)<input name="note" maxLength={300}/></label>
        <button className="r7-gold" disabled={handoverBusy}>Confirm cash received</button>
      </form>}
      {report.handovers.length > 0 ? <div className="r7-table-wrap"><table>
        <thead><tr>{["Date", "Time (WAT)", "Received by", "Cash received", "Note"].map(text => <th scope="col" key={text}>{text}</th>)}</tr></thead>
        <tbody>{report.handovers.map(row => <tr key={row.id}>
          <td>{day(row.at)}</td><td>{clock(row.at)}</td><td>{row.managerName}</td><td>{amount(row.amountMinor)}</td><td>{row.note ?? "—"}</td>
        </tr>)}</tbody>
      </table></div> : <p className="staff-report-date">No cash handover confirmed today.</p>}
    </Panel>}
    {token && handoverMessage && <p role="status" className="r7-notice">{handoverMessage}</p>}
    {report && <Panel title="My Debtors" action={<label>Show <select value={history ? "history" : "unpaid"} onChange={event => {
      setHistory(event.target.value === "history"); setDebtPage(0);
    }}><option value="unpaid">Unpaid balances</option><option value="history">History for selected period</option></select></label>}>
      <div className="r7-table-wrap" tabIndex={0} aria-label="Scrollable debtors table"><table className="staff-report-table staff-debt-table">
        <thead><tr>{["Customer", "Phone", "Order / Room", "Recorded date", "Order total", "Amount paid", "Outstanding", "Promised date", "Status"].map(text => <th scope="col" key={text}>{text}</th>)}</tr></thead>
        <tbody>{debts.slice(debtorPage * pageSize, (debtorPage + 1) * pageSize).map(debt => <tr key={debt.id}>
          <th scope="row">{debt.customer}</th><td>{debt.phone}</td><td>{debt.reference}{debt.room && <small>{debt.room}</small>}</td>
          <td>{day(debt.recordedAt)}</td><td>{amount(debt.total)}</td><td>{amount(debt.paid)}</td><td>{amount(debt.balance)}</td>
          <td>{day(debt.promisedDate)}</td><td>{debt.balance === 0 ? "Paid" : debt.paid > 0 ? "Part paid" : "Unpaid"}</td>
        </tr>)}
        {!debts.length && <tr><td colSpan={9}>{history ? "No debts recorded for this period." : "No unpaid balances recorded by you."}</td></tr>}</tbody>
      </table></div>
      <Pager page={debtorPage} count={debts.length} change={setDebtPage}/>
    </Panel>}
    {opened && <Modal title={`Items ordered · ${opened.reference}`} close={() => setOpenedRow(null)}>
      <ul>{opened.items.map((item, index) => <li key={index}>{item.quantity} × {item.name}</li>)}</ul>
    </Modal>}
  </div>;
}
