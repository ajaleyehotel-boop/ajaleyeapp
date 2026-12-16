import type { OrderDebtor } from "@/lib/order-debtors";

const date = new Intl.DateTimeFormat("en-NG", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Africa/Lagos" });
const currency = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" });

export function OrderDebtorsTable({ rows }: { rows: OrderDebtor[] }) {
  return <section className="staff-panel order-debtors">
    <header><h2>Unpaid Orders</h2></header>
    {rows.length ? <div className="table-scroll"><table>
      <thead><tr>{["Order date", "Order", "Customer", "Phone", "Email", "Outstanding", "Attended by", "Promised payment date"].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <td>{date.format(new Date(row.orderedAt))}</td><td>{row.reference}</td><td>{row.customer}</td><td>{row.phone}</td>
        <td>{row.email || "—"}</td><td>{currency.format(row.amount / 100)}</td><td>{row.staff}</td>
        <td>{date.format(new Date(`${row.promisedDate}T12:00:00Z`))}</td>
      </tr>)}</tbody>
    </table></div> : <p>No recorded debtor orders have an outstanding balance.</p>}
  </section>;
}
