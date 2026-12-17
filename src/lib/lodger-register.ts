import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { reservationDateFilter, type ReservationDateParams } from "@/lib/reservation-dates";
import { isMoneyReceived, netOrderMinor, orderBalance } from "@/lib/accounting";
import { lodgingNights, lodgingPaymentStatus, recordedLateCheckout } from "@/lib/lodging-amenities";

type Cell = string | number | null;
type Sheet = { columns: string[]; rows: Cell[][] };

const identity = ["Reservation", "Guest name", "Phone", "Email", "Room number", "Room name", "Room type", "Stay status"];
const stay = ["Reservation", "Lodgers at check-in", "Booked nights", "Scheduled check-in (WAT)", "Actual check-in (WAT)",
  "Scheduled checkout (WAT)", "Actual checkout (WAT)", "Booked by", "Checked in by", "Checked out by"];
const accounts = ["Reservation", "Lodging billed (NGN)", "Lodging paid (NGN)", "Lodging outstanding (NGN)",
  "Overstay charge (NGN)", "Overstay rate (%)", "Total stay charges (NGN)", "Total outstanding (NGN)",
  "Lodging payments", "Debt contact", "Promised payment date", "Checkout reason or note"];
const timestamp = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Lagos", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit",
});
const time = (date: Date | null) => date ? timestamp.format(date).replace(",", "") : null;
const amount = (minor: bigint | number) => Number(minor) / 100;
const label = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase());

export type LodgerRegisterFilters = ReservationDateParams & { q?: string; roomType?: string; status?: string };

export function lodgerRegisterWhere(propertyId: string, filters: LodgerRegisterFilters): Prisma.ReservationWhereInput {
  const { checkInAt } = reservationDateFilter(filters);
  const status = filters.status === "CHECKED_IN" || filters.status === "CHECKED_OUT" ? filters.status : undefined;
  const q = filters.q?.trim();
  return {
    guest: { propertyId },
    room: { outlet: { propertyId, type: "HOTEL" }, ...(filters.roomType ? { roomTypeId: filters.roomType } : {}) },
    status: status ?? { in: ["CHECKED_IN", "CHECKED_OUT"] },
    AND: [
      ...(checkInAt ? [{ OR: [{ actualCheckInAt: checkInAt }, { actualCheckInAt: null, checkInAt }] }] : []),
      ...(q ? [{ OR: [
        { reference: { contains: q, mode: "insensitive" as const } },
        { guest: { name: { contains: q, mode: "insensitive" as const } } },
        { guest: { email: { contains: q, mode: "insensitive" as const } } },
        { guest: { phone: { contains: q } } },
        { room: { number: { contains: q, mode: "insensitive" as const } } },
        { room: { displayName: { contains: q, mode: "insensitive" as const } } },
      ] }] : []),
    ],
  };
}

