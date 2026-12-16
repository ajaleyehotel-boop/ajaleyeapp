import Link from "next/link";
import { requireManagerOperationalAccess, requireOwnerFinancialAccess } from "@/lib/authorization";
import { orderBalance } from "@/lib/accounting";
import { prisma } from "@/lib/prisma";
import { businessRangeBounds } from "@/lib/date-range";
import { getOperatingResults } from "@/lib/operating-results";
import { salesPeriod } from "@/lib/sales-periods";
import { orderDateKey } from "@/lib/staff-order-view";
import { DashboardPeriodFilter } from "./DashboardPeriodFilter";
import { StockValuationForm } from "./StockValuationForm";
import { formatOperatingMoney } from "./OperatingResults";
import styles from "./DailyExpenses.module.css";

export async function CarWashFinancials({ portal, range: requested }: { portal: "owner" | "manager"; range?: string }) {
  const account = portal === "owner" ? await requireOwnerFinancialAccess() : await requireManagerOperationalAccess("manager");
  const { key: range } = salesPeriod(requested);
  const { start, end } = businessRangeBounds(range);
  const [results, debts] = await Promise.all([
    getOperatingResults(account.propertyId, start, end, "CAR_WASH").catch(() => null),
    prisma.orderDebt.findMany({
      where: { order: { outlet: { propertyId: account.propertyId }, carWash: { isNot: null },
        status: { notIn: ["CANCELLED", "VOIDED"] } } },
      select: { orderId: true, customerName: true, phone: true, order: { select: {
        reference: true, totalMinor: true, refunds: { select: { amountMinor: true } },
        payments: { select: { method: true, status: true, amountMinor: true, refunds: { select: { amountMinor: true } } } },
      } } },
      orderBy: { recordedAt: "desc" },
    }).then(rows => rows.map(debt => ({ ...debt, balance: Number(orderBalance(debt.order)) })).filter(debt => debt.balance > 0))
      .catch(() => null),
  ]);
  const report = results?.rows[0];

  return <main className={`sales-page ${styles.page}`}>
    <header><Link href={`/${portal}/car-wash`}>← Car Wash Management</Link><h1>Car Wash Financials</h1>
      <p>Completed washes and rug jobs, supply costs and operating expenses.</p></header>
    <DashboardPeriodFilter key={range} range={range} pathname={`/${portal}/car-wash/financials`} />
    <section className={`workspace-card ${styles.panel}`}>
      <h2>Operating profit</h2>
      {report && results ? <>
        <p>For this period, enter closing stock values for {results.openingDay} and {results.closingDay}.</p>
        <table className={styles.resultDetails}><thead><tr><th>Measure</th><th>Amount</th></tr></thead><tbody>
          {[["Sales after refunds", report.salesMinor], ["Opening stock", report.openingMinor], ["Supply purchases", report.purchasesMinor],
            ["Closing stock", report.closingMinor], ["Supplies used", report.stockUsedMinor], ["Operating expenses", report.expensesMinor],
            ["Operating profit", report.profitMinor]].map(([label, value]) => <tr key={label}>
              <th scope="row">{label}</th><td>{report.needsReview && (label === "Operating profit" || label === "Supplies used")
                ? "Review stock values" : formatOperatingMoney(value as number | null)}</td>
            </tr>)}
        </tbody></table>
        {report.needsReview && <p>The closing value exceeds the opening value plus purchases. Check the recorded purchases and both counts.</p>}
      </> : <p>Car Wash financials are temporarily unavailable.</p>}
      <p>See <Link href={`/${portal}/car-wash?view=handover`}>Cash Handover</Link> for cash collections and purchases paid from the till.</p>
    </section>
    <section className={`workspace-card ${styles.panel}`}>
      <h2>Outstanding Car Wash debts</h2>
      {!debts ? <p>Debt records are temporarily unavailable.</p> : debts.length === 0 ? <p>No outstanding Car Wash debts.</p> :
        <div className="table-scroll"><table className={styles.resultDetails}>
          <thead><tr><th>Customer</th><th>Phone</th><th>Job reference</th><th>Balance</th></tr></thead>
          <tbody>{debts.map(debt => <tr key={debt.orderId}><th scope="row">{debt.customerName}</th><td>{debt.phone}</td>
            <td>{debt.order.reference}</td><td>{formatOperatingMoney(debt.balance)}</td></tr>)}</tbody>
          <tfoot><tr><th scope="row" colSpan={3}>Total outstanding</th><td>{formatOperatingMoney(debts.reduce((sum, debt) => sum + debt.balance, 0))}</td></tr></tfoot>
        </table></div>}
    </section>
    {portal === "manager" && account.role === "MANAGER" && <section className={`workspace-card ${styles.panel}`}>
      <h2>Supply stock value</h2>
      <StockValuationForm outlet="CAR_WASH" today={orderDateKey(new Date().toISOString())} />
    </section>}
  </main>;
}
