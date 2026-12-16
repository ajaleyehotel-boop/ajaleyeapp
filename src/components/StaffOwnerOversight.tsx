import Link from "next/link";
import { PagedEntries } from "./PagedEntries";
import { requireOwnerFinancialAccess } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";
import styles from "./StaffOwnerOversight.module.css";

const localTime = new Intl.DateTimeFormat("en-NG", {
  day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit",
  timeZone: "Africa/Lagos",
});

export async function StaffOwnerOversight() {
  const { propertyId } = await requireOwnerFinancialAccess();
  const [cases, events] = await Promise.all([
    prisma.varianceCase.findMany({
      where: { propertyId },
      include: {
        order: { select: { reference: true } },
        product: { select: { name: true } },
        salesStaff: { select: { name: true } },
        kitchenStaff: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    prisma.auditLog.findMany({
      where: {
        propertyId,
        OR: [
          { module: { in: ["Kitchen", "Kitchen Station"] } },
          { action: { startsWith: "REQUEST_" } },
          { action: { in: ["CLOSE_SHIFT", "CONFIRM_CASH_HANDOVER"] } },
        ],
      },
      include: { user: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 12,
    }),
  ]);

  return <section className={`kitchen-panel ${styles.panel}`} aria-labelledby="staff-production-heading">
    <header className={styles.heading}>
      <h2 id="staff-production-heading">Staff Production &amp; Exceptions</h2>
      <Link href="/owner/audit">Full audit history →</Link>
    </header>
    <div className={styles.sections}>
      {cases.length ? <details className={styles.group}>
        <summary><span>Quantity exceptions</span><span className={styles.count}>{cases.length} recent</span></summary>
        <div className={styles.table}>
          <table>
            <thead><tr>{["Case / Order", "Item", "Staff", "Quantities", "Status"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{cases.map(item => <tr key={item.id}>
              <th scope="row">{item.reference}<small>{item.order?.reference ?? item.sourceType}</small></th>
              <td>{item.product?.name ?? "Order"}</td>
              <td>Service: {item.salesStaff?.name ?? "—"}<small>Kitchen: {item.kitchenStaff?.name ?? "—"}</small></td>
              <td>Ordered: {String(item.salesQuantity)}<small>{item.detectionRule === "ISSUED_QUANTITY_MISMATCH" ? "Issued" : "Prepared"}: {String(item.kitchenQuantity)}</small></td>
              <td>{item.status.replaceAll("_", " ")}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </details> : <div className={styles.empty}><h3>Quantity exceptions</h3><p>No quantity exceptions recorded.</p></div>}
      {events.length ? <details className={styles.group}>
        <summary><span>Recent activity</span><span className={styles.count}>{events.length} latest</span></summary>
        <PagedEntries label="Recent activity pages" entries={events.map(event => <li key={event.id}>
          <p>{event.description}</p>
          <small>{event.user?.name ?? "System"} · <time dateTime={event.createdAt.toISOString()}>{localTime.format(event.createdAt)}</time> · {event.status}</small>
        </li>)}/>
      </details> : <div className={styles.empty}><h3>Recent activity</h3><p>No production or exception activity recorded.</p></div>}
    </div>
  </section>;
}
