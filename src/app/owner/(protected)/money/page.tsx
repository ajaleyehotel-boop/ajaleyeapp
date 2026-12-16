import Link from "next/link";
import { MovementRecorder, VerifyPaymentButton } from "@/components/MoneyControls";
import { getMoneyData } from "@/lib/money";
import { moneyReceiptGroup, moneyReceiptGroups, type MoneyReceiptGroup } from "@/lib/money-receipt-groups";
import { MoneyReceiptList } from "@/components/MoneyReceiptList";
import { ReportPeriodFilter } from "@/components/ReportPeriodFilter";
import { reportPeriodFilter } from "@/lib/report-period-filter";
import { ArrowDownUp, Banknote, ChevronRight, CircleDollarSign, CreditCard, Landmark, ReceiptText, Users } from "lucide-react";

const money = (minor: number) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(minor / 100);
export default async function MoneyPage({ searchParams }: { searchParams: Promise<{ range?: string; receipts?: string; from?: string; to?: string; year?: string }> }) {
  const params = await searchParams;
  const { currentYear, range, period, filter, from, to } = reportPeriodFilter(params);
  const filterQuery = filter.toString();
  const receiptGroup = moneyReceiptGroup(params.receipts);
  const data = await getMoneyData(range, receiptGroup, from, to);
  const change = data.changePercent === null ? "No comparable receipts" : `${data.changePercent >= 0 ? "▲" : "▼"} ${Math.abs(data.changePercent)}% vs. previous period`;
  const cardTotal = data.methods.POS_CARD; const transferTotal = data.methods.BANK_TRANSFER; const roomTotal = data.methods.ROOM_CHARGE;
  return <main className="money-page">
    <section className="money-heading"><div><span>Financial visibility</span><h1>Money Control</h1><p>Track verified receipts, cash flow, credit and money movement.</p></div><MovementRecorder/></section>
    <ReportPeriodFilter key={filterQuery} period={period} from={filter.get("from") ?? undefined} to={filter.get("to") ?? undefined} year={filter.get("year") ?? undefined} currentYear={currentYear} receipts={receiptGroup}/>
    {!data.connected && <div className="money-empty-banner">Database unavailable. Connect PostgreSQL and apply the Money Control migration to begin recording financial activity.</div>}
    <section className="money-hero"><span><CircleDollarSign/></span><div><small>Total Money Received</small><strong>{money(data.totalReceivedMinor)}</strong><p>{change}</p></div></section>
    <section className="money-methods"><Method Icon={Banknote} label="Cash Received" amount={data.methods.CASH} total={data.totalReceivedMinor} tone="green"/><Method Icon={Landmark} label="Bank Transfers" amount={transferTotal} total={data.totalReceivedMinor} tone="blue"/><Method Icon={CreditCard} label="POS / Card" amount={cardTotal} total={data.totalReceivedMinor} tone="purple"/><Method Icon={ReceiptText} label="Room Charge / Credit" amount={roomTotal} total={data.totalReceivedMinor} tone="orange"/></section>
    <section className="money-panel payments-panel"><PanelTitle Icon={ArrowDownUp} title="Recent Payments Received"/><div className="table-scroll"><table><thead><tr><th>Date and time</th><th>Outlet</th><th>Customer</th><th>Payment Method</th><th>Reference</th><th>Amount</th><th>Status</th><th>Operator</th><th>Action</th></tr></thead><tbody>{data.recentPayments.map((payment) => <tr key={payment.id}><td>{new Date(payment.time).toLocaleString("en-NG", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" })}</td><td>{payment.outlet}</td><td>{payment.customer}</td><td>{payment.method.replaceAll("_", " ")}</td><td>{payment.reference}</td><td><b>{money(payment.amountMinor)}</b></td><td><span className={`money-status ${payment.status.toLowerCase()}`}>{payment.status}</span></td><td>{payment.staff}</td><td>{payment.method === "BANK_TRANSFER" && ["PENDING", "RECORDED"].includes(payment.status) ? <VerifyPaymentButton paymentId={payment.id}/> : payment.method === "POS_CARD" && payment.status === "VERIFIED" ? <VerifyPaymentButton paymentId={payment.id} action="SETTLE"/> : "—"}</td></tr>)}</tbody></table></div>{!data.recentPayments.length && <Empty text="No payments recorded for this period."/>}</section>
    <section className="money-insights">
      <Insight Icon={Banknote} group="cash" filterQuery={filterQuery} selected={receiptGroup} value={money(data.cashInTillMinor)} note="Cash receipts less completed deposits" tone="green"/>
      <Insight Icon={Landmark} group="transfers" filterQuery={filterQuery} selected={receiptGroup} value={money(data.awaitingTransfersMinor)} note={`${data.awaitingTransfersCount} transaction(s)`} tone="red"/>
      <Insight Icon={CreditCard} group="card" filterQuery={filterQuery} selected={receiptGroup} value={money(data.unsettledPosMinor)} note={`${data.unsettledPosCount} settlement(s)`} tone="purple"/>
      <Insight Icon={Users} group="balances" filterQuery={filterQuery} selected={receiptGroup} value={money(data.outstandingRoomMinor)} note={`${data.outstandingRoomCount} room charge(s)`} tone="gold"/>
    </section>
    {receiptGroup && <MoneyReceiptList key={`${filterQuery}:${receiptGroup}`} receipts={data.receipts} connected={data.connected} title={moneyReceiptGroups[receiptGroup]}/>}
    <section className="money-panel movements-panel"><PanelTitle Icon={ArrowDownUp} title="Money Movement"/><div className="table-scroll"><table><thead><tr><th>Date and time</th><th>Reference</th><th>From</th><th>To</th><th>Type</th><th>Amount</th><th>Status</th><th>Recorded By</th></tr></thead><tbody>{data.movements.map((movement) => <tr key={movement.id}><td>{new Date(movement.time).toLocaleString("en-NG", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" })}</td><td>{movement.reference}</td><td>{movement.from}</td><td>{movement.to}</td><td>{movement.type.replaceAll("_", " ")}</td><td><b>{money(movement.amountMinor)}</b></td><td><span className={`money-status ${movement.status.toLowerCase()}`}>{movement.status}</span></td><td>{movement.staff}</td></tr>)}</tbody></table></div>{!data.movements.length && <Empty text="No money movements recorded for this period."/>}</section>
  </main>;
}

function Method({ Icon, label, amount, total, tone }: { Icon: typeof Banknote; label: string; amount: number; total: number; tone: string }) { return <article className={`money-method ${tone}`}><Icon/><ChevronRight/><small>{label}</small><strong>{money(amount)}</strong><p>{total ? `${(amount / total * 100).toFixed(1)}%` : "0.0%"}</p></article>; }
function Insight({ Icon, group, filterQuery, selected, value, note, tone }: { Icon: typeof Banknote; group: MoneyReceiptGroup; filterQuery: string; selected?: MoneyReceiptGroup; value: string; note: string; tone: string }) {
  return <Link className={`money-insight ${tone}`} href={`/owner/money?${filterQuery}&receipts=${group}#money-receipts`} aria-current={selected===group?"location":undefined}>
    <Icon/><div><small>{moneyReceiptGroups[group]}</small><strong>{value}</strong><p>{note}</p></div><ChevronRight/>
  </Link>;
}
function PanelTitle({ Icon, title }: { Icon: typeof Banknote; title: string }) { return <header className="money-panel-title"><Icon/><h2>{title}</h2></header>; }
function Empty({ text }: { text: string }) { return <div className="money-empty">{text}</div>; }
