import Link from "next/link";
import { getSalesData } from "@/lib/sales";
import type { DashboardRange } from "@/lib/dashboard";
import { BedDouble, CircleDollarSign, Martini, Music2, TrendingUp, Utensils } from "lucide-react";

const ranges: { key: DashboardRange; label: string }[] = [{ key: "today", label: "Today" }, { key: "yesterday", label: "Yesterday" }, { key: "week", label: "This Week" }, { key: "month", label: "This Month" }];
const outletTypes = ["ALL", "HOTEL", "RESTAURANT", "BAR", "LOUNGE"] as const;
const money = (minor: number) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(minor / 100);

export default async function PosOverview({ searchParams }: { searchParams: Promise<{ range?: string; outlet?: string }> }) {
  const params = await searchParams;
  const range = ranges.some((item) => item.key === params.range) ? params.range as DashboardRange : "today";
  const outlet = outletTypes.includes(params.outlet as typeof outletTypes[number]) ? params.outlet as typeof outletTypes[number] : "ALL";
  const data = await getSalesData(range, outlet === "ALL" ? undefined : outlet);
  const outletRows = [
    ["HOTEL", "Hotel", BedDouble, "purple"], ["RESTAURANT", "Restaurant", Utensils, "orange"], ["BAR", "Bar", Martini, "blue"], ["LOUNGE", "Lounge", Music2, "pink"],
  ] as const;
  const totalPayments = Object.values(data.payments).reduce((sum, amount) => sum + amount, 0);
  return <main className="sales-page">
    <section className="sales-heading"><div><span>Live sales workspace</span><h1>POS / Sales Overview</h1><p>Monitor completed sales across every outlet from persisted transactions.</p></div></section>
    <nav className="sales-filters" aria-label="Sales period">{ranges.map((item) => <Link className={range === item.key ? "active" : ""} href={`/owner/pos?range=${item.key}&outlet=${outlet}`} key={item.key}>{item.label}</Link>)}<div className="outlet-filter">{outletTypes.map((type) => <Link className={outlet === type ? "active" : ""} href={`/owner/pos?range=${range}&outlet=${type}`} key={type}>{type === "ALL" ? "All Outlets" : type[0] + type.slice(1).toLowerCase()}</Link>)}</div></nav>
    {!data.connected && <div className="data-state">Database unavailable. Connect PostgreSQL and apply both migrations before recording sales.</div>}
    <section className="sales-summary"><Summary Icon={CircleDollarSign} label="Total Sales" value={money(data.totalSalesMinor)} note={data.changePercent === null ? "No comparable records" : `${data.changePercent >= 0 ? "↑" : "↓"} ${Math.abs(data.changePercent)}% vs previous period`} tone="gold"/>{outletRows.map(([key, label, Icon, tone]) => <Summary key={key} Icon={Icon} label={`${label} Sales`} value={money(data.outlets[key].salesMinor)} note={`${data.outlets[key].completed} completed`} tone={tone}/>)}</section>
    <section className="sales-panels">
      <article className="sales-panel trend-panel"><PanelTitle title="Sales Trend"/><div className="sales-chart">{data.chart.length ? data.chart.map((point) => { const amount = point.HOTEL + point.RESTAURANT + point.BAR + point.LOUNGE; const max = Math.max(...data.chart.map((row) => row.HOTEL + row.RESTAURANT + row.BAR + row.LOUNGE), 1); return <div key={point.label}><i style={{ height: `${Math.max(4, amount / max * 100)}%` }}/><small>{point.label}</small></div>; }) : <Empty text="No completed sales for this period."/>}</div></article>
      <article className="sales-panel"><PanelTitle title="Sales by Outlet"/><div className="outlet-breakdown">{outletRows.map(([key, label, Icon, tone]) => { const amount = data.outlets[key].salesMinor; const pct = data.totalSalesMinor ? Math.round(amount / data.totalSalesMinor * 100) : 0; return <div key={key}><span className={tone}><Icon/></span><b>{label}</b><div><i style={{ width: `${pct}%` }}/></div><strong>{money(amount)}</strong><small>{pct}%</small></div>; })}</div></article>
      <article className="sales-panel"><PanelTitle title="Sales by Payment Method"/><div className="payment-overview"><div className="sales-donut"><span>{money(totalPayments)}<small>Recorded payments</small></span></div><ul>{Object.entries(data.payments).map(([method, amount]) => <li key={method}><span>{method.replaceAll("_", " ")}</span><b>{money(amount)}</b><small>{totalPayments ? Math.round(amount / totalPayments * 100) : 0}%</small></li>)}</ul></div></article>
      <article className="sales-panel"><PanelTitle title="Top Selling Items"/><div className="table-scroll"><table><thead><tr><th>#</th><th>Item</th><th>Category</th><th>Qty Sold</th><th>Sales Amount</th></tr></thead><tbody>{data.topItems.map((item, index) => <tr key={item.productId}><td>{index + 1}</td><td><b>{item.name}</b></td><td>{item.category}</td><td>{item.quantity}</td><td>{money(item.salesMinor)}</td></tr>)}</tbody></table></div>{!data.topItems.length && <Empty text="No selling items yet."/>}</article>
      <article className="sales-panel"><PanelTitle title="Sales by Category"/><div className="category-list">{data.categories.map((category) => <div key={category.name}><span>{category.name}</span><div><i style={{ width: `${data.grossSalesMinor ? category.amountMinor / data.grossSalesMinor * 100 : 0}%` }}/></div><b>{money(category.amountMinor)}</b></div>)}</div>{!data.categories.length && <Empty text="No category sales yet."/>}</article>
      <article className="sales-panel transactions-panel"><PanelTitle title="Recent Sales Transactions"/><div className="table-scroll"><table><thead><tr><th>Time</th><th>Reference</th><th>Outlet</th><th>Items</th><th>Qty</th><th>Amount</th><th>Payment</th><th>Staff</th></tr></thead><tbody>{data.transactions.map((sale) => <tr key={sale.id}><td>{sale.time ? new Date(sale.time).toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }) : "—"}</td><td>{sale.reference}</td><td>{sale.outlet}</td><td>{sale.items}</td><td>{sale.quantity}</td><td>{money(sale.amountMinor)}</td><td><span className="status">{sale.method.replaceAll("_", " ")}</span></td><td>{sale.staff}</td></tr>)}</tbody></table></div>{!data.transactions.length && <Empty text="No sales transactions recorded yet."/>}</article>
      <article className="sales-panel totals-panel"><PanelTitle title="Sales Summary"/><dl><div><dt>Gross sales</dt><dd>{money(data.grossSalesMinor)}</dd></div><div><dt>Service charge</dt><dd>{money(data.serviceChargeMinor)}</dd></div><div><dt>VAT</dt><dd>{money(data.taxMinor)}</dd></div><div><dt>Discounts</dt><dd>-{money(data.discountsMinor)}</dd></div><div><dt>Refunds</dt><dd>-{money(data.refundsMinor)}</dd></div><div><dt>Complimentary</dt><dd>{money(data.complimentaryMinor)}</dd></div><div className="net"><dt>Net sales</dt><dd>{money(data.netSalesMinor)}</dd></div></dl></article>
    </section>
  </main>;
}

function Summary({ Icon, label, value, note, tone }: { Icon: typeof BedDouble; label: string; value: string; note: string; tone: string }) { return <article className={`sales-summary-card ${tone}`}><span><Icon/></span><div><small>{label}</small><strong>{value}</strong><p>{note}</p></div></article>; }
function PanelTitle({ title }: { title: string }) { return <header className="sales-panel-title"><TrendingUp/><h2>{title}</h2></header>; }
function Empty({ text }: { text: string }) { return <div className="sales-empty">{text}</div>; }
