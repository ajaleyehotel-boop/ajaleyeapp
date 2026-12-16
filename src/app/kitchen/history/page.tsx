import Link from "next/link";
import { z } from "zod";
import { KitchenShell } from "@/components/KitchenShell";
import { businessRangeBounds } from "@/lib/date-range";
import { requireKitchenContext } from "@/lib/kitchen-access";
import { prisma } from "@/lib/prisma";
import styles from "./history.module.css";

export const metadata = { title: "Kitchen History" };

const periods = { today: "Today", yesterday: "Yesterday", date: "Specific date", week: "This week", month: "This month", year: "This year" } as const;
type Period = keyof typeof periods;
const eventNames: Record<string, string> = {
  RECEIVED: "Received", ACCEPTED: "Ticket accepted", PREPARING: "Preparation started", PREPARED: "Prepared",
  REJECTED: "Rejected", EXTRA: "Extra portions", REMAKE: "Remake", WASTE: "Waste", ISSUED: "Portions issued",
  READY: "Marked ready", COLLECTED: "Issue finished", KITCHEN_ONLY: "Kitchen-only production", CORRECTION: "Correction",
};
const dateTime = new Intl.DateTimeFormat("en-NG", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });
const localDate = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Africa/Lagos" });
const pageSize = 50;

export default async function Page({ searchParams }: { searchParams: Promise<{ period?: string; date?: string; page?: string }> }) {
  const context = await requireKitchenContext();
  const { period: raw, date: rawDate, page: rawPage } = await searchParams;
  const period = raw && Object.hasOwn(periods, raw) ? raw as Period : "today";
  const now = new Date();
  const today = localDate.format(now);
  const date = z.iso.date().safeParse(rawDate).data ?? today;
  const year = Number(today.slice(0, 4));
  const range = period === "year"
    ? { start: new Date(`${year}-01-01T00:00:00+01:00`), end: new Date(`${year + 1}-01-01T00:00:00+01:00`) }
    : period === "date"
      ? businessRangeBounds("custom", new Date(`${date}T12:00:00Z`), new Date(`${date}T12:00:00Z`), now)
      : businessRangeBounds(period, undefined, undefined, now);
  const where = {
    propertyId: context.station.propertyId, department: "KITCHEN" as const,
    occurredAt: { gte: range.start, lt: range.end },
  };
  const total = await prisma.productionEvent.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const requestedPage = Number(rawPage);
  const page = Number.isSafeInteger(requestedPage) ? Math.min(pageCount, Math.max(1, requestedPage)) : 1;
  const events = await prisma.productionEvent.findMany({
    where, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize,
    select: {
      id: true, occurredAt: true, type: true, quantity: true, reason: true,
      employee: { select: { name: true, staffId: true } }, product: { select: { name: true } },
      order: { select: { reference: true } }, ticket: { select: { reference: true } },
    },
  });
  const pageHref = (next: number) => `/kitchen/history?${new URLSearchParams({ period, ...(period === "date" ? { date } : {}), page: String(next) })}`;
  return <KitchenShell context={context} title="Kitchen History">
    <section className={styles.panel} aria-label="Kitchen production history">
      <form className={styles.filters}>
        <label>Period<select name="period" defaultValue={period}>{Object.entries(periods).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>Date for “Specific date”<input name="date" type="date" defaultValue={date}/></label>
        <button type="submit">Apply filter</button>
      </form>
      <p className={styles.summary}>{period === "date" ? date : periods[period]} · {total} {total === 1 ? "record" : "records"} · Lagos time</p>
      {!events.length ? <p className={styles.empty}>No kitchen activity in this period.</p> : <div className={styles.scroll} role="region" aria-label="Kitchen activity table" tabIndex={0}>
        <table>
          <thead><tr>{["Date & time", "Order / Ticket", "Action", "Menu item", "Quantity", "Kitchen employee", "Note"].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{events.map(event => <tr key={event.id}>
            <td><time dateTime={event.occurredAt.toISOString()}>{dateTime.format(event.occurredAt)}</time></td>
            <td>{event.order?.reference ?? "Kitchen-only"}<small>{event.ticket.reference}</small></td>
            <td>{eventNames[event.type] ?? event.type}</td><td>{event.product?.name ?? "—"}</td>
            <td>{event.quantity?.toString() ?? "—"}</td><td>{event.employee.name}<small>{event.employee.staffId}</small></td>
            <td>{event.reason || "—"}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      {pageCount > 1 && <nav className={styles.pages} aria-label="History pages">
        {page > 1 && <Link href={pageHref(page - 1)} prefetch={false}>← Previous</Link>}
        <span>Page {page} of {pageCount}</span>
        {page < pageCount && <Link href={pageHref(page + 1)} prefetch={false}>Next →</Link>}
      </nav>}
    </section>
  </KitchenShell>;
}
