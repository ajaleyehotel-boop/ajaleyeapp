import { ReportPeriodFilter } from "@/components/ReportPeriodFilter";
import { getReconciliationData } from "@/lib/reconciliation";
import { reportPeriodFilter, type ReportPeriodParams } from "@/lib/report-period-filter";
import { AlertTriangle, BadgeCheck, Banknote, Building2, CheckSquare, CreditCard, Landmark, Scale, Users } from "lucide-react";

const money = (minor: number) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(minor / 100);
const views = [{ key: "method", label: "By Payment Method" }, { key: "outlet", label: "By Outlet" }, { key: "staff", label: "By Responsible Staff" }, { key: "date", label: "By Date" }];

export default async function ReconciliationPage({ searchParams }: { searchParams: Promise<ReportPeriodParams & { view?: string; outlet?: string }> }) {
  const params = await searchParams;
  const { currentYear, range, period, filter, from, to } = reportPeriodFilter(params);
  const view = views.find(item => item.key === params.view)?.key ?? "method";
  const data = await getReconciliationData(range, params.outlet, from, to);
  const rows = view === "outlet" ? data.byOutlet : view === "staff" ? data.byStaff : view === "date" ? data.byDate : data.byMethod;
  return <main className="reconciliation-page">
    <header className="reconciliation-heading"><div><span>Financial control</span><h1>Reconciliation</h1><p>Compare expected payments with verified receipts and identify differences.</p></div></header>
    <ReportPeriodFilter action="/owner/reconciliation" key={JSON.stringify([filter.toString(), params.outlet, view])}
      period={period} from={filter.get("from") ?? undefined} to={filter.get("to") ?? undefined}
      year={filter.get("year") ?? undefined} currentYear={currentYear}>
      <label>Outlet<select name="outlet" defaultValue={params.outlet ?? ""}>
        <option value="">All outlets</option>
        {data.outlets.map(outlet => <option key={outlet.id} value={outlet.id}>{outlet.name}</option>)}
      </select></label>
      <label>Group results<select name="view" defaultValue={view}>
        {views.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
      </select></label>
    </ReportPeriodFilter>
    {!data.connected && <div className="reconciliation-banner">Database unavailable. Connect PostgreSQL and apply migrations to begin reconciling operational payments.</div>}
    <section className="reconciliation-kpis"><Kpi Icon={BadgeCheck} label="Expected Amount" value={money(data.expectedMinor)} tone="green"/><Kpi Icon={Banknote} label="Actual Received" value={money(data.actualMinor)} note={`${data.variancePercent}% variance`} tone="blue"/><Kpi Icon={Scale} label="Variance" value={money(data.varianceMinor)} note={`${data.variancePercent}%`} tone="orange"/><Kpi Icon={CheckSquare} label="Reconciled Outlets" value={`${data.reconciledOutlets} / ${data.totalOutlets}`} note={data.totalOutlets ? `${Math.round(data.reconciledOutlets / data.totalOutlets * 100)}%` : "No outlet activity"} tone="purple"/></section>
    <section className="reconciliation-panel"><header><CreditCard/><h2>Reconciliation {views.find((v) => v.key === view)?.label}</h2></header><div className="table-scroll"><table><thead><tr><th>{view === "method" ? "Payment Method" : view === "outlet" ? "Outlet" : view === "staff" ? "Responsible Staff / POS" : "Business Date"}</th><th>Expected</th><th>Actual</th><th>Variance</th><th>Variance %</th><th>Status</th></tr></thead><tbody>{rows.map((row) => <tr key={row.key}><td><b>{row.label}</b></td><td>{money(row.expectedMinor)}</td><td>{money(row.actualMinor)}</td><td className={row.varianceMinor < 0 ? "negative" : row.varianceMinor > 0 ? "positive" : ""}>{money(row.varianceMinor)}</td><td className={row.varianceMinor < 0 ? "negative" : row.varianceMinor > 0 ? "positive" : ""}>{row.variancePercent}%</td><td><span className={`reconciliation-status ${row.status.toLowerCase()}`}>{row.status}</span></td></tr>)}</tbody>{rows.length > 0 && <tfoot><tr><td>Total</td><td>{money(rows.reduce((s, r) => s + r.expectedMinor, 0))}</td><td>{money(rows.reduce((s, r) => s + r.actualMinor, 0))}</td><td>{money(rows.reduce((s, r) => s + r.varianceMinor, 0))}</td><td>{data.variancePercent}%</td><td/></tr></tfoot>}</table></div>{rows.length === 0 && <Empty text="No reconciliation activity has been recorded for this period."/>}</section>
    <section className="reconciliation-lower"><article className="reconciliation-panel variance-card"><header><Scale/><h2>Variance Trend</h2></header>{data.trend.length ? <div className="variance-chart">{data.trend.map((point) => { const max = Math.max(...data.trend.map((p) => Math.abs(p.valueMinor)), 1); return <div key={point.label}><b>{money(point.valueMinor)}</b><i style={{ height: `${Math.max(5, Math.abs(point.valueMinor) / max * 115)}px` }} className={point.valueMinor < 0 ? "down" : "up"}/><small>{point.label}</small></div>; })}</div> : <Empty text="No variance trend is available yet."/>}</article><article className="reconciliation-panel unreconciled-card"><header><AlertTriangle/><h2>Unreconciled Items</h2></header><Unreconciled Icon={Landmark} label="Pending Bank Transfers" count={data.unreconciled.bankTransfers}/><Unreconciled Icon={CreditCard} label="Unverified POS Settlements" count={data.unreconciled.posSettlements}/><Unreconciled Icon={Building2} label="Outstanding Room Charges" count={data.unreconciled.roomCharges}/><Unreconciled Icon={Users} label="Unmatched Transactions" count={data.unreconciled.unmatched}/><Unreconciled Icon={AlertTriangle} label="Refunds / Voids to Review" count={data.unreconciled.refundsVoids}/></article></section>
  </main>;
}

function Kpi({ Icon, label, value, note, tone }: { Icon: typeof Scale; label: string; value: string; note?: string; tone: string }) { return <article className={`reconciliation-kpi ${tone}`}><Icon/><div><small>{label}</small><strong>{value}</strong>{note && <p>{note}</p>}</div></article>; }
function Unreconciled({ Icon, label, count }: { Icon: typeof Scale; label: string; count: number }) { return <div className="unreconciled-row"><Icon/><span>{label}</span><b>{count}</b></div>; }
function Empty({ text }: { text: string }) { return <div className="reconciliation-empty">{text}</div>; }
