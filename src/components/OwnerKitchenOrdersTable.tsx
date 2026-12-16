import Link from "next/link";
import { kitchenOrdersForView, kitchenStatusLabel, kitchenViews, type getKitchenDisplay, type KitchenView } from "@/lib/kitchen";
import styles from "./OwnerKitchenOrdersTable.module.css";

const formatTime = new Intl.DateTimeFormat("en-NG", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });
const currency = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" });
const time = (value: string) => formatTime.format(new Date(value));
const money = (value: number) => currency.format(value / 100);

export function kitchenDisplayHref(view?: KitchenView, outlet?: string) {
  const params = new URLSearchParams();
  if (view) params.set("view", view);
  if (outlet) params.set("outlet", outlet);
  return `/owner/kitchen${params.size ? `?${params}` : ""}`;
}

export function OwnerKitchenOrdersTable({ data, view }: { data: Awaited<ReturnType<typeof getKitchenDisplay>>; view: KitchenView }) {
  const rows = kitchenOrdersForView(data, view);
  return <main className="kitchen-page">
    <header className="kitchen-heading">
      <div><Link href={kitchenDisplayHref(undefined, data.selectedOutlet)}>← Kitchen Display</Link>
        <h1>{kitchenViews[view]}</h1><p>Order and production times are shown in Lagos time.</p></div>
      <form>
        <input type="hidden" name="view" value={view}/>
        <select name="outlet" defaultValue={data.selectedOutlet ?? ""} aria-label="Outlet"><option value="">All outlets</option>
          {data.outlets.map(outlet => <option value={outlet.id} key={outlet.id}>{outlet.name}</option>)}
        </select><button>Apply</button>
      </form>
    </header>
    <nav className={styles.views} aria-label="Kitchen order views">{(Object.keys(kitchenViews) as KitchenView[]).map(key =>
      <Link key={key} href={kitchenDisplayHref(key, data.selectedOutlet)} aria-current={key === view ? "page" : undefined} prefetch={false}>{kitchenViews[key]}</Link>)}</nav>
    {!data.connected ? <p className="kitchen-banner">Kitchen orders are temporarily unavailable. Refresh to try again.</p>
      : <section className="kitchen-panel">
        {!rows.length ? <p className={styles.empty}>No matching kitchen orders for this outlet and stage.</p>
          : <div className={styles.scroll} tabIndex={0} role="region" aria-label={`${kitchenViews[view]} table`}>
            <table className={styles.table}>
              <caption>{rows.length} {rows.length === 1 ? "order" : "orders"}</caption>
              <thead><tr>{["Order / Ticket", "Date & time", "Outlet / Location", "Menu items", "Order taken by", "Kitchen staff", "Stage", "Issued / Difference", "Notes", "Order total"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
              <tbody>{rows.map(order => <tr key={order.id}>
                <th scope="row">{order.reference}{order.ticket && <small>{order.ticket}</small>}</th>
                <td><time dateTime={order.createdAt}>{time(order.createdAt)}</time><small>{order.minutesOpen} min open</small></td>
                <td>{order.outlet}<small>{order.location}</small>{order.guest && <small>Guest: {order.guest}</small>}</td>
                <td><ul>{order.items.map(item => <li key={item.id}>
                  {item.quantity} × {item.name}<small>{money(item.totalMinor)} · {item.issueRecorded ? `Issued: ${item.issued}` : "Issue pending"}</small>
                </li>)}</ul></td>
                <td>{order.server}{order.serverStaffId && <small>{order.serverStaffId}</small>}</td>
                <td>{order.kitchenStaff ?? "—"}</td>
                <td>{kitchenStatusLabel[order.status] ?? order.status}{order.stageAt && <small><time dateTime={order.stageAt}>{time(order.stageAt)}</time></small>}</td>
                <td>{order.issueComplete ? `${order.issuedTotal} of ${order.orderedTotal}` : `Pending · ${order.orderedTotal} ordered`}
                  {order.issueComplete && <small>Difference: {order.differenceTotal > 0 ? "+" : ""}{order.differenceTotal}</small>}</td>
                <td>{order.notes || "—"}</td><td>{money(order.totalMinor)}</td>
              </tr>)}</tbody>
            </table>
          </div>}
      </section>}
  </main>;
}
