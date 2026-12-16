import { StockValuationForm } from "@/components/StockValuationForm";
import { orderDateKey } from "@/lib/staff-order-view";
import { DailyExpenseForm } from "@/components/DailyExpenseForm";
import styles from "@/components/DailyExpenses.module.css";
import { requireCashHandoverManager } from "@/lib/authorization";
import { businessRangeBounds } from "@/lib/date-range";
import { expenseOutlets } from "@/lib/expense-outlets";
import { prisma } from "@/lib/prisma";

const currency = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" });
const time = new Intl.DateTimeFormat("en-NG", { timeStyle: "short", timeZone: "Africa/Lagos" });

export default async function ManagerExpensesPage() {
  const { propertyId } = await requireCashHandoverManager();
  const { start, end } = businessRangeBounds("today");
  const expenses = await prisma.dailyExpense.findMany({
    where: { propertyId, recordedAt: { gte: start, lt: end } },
    orderBy: [{ recordedAt: "desc" }, { id: "desc" }],
  }).catch(() => null);
  const total = expenses?.reduce((sum, expense) => sum + expense.amountMinor, 0n);

  return <main className={`dashboard ${styles.page}`}>
    <header><h1>Daily Expenses</h1><p>Record expenses paid today. Entries use West Africa Time.</p></header>
    <section className={`workspace-card ${styles.panel}`}>
      <h2>Record an expense</h2>
      <DailyExpenseForm />
    </section>
    <section className={`workspace-card ${styles.panel}`}>
      <h2>Today’s expenses</h2>
      {expenses === null ? <p>Expense records are temporarily unavailable.</p> :
        <div className="table-scroll"><table className={styles.table}>
          <thead><tr><th>Time</th><th>Outlet</th><th>Description</th><th>Reason</th><th>Recorded by</th><th>Amount</th></tr></thead>
          <tbody>{expenses.length ? expenses.map(expense => <tr key={expense.id}>
            <td>{time.format(expense.recordedAt)}</td>
            <td>{expenseOutlets[(expense.outlet ?? "SHARED") as keyof typeof expenseOutlets]}</td>
            <td>{expense.description}</td><td>{expense.reason}</td><td>{expense.recordedBy}</td>
            <td>{currency.format(Number(expense.amountMinor) / 100)}</td>
          </tr>) : <tr><td colSpan={6}>No expenses recorded today.</td></tr>}</tbody>
          <tfoot><tr><th colSpan={5} scope="row">Total expenses</th><td>{currency.format(Number(total ?? 0n) / 100)}</td></tr></tfoot>
        </table></div>}
    </section>
    <section className={`workspace-card ${styles.panel}`}>
      <h2>Closing stock value</h2>
      <StockValuationForm today={orderDateKey(new Date().toISOString())} />
    </section>
  </main>;
}
