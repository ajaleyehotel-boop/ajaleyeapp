"use client";

import { useActionState } from "react";
import { recordExpense } from "@/app/actions/expenses";
import { expenseOutlets } from "@/lib/expense-outlets";
import styles from "./DailyExpenses.module.css";

export function DailyExpenseForm() {
  const [state, action, pending] = useActionState(recordExpense, { message: "", saved: false });

  return <form action={action} className={styles.form}>
    <label>Amount (₦)<input name="amount" inputMode="decimal" required maxLength={13} /></label>
    <label>Outlet<select name="outlet">{Object.entries(expenseOutlets).filter(([key])=>key!=="LOUNGE").map(([key, label]) =>
      <option key={key} value={key}>{label}</option>)}</select></label>
    <label className={styles.full}>Description<input name="description" required maxLength={160} placeholder="What was paid for?" /></label>
    <label className={styles.full}>Reason<textarea name="reason" required maxLength={500} rows={2} placeholder="Why was it needed?" /></label>
    <button type="submit" disabled={pending}>{pending ? "Saving…" : "Save expense"}</button>
    {state.message && <p className={styles.full} role={state.saved ? "status" : "alert"}>{state.message}</p>}
  </form>;
}
