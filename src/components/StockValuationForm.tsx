"use client";

import { useActionState } from "react";
import { saveStockValuation } from "@/app/actions/stock-valuation";
import { expenseOutlets } from "@/lib/expense-outlets";
import { salesOutlets, type SalesOutlet } from "@/lib/sales-attribution";
import styles from "./DailyExpenses.module.css";

export function StockValuationForm({ outlet, today }: { outlet?: SalesOutlet; today: string }) {
  const [message, action, pending] = useActionState(saveStockValuation, "");
  return <form action={action} className={styles.form}>
    {outlet ? <input type="hidden" name="outlet" value={outlet} /> :
      <label>Outlet<select name="outlet">{salesOutlets.filter(key=>key!=="LOUNGE").map(key => <option key={key} value={key}>{expenseOutlets[key]}</option>)}</select></label>}
    <label>Closing count date<input type="date" name="day" defaultValue={today} max={today} required /></label>
    <label>Total counted stock at cost (₦)<input name="value" inputMode="decimal" maxLength={13} required /></label>
    <p className={styles.full}>Use the value of the stock physically counted at the end of the day. Saving again replaces that day’s value for the outlet.</p>
    <button disabled={pending}>{pending ? "Saving…" : "Save closing stock"}</button>
    {message && <p className={styles.full} role="status">{message}</p>}
  </form>;
}
