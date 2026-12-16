import { ReportPeriodFilter } from "@/components/ReportPeriodFilter";
import { getReportsData } from "@/lib/reports";
import { reportPeriodFilter, type ReportPeriodParams } from "@/lib/report-period-filter";
import { BarChart3, BedDouble, Boxes, ChartNoAxesCombined, CircleDollarSign, Download, Lightbulb, ReceiptText, ShoppingCart, Users } from "lucide-react";

const reportTypes = ["Overview", "Sales", "Inventory", "Purchasing", "Finance", "Staff", "Hotel Ops"] as const;
const money = (value: number) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(value / 100);
const colors = ["#ad36ef", "#f6bf49", "#2899f2", "#20d07b", "#ff6548", "#8a9aa2"];

export default async function ReportsPage({ searchParams }: { searchParams: Promise<ReportPeriodParams & { report?: string }> }) {
  const params = await searchParams;
  const { currentYear, range, period, filter, from, to } = reportPeriodFilter({ ...params, range: params.range ?? "month" });
  const report = reportTypes.find(type => type === params.report) ?? "Overview";
  const show = (...types: (typeof reportTypes)[number][]) => report === "Overview" || types.includes(report);
  const data = await getReportsData(range, from, to);
  const maxTrend = Math.max(...data.trend.map(item => item.amountMinor), 1), maxStock = Math.max(...data.stockByOutlet.map(item => item.amountMinor), 1);
  return <main className="reports-page">
    <header className="reports-heading"><div><span>Business intelligence</span><h1>Reports & Analytics</h1><p>Gain insights into recorded operations, performance and trends.</p></div><div className="reports-tools"><button disabled title="Report export will be enabled when the database is connected"><Download /> Export Report</button></div></header>
    {!data.connected && <div className="reports-banner">Database unavailable. Connect PostgreSQL and apply the migrations to populate operational reports.</div>}
    <ReportPeriodFilter action="/owner/reports" key={JSON.stringify([filter.toString(), report])}
      period={period} from={filter.get("from") ?? undefined} to={filter.get("to") ?? undefined}
      year={filter.get("year") ?? undefined} currentYear={currentYear}>
      <label>Report type<select name="report" defaultValue={report}>
        {reportTypes.map(type => <option key={type}>{type}</option>)}
      </select></label>
    </ReportPeriodFilter>
    {report==="Overview"&&<section className="reports-kpis"><Kpi Icon={ChartNoAxesCombined} label="Total Revenue" value={money(data.revenueMinor)} note={change(data.revenueChange)} tone="green"/><Kpi Icon={ShoppingCart} label="Recorded Purchases" value={money(data.purchasesMinor)} note={change(data.purchasesChange)} tone="blue"/><Kpi Icon={ReceiptText} label="Completed Sales" value={String(data.completedSales)} note="Cancelled and voided excluded" tone="gold"/><Kpi Icon={Boxes} label="Low-stock Lines" value={String(data.lowStock)} note="At or below reorder level" tone="purple"/></section>}
    <section className="reports-grid">
      {show("Sales", "Finance")&&<Panel title="Revenue Trend" subtitle="Net completed sales after refunds." Icon={ChartNoAxesCombined}><div className="reports-trend">{data.trend.length ? data.trend.map(item => <div key={item.label}><b>{money(item.amountMinor)}</b><i style={{ height: `${Math.max(4, item.amountMinor / maxTrend * 150)}px` }}/><small>{item.label}</small></div>) : <Empty text="No completed sales recorded for this period."/>}</div></Panel>}
      {show("Sales", "Finance")&&<Panel title="Revenue by Outlet" subtitle="Contribution to recorded revenue." Icon={Users}>{data.outlets.length ? <Donut rows={data.outlets} total={data.revenueMinor} label="Revenue"/> : <Empty text="No outlet revenue recorded."/>}</Panel>}
      {show("Sales")&&<Panel title="Sales by Category" subtitle="Completed item sales by value." Icon={ReceiptText}><Bars rows={data.categories}/></Panel>}
      {show("Purchasing", "Finance")&&<Panel title="Purchases by Category" subtitle="Confirmed goods receipts by category." Icon={ShoppingCart}><Bars rows={data.purchaseCategories}/></Panel>}
      {show("Inventory")&&<Panel title="Stock Value by Outlet" subtitle="Potential selling value of current stock." Icon={Boxes}><div className="reports-bars vertical">{data.stockByOutlet.length ? data.stockByOutlet.map((item, index) => <div key={item.name}><b>{money(item.amountMinor)}</b><i style={{ height: `${Math.max(4, item.amountMinor / maxStock * 155)}px`, background: colors[index % colors.length] }}/><small>{item.name}</small></div>) : <Empty text="No inventory value recorded."/>}</div></Panel>}
      {show("Hotel Ops")&&<Panel title="Hotel Occupancy" subtitle="Current live room status." Icon={BedDouble}>{data.totalRooms ? <div className="occupancy"><div style={{ background: `conic-gradient(#ad36ef 0 ${data.occupancyRate}%,#263944 ${data.occupancyRate}% 100%)` }}><span>{data.occupancyRate}%<small>Occupied</small></span></div><ul><li>Total rooms <b>{data.totalRooms}</b></li><li>Occupied rooms <b>{data.occupiedRooms}</b></li><li>Available rooms <b>{data.totalRooms - data.occupiedRooms}</b></li></ul></div> : <Empty text="No rooms configured."/>}</Panel>}
      {show("Staff")&&<Panel title="Staff Sales Performance" subtitle="Sales attributed to authenticated staff." Icon={Users} wide>{data.staff.length ? <div className="table-scroll"><table><thead><tr><th>#</th><th>Staff member</th><th>Outlet</th><th>Orders</th><th>Net sales</th></tr></thead><tbody>{data.staff.map((staff, index) => <tr key={staff.id}><td>{index + 1}</td><td><b>{staff.name}</b></td><td>{staff.department}</td><td>{staff.orders}</td><td>{money(staff.salesMinor)}</td></tr>)}</tbody></table></div> : <Empty text="No staff-attributed sales for this period."/>}</Panel>}
      {show("Finance")&&<Panel title="Key Insights" subtitle="Facts derived from recorded data." Icon={Lightbulb} wide><div className="reports-insights"><Insight title="Revenue movement" value={data.revenueChange === null ? "No comparison available" : `${data.revenueChange >= 0 ? "+" : ""}${data.revenueChange}%`} text="against the preceding comparable period"/><Insight title="Procurement movement" value={data.purchasesChange === null ? "No comparison available" : `${data.purchasesChange >= 0 ? "+" : ""}${data.purchasesChange}%`} text="confirmed receipts against the prior period"/><Insight title="Inventory attention" value={`${data.lowStock} line${data.lowStock === 1 ? "" : "s"}`} text="at or below reorder level"/><Insight title="Hotel occupancy" value={`${data.occupancyRate}%`} text="based on current room status"/></div></Panel>}
    </section>
  </main>;
}

function Kpi({ Icon, label, value, note, tone }: { Icon: typeof BarChart3; label: string; value: string; note: string; tone: string }) { return <article className={`reports-kpi ${tone}`}><Icon/><span><small>{label}</small><strong>{value}</strong><b>{note}</b></span></article>; }
function Panel({ title, subtitle, Icon, children, wide = false }: { title: string; subtitle: string; Icon: typeof BarChart3; children: React.ReactNode; wide?: boolean }) { return <article className={`reports-panel${wide ? " wide" : ""}`}><header><Icon/><span><h2>{title}</h2><small>{subtitle}</small></span></header>{children}</article>; }
function Empty({ text }: { text: string }) { return <div className="reports-empty">{text}</div>; }
function Bars({ rows }: { rows: { name: string; amountMinor: number; percentage: number }[] }) { return rows.length ? <div className="reports-bars">{rows.map((item, index) => <div key={item.name}><span>{item.name}</span><i><b style={{ width: `${item.percentage}%`, background: colors[index % colors.length] }}/></i><strong>{money(item.amountMinor)}</strong></div>)}</div> : <Empty text="No records available for this period."/>; }
function Donut({ rows, total, label }: { rows: { name: string; amountMinor: number; percentage: number }[]; total: number; label: string }) { const segments = rows.reduce<{ parts: string[]; end: number }>((result, item, index) => { const end = result.end + item.percentage; return { parts: [...result.parts, `${colors[index % colors.length]} ${result.end}% ${end}%`], end }; }, { parts: [], end: 0 }); const background = `conic-gradient(${segments.parts.join(",")})`; return <div className="reports-donut"><div style={{ background }}><span>{money(total)}<small>{label}</small></span></div><ul>{rows.map((item, index) => <li key={item.name}><i style={{ background: colors[index % colors.length] }}/><span>{item.name}</span><b>{item.percentage}%</b><small>{money(item.amountMinor)}</small></li>)}</ul></div>; }
function Insight({ title, value, text }: { title: string; value: string; text: string }) { return <div><small>{title}</small><b>{value}</b><span>{text}</span></div>; }
function change(value: number | null) { return value === null ? "No comparable records" : `${value >= 0 ? "▲" : "▼"} ${Math.abs(value)}% vs previous period`; }
