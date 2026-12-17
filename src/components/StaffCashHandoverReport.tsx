"use client";

import { useState } from "react";
import { activityPeriods, type ActivityFilter } from "@/lib/staff-activity-range";
import type { cashHandoverReport } from "@/lib/staff-cash-handover-report";
import "./staff-cash-handover-report.css";

const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "2-digit", month: "2-digit", year: "numeric" });
const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit" });
const currency = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" });
const day = (value: string) => date.format(new Date(value));
const money = (minor: number) => currency.format(minor / 100);
const pageSize = 10;

export function StaffCashHandoverReport({ report }: { report: Awaited<ReturnType<typeof cashHandoverReport>> }) {
  const [period, setPeriod] = useState<ActivityFilter["period"]>(report.filter.period);
  const [from, setFrom] = useState(report.filter.from ?? "");
  const [page, setPage] = useState(0);
  const [dailyPage, setDailyPage] = useState(0);
  return <section className="staff-handover-report" aria-labelledby="staff-handover-heading">
    <h2 id="staff-handover-heading">Staff Cash Handovers</h2>
    <form method="get" className="staff-handover-filter">
      <label>Period <select name="period" value={period} onChange={event => setPeriod(event.target.value as ActivityFilter["period"])}>
        {Object.entries(activityPeriods).map(([value, text]) => <option key={value} value={value}>{value === "day" ? "Custom date" : text}</option>)}
      </select></label>
      <label>Staff member <select name="staff" defaultValue={report.selectedStaff}>
        <option value="">All staff</option>
        {report.staffOptions.map(person => <option key={person.id} value={person.id}>
          {person.name}{person.staffId ? ` (${person.staffId})` : ""}
        </option>)}
      </select></label>
      {(period === "day" || period === "custom") && <label>{period === "day" ? "Date" : "From"} <input name="from" type="date" value={from} onChange={event => setFrom(event.target.value)} required/></label>}
      {period === "custom" && <label>To <input name="to" type="date" min={from || undefined} defaultValue={report.filter.to} required/></label>}
      {period === "selectedYear" && <label>Year <input name="year" type="number" min="1900" max="9998" defaultValue={report.filter.year} required/></label>}
      <button type="submit">Apply</button>
    </form>
    {report.invalid && <p role="alert">The date filter was invalid. Showing today’s handovers.</p>}
    <p>{day(report.start)}{day(report.start) !== day(report.end) && ` – ${day(report.end)}`} · WAT</p>
    <h3>Daily totals by staff</h3>
    <div className="staff-handover-scroll" tabIndex={0} aria-label="Scrollable daily totals">
      <table><thead><tr><th scope="col">Business date</th><th scope="col">Staff member</th><th scope="col">Receipts</th><th scope="col">Cash received</th></tr></thead>
        <tbody>{report.daily.slice(dailyPage * pageSize, (dailyPage + 1) * pageSize).map(row => <tr key={row.id}>
          <td>{day(row.businessDay)}</td><td>{row.employeeName}{row.employeeCode && ` (${row.employeeCode})`}</td>
          <td>{row.count}</td><td>{money(row.received)}</td>
        </tr>)}
        {!report.daily.length && <tr><td colSpan={4}>No confirmed staff handovers for this period.</td></tr>}</tbody>
        <tfoot><tr><th scope="row" colSpan={2}>Total for selected period</th><td>{report.receipts.length}</td><td>{money(report.total)}</td></tr></tfoot>
      </table>
    </div>
    <Pages label="Daily total pages" page={dailyPage} count={report.daily.length} change={setDailyPage}/>
    <h3>Confirmed receipts</h3>
    <div className="staff-handover-scroll staff-handover-history" tabIndex={0} aria-label="Scrollable confirmed receipts">
      <table><thead><tr>{["Date", "Time (WAT)", "Staff member", "Station", "Received by", "Cash received", "Remaining at handover", "Note"].map(text =>
        <th key={text} scope="col">{text}</th>)}</tr></thead>
        <tbody>{report.receipts.slice(page * pageSize, (page + 1) * pageSize).map(row => <tr key={row.id}>
          <td>{day(row.at)}</td><td>{clock.format(new Date(row.at))}</td>
          <td>{row.employeeName}{row.employeeCode && ` (${row.employeeCode})`}</td>
          <td>{row.station ?? "—"}</td><td>{row.managerName}</td><td>{money(row.amountMinor)}</td>
          <td>{money(row.remainingMinor)}</td><td>{row.note ?? "—"}</td>
        </tr>)}
        {!report.receipts.length && <tr><td colSpan={8}>No confirmed receipts for this period.</td></tr>}</tbody>
      </table>
    </div>
    <Pages label="Receipt pages" page={page} count={report.receipts.length} change={setPage}/>
  </section>;
}

function Pages({ label, page, count, change }: { label: string; page: number; count: number; change: (value: number) => void }) {
  if (count <= pageSize) return null;
  return <nav aria-label={label} className="staff-handover-pages">
    <button type="button" disabled={page === 0} onClick={() => change(page - 1)}>Previous</button>
    <span>{page * pageSize + 1}–{Math.min((page + 1) * pageSize, count)} of {count}</span>
    <button type="button" disabled={(page + 1) * pageSize >= count} onClick={() => change(page + 1)}>Next</button>
  </nav>;
}