export async function loadLodgerRegister(propertyId: string, filters: LodgerRegisterFilters) {
  const records = await prisma.reservation.findMany({
    where: lodgerRegisterWhere(propertyId, filters),
    orderBy: [{ actualCheckInAt: { sort: "desc", nulls: "last" } }, { checkInAt: "desc" }, { id: "desc" }],
    select: {
      id: true, reference: true, status: true, checkInAt: true, checkOutAt: true, actualCheckInAt: true, actualCheckOutAt: true,
      guest: { select: { name: true, phone: true, email: true } },
      room: { select: { number: true, displayName: true, roomType: { select: { name: true } } } },
      orders: {
        where: { status: { notIn: ["DRAFT", "VOIDED", "CANCELLED"] }, outlet: { propertyId } },
        select: {
          id: true, status: true, serviceType: true, idempotencyKey: true, totalMinor: true,
          refunds: { select: { amountMinor: true } },
          payments: {
            select: { reference: true, terminalReference: true, method: true, status: true, amountMinor: true, createdAt: true,
              refunds: { select: { amountMinor: true } } }, orderBy: { createdAt: "asc" },
          },
          debt: { select: { customerName: true, phone: true, email: true, promisedDate: true } },
        },
      },
    },
  });
  const entityIds = records.flatMap(row => [row.id, ...row.orders.filter(order => order.serviceType === "LODGING").map(order => order.id)]);
  const byEntity = new Map<string, { action: string; entityType: string | null; name: string | null; reason: string | null; count: number | null; at: number }[]>();
  for (let i = 0; i < entityIds.length; i += 500) {
    const events = await prisma.auditLog.findMany({
      where: {
        propertyId, status: "Success", entityId: { in: entityIds.slice(i, i + 500) },
        action: { in: ["CREATE_RESERVATION", "CHECK_IN", "CHECK_OUT", "REGISTER_CHECKOUT_DEBT", "RECORD_LODGING_PAYMENT"] },
      },
      select: { entityId: true, entityType: true, action: true, after: true, createdAt: true, user: { select: { name: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    for (const event of events) {
      if (!event.entityId) continue;
      const details = event.after as { lodgers?: unknown; reason?: unknown } | null;
      const count = details?.lodgers;
      const group = byEntity.get(event.entityId) ?? [];
      group.push({
        action: event.action, entityType: event.entityType, name: event.user?.name ?? null,
        reason: typeof details?.reason === "string" ? details.reason : null, at: event.createdAt.getTime(),
        count: typeof count === "number" && Number.isInteger(count) && count >= 1 && count <= 100 ? count : null,
      });
      byEntity.set(event.entityId, group);
    }
  }

  const sheets: Sheet[] = [{ columns: identity, rows: [] }, { columns: stay, rows: [] }, { columns: accounts, rows: [] }];
  for (const row of records) {
    const events = (byEntity.get(row.id) ?? []).filter(event => event.entityType === "Reservation");
    const booking = events.find(event => event.action === "CREATE_RESERVATION");
    const arrival = events.find(event => event.action === "CHECK_IN");
    const departure = events.find(event => event.action === "CHECK_OUT");
    const debtEvent = events.find(event => event.action === "REGISTER_CHECKOUT_DEBT");
    const orderEvents = row.orders.filter(order => order.serviceType === "LODGING").flatMap(order => byEntity.get(order.id) ?? []);
    const counts = [...events, ...orderEvents].filter(event => event.count !== null).sort((a, b) => b.at - a.at);
    const checkedInAt = row.actualCheckInAt?.getTime();
    const count = checkedInAt === undefined ? counts[0]?.count ?? null
      : counts.find(event => event.at <= checkedInAt)?.count ?? null;
    const lodging = lodgingPaymentStatus(row.orders);
    const overstay = recordedLateCheckout(row.orders, row.id, row.checkOutAt, row.actualCheckOutAt);
    const paymentDetails = row.orders.filter(order => order.serviceType === "LODGING").flatMap(order => order.payments)
      .filter(payment => isMoneyReceived(payment.method, payment.status) || payment.status === "REFUNDED")
      .map(payment => [label(payment.method), `NGN ${amount(payment.amountMinor).toFixed(2)}`, time(payment.createdAt),
        payment.reference, payment.terminalReference, payment.status === "REFUNDED" ? "Refunded" : null].filter(Boolean).join(" / ")).join(" | ");
    const debts = row.orders.flatMap(order => order.debt && orderBalance(order) > 0n ? [order.debt] : []);
    sheets[0].rows.push([row.reference, row.guest.name, row.guest.phone, row.guest.email, row.room.number, row.room.displayName, row.room.roomType.name, label(row.status)]);
    sheets[1].rows.push([row.reference, count, lodgingNights(row.checkInAt, row.checkOutAt), time(row.checkInAt), time(row.actualCheckInAt),
      time(row.checkOutAt), time(row.actualCheckOutAt), booking?.name ?? null, arrival?.name ?? null, departure?.name ?? null]);
    sheets[2].rows.push([row.reference, amount(lodging.billedMinor), amount(lodging.paidMinor), amount(lodging.billedMinor > lodging.paidMinor ? lodging.billedMinor - lodging.paidMinor : 0n),
      overstay ? amount(overstay.chargedMinor) : null, overstay?.rate ?? null,
      amount(row.orders.reduce((sum, order) => sum + netOrderMinor(order), 0n)),
      amount(row.orders.reduce((sum, order) => sum + orderBalance(order), 0n)), paymentDetails,
      [...new Set(debts.map(debt => [debt.customerName, debt.phone, debt.email].filter(Boolean).join(" / ")))].join(" | "),
      [...new Set(debts.map(debt => time(debt.promisedDate)?.split(" ")[0]))].join(" | "),
      departure?.reason ?? debtEvent?.reason ?? null]);
  }
  return sheets;
}

function csvCell(value: Cell) {
  const raw = String(value ?? "");
  const text = typeof value === "string" && (/^0\d+$/.test(value) || /^[\s\uFEFF]*[=+\-@]/.test(value) || /^[\t\r\n]/.test(value))
    ? "'" + raw : raw;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function lodgerRegisterCsv(sheets: Sheet[]) {
  const headers = sheets.flatMap((sheet, index) => index === 0 ? sheet.columns : sheet.columns.slice(1));
  const lines = sheets[0].rows.map((row, index) => [
    ...row, ...sheets.slice(1).flatMap(sheet => sheet.rows[index].slice(1)),
  ]);
  return "\uFEFF" + [headers, ...lines].map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

const escapeHtml = (value: Cell) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export function printableLodgerRegister(sheets: Sheet[]) {
  const titles = ["Guest and room", "Stay details", "Payments and balances"];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ajaleye Lodger Register</title><style>
@page { size: A4 landscape; margin: 10mm; }
body { font: 13px system-ui,sans-serif; margin: 18px; color: #102b37; }
table { width:100%; border-collapse:collapse; margin-bottom: 20px; }
th,td { text-align:left; padding:6px; border:1px solid #9aaeb6; vertical-align:top; overflow-wrap:anywhere; }
th { background:#e8f0f3; }
@media screen { .table { overflow:auto; } }
@media print { body { margin:0; font-size:9px; } .screen-only { display:none; } tr { break-inside:avoid; } section + section { break-before:page; } }
</style></head><body><h1>Ajaleye Lodger Register</h1>
<p>${sheets[0].rows.length} stays · West Africa Time</p><p class="screen-only">Use your browser’s Print command to print or save as PDF.</p>
${sheets.map((sheet, index) => `<section><h2>${titles[index]}</h2><div class="table"><table><thead><tr>${sheet.columns.map(column => `<th scope="col">${escapeHtml(column)}</th>`).join("")}</tr></thead><tbody>${
    sheet.rows.map(row => `<tr>${row.map(value => `<td>${escapeHtml(value)}</td>`).join("")}</tr>`).join("")
  }</tbody></table></div></section>`).join("")}</body></html>`;
}
