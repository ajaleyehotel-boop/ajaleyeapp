import { OrderDebtorsTable } from "@/components/OrderDebtorsTable";
import { requireOwnerFinancialAccess } from "@/lib/authorization";
import Link from "next/link";
import { listLodgingBalances, listOrderDebtors } from "@/lib/order-debtors";

const money = (minor: number) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" }).format(minor / 100);
const date = new Intl.DateTimeFormat("en-NG", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Africa/Lagos" });
const stayLabels: Record<string, string> = {
  PENDING: "Pending", CONFIRMED: "Reserved", CHECKED_IN: "In house", CHECKED_OUT: "Checked out",
};

export default async function Page() {
  const { propertyId } = await requireOwnerFinancialAccess();
  const [lodging, orders] = await Promise.all([listLodgingBalances(propertyId), listOrderDebtors(propertyId, undefined, false, true)]);
  return <main className="staff-page"><header className="staff-heading"><h1>Debtors</h1></header>
    <section className="staff-panel order-debtors">
      <header><h2>Outstanding Lodging Balances</h2></header>
      {lodging.length ? <div className="table-scroll"><table>
        <thead><tr>{["Guest", "Phone", "Room", "Reservation", "Stay status", "Charged", "Paid", "Outstanding", "Promised payment date"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{lodging.map(stay => <tr key={stay.id}>
          <td>{stay.guest}</td><td>{stay.phone ?? "—"}</td><td>{stay.room}</td>
          <td>{stay.status === "CHECKED_IN" ? stay.reference : <Link href={`/owner/reservations?q=${encodeURIComponent(stay.reference)}`}>{stay.reference}</Link>}</td>
          <td>{stayLabels[stay.status]}</td><td>{money(stay.charged)}</td><td>{money(stay.paid)}</td>
          <td><strong>{money(stay.balance)}</strong></td><td>{stay.promisedDate ? date.format(stay.promisedDate) : "—"}</td>
        </tr>)}</tbody>
        <tfoot><tr><th scope="row" colSpan={7}>Total lodging outstanding</th><td>{money(lodging.reduce((total, stay) => total + stay.balance, 0))}</td><td/></tr></tfoot>
      </table></div> : <p>No outstanding lodging balances.</p>}
    </section>
    <OrderDebtorsTable rows={orders}/>
  </main>;
}
