import Link from "next/link";
import { requireOwnerFinancialAccess } from "@/lib/authorization";
import { businessRangeBounds, type BusinessRange } from "@/lib/date-range";
import { expenseOutlets } from "@/lib/expense-outlets";
import { getOperatingResults } from "@/lib/operating-results";
import styles from "./DailyExpenses.module.css";

const currency = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" });
export const formatOperatingMoney = (minor: number | null) => minor === null ? "Awaiting count" : currency.format(minor / 100);

export async function DashboardOperatingResults({ range }: { range: BusinessRange }) {
  const { propertyId } = await requireOwnerFinancialAccess();
  const { start, end } = businessRangeBounds(range);
  const results = await getOperatingResults(propertyId, start, end).catch(() => null);

  return <section className={`workspace-card ${styles.panel}`}>
    <h2>Operating Results</h2>
    <p>Sales for completed services, after refunds. Stock use requires closing values for {results?.openingDay ?? "the opening day"} and {results?.closingDay ?? "the closing day"}.</p>
    {results ? <div className="table-scroll"><table className={styles.resultsTable}>
      <thead><tr><th>Operation</th><th>Net sales</th><th>Stock purchases</th><th>Closing stock</th><th>Stock used</th><th>Expenses</th><th>Operating profit</th></tr></thead>
      <tbody>{results.rows.map(row => <tr key={row.key}>
        <th scope="row">{row.key === "CAR_WASH" ? <Link href={`/owner/car-wash/financials?range=${range}`}>Car Wash</Link> : expenseOutlets[row.key]}</th>
        <td>{formatOperatingMoney(row.salesMinor)}</td><td>{formatOperatingMoney(row.purchasesMinor)}</td>
        <td>{formatOperatingMoney(row.closingMinor)}</td><td>{row.needsReview ? "Review stock values" : formatOperatingMoney(row.stockUsedMinor)}</td>
        <td>{formatOperatingMoney(row.expensesMinor)}</td><td>{row.needsReview ? "Review stock values" : formatOperatingMoney(row.profitMinor)}</td>
      </tr>)}
        <tr><th scope="row">Shared expenses</th><td colSpan={4} /><td>{formatOperatingMoney(results.sharedMinor)}</td><td /></tr>
      </tbody>
      <tfoot><tr><th scope="row">Property total</th>
        <td>{formatOperatingMoney(results.rows.reduce((sum, row) => sum + row.salesMinor, 0))}</td>
        <td>{formatOperatingMoney(results.rows.reduce((sum, row) => sum + row.purchasesMinor, 0))}</td>
        <td colSpan={2} />
        <td>{formatOperatingMoney(results.rows.reduce((sum, row) => sum + row.expensesMinor, results.sharedMinor))}</td>
        <td>{results.totalProfitMinor === null ? "Awaiting stock reconciliation" : formatOperatingMoney(results.totalProfitMinor)}</td>
      </tr></tfoot>
    </table></div> : <p>Operating results are temporarily unavailable.</p>}
  </section>;
}
