import { barServiceLabel, isBarService } from "@/lib/service-location-label";
import "server-only";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";
import { dashboardBounds, type DashboardRange } from "@/lib/dashboard";
import { isMoneyReceived } from "@/lib/accounting";

type Row = { key: string; label: string; expectedMinor: number; actualMinor: number; varianceMinor: number; variancePercent: number; status: string };
const empty = { connected: false, expectedMinor: 0, actualMinor: 0, varianceMinor: 0, variancePercent: 0, reconciledOutlets: 0, totalOutlets: 0, byMethod: [] as Row[], byOutlet: [] as Row[], byStaff: [] as Row[], byDate: [] as Row[], trend: [] as { label: string; valueMinor: number }[], unreconciled: { bankTransfers: 0, posSettlements: 0, roomCharges: 0, unmatched: 0, refundsVoids: 0 } };

function aggregate(rows: { key: string; label: string; expectedMinor: number; actualMinor: number }[]): Row[] {
  const groups = new Map<string, { label: string; expectedMinor: number; actualMinor: number }>();
  for (const row of rows) { const current = groups.get(row.key) ?? { label: row.label, expectedMinor: 0, actualMinor: 0 }; current.expectedMinor += row.expectedMinor; current.actualMinor += row.actualMinor; groups.set(row.key, current); }
  return [...groups].map(([key, row]) => { const varianceMinor = row.actualMinor - row.expectedMinor; return { key, ...row, varianceMinor, variancePercent: row.expectedMinor ? Number((varianceMinor / row.expectedMinor * 100).toFixed(1)) : 0, status: varianceMinor === 0 ? "BALANCED" : varianceMinor < 0 ? "SHORTAGE" : "OVERAGE" }; });
}

export async function getReconciliationData(range: DashboardRange = "today", outletId?: string, from?: Date, to?: Date) {
  try {
    const session = await auth(); const sessionUserId = (session?.user as { id?: string } | undefined)?.id;
    const user = sessionUserId && sessionUserId !== "local-owner" ? await prisma.user.findUnique({ where: { id: sessionUserId }, select: { propertyId: true } }) : null;
    const propertyId = user?.propertyId ?? (await prisma.property.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } }))?.id;
    if (!propertyId) return { ...empty, connected: true, outlets: [] as { id: string; name: string }[] };
    const bounds = dashboardBounds(range, from, to);
    const outlets = await prisma.outlet.findMany({ where: { propertyId }, select: { id: true, name: true, type: true }, orderBy: { name: "asc" } });
    const barIds = outlets.filter(outlet => isBarService(outlet.type)).map(outlet => outlet.id);
    const barSelected = outletId === "bar-services" || (outletId !== undefined && barIds.includes(outletId));
    const outletWhere = barSelected ? { id: { in: barIds } } : outletId ? { id: outletId } : {};
    const groupedOutlet = (id: string, name: string) => barIds.includes(id) ? { outletKey: "bar-services", outlet: barServiceLabel } : { outletKey: id, outlet: name };
    const [stored, payments, refunds] = await Promise.all([
      prisma.reconciliation.findMany({ where: { outlet: { propertyId, ...outletWhere }, businessDate: { gte: bounds.start, lt: bounds.end } }, include: { outlet: { select: { name: true } } }, orderBy: { businessDate: "asc" } }),
      prisma.payment.findMany({ where: { outlet: { propertyId, ...outletWhere }, createdAt: { gte: bounds.start, lt: bounds.end }, status: { notIn: ["FAILED", "VOIDED", "REFUNDED"] } }, include: { outlet: { select: { name: true } }, staff: { select: { id: true, name: true, staffId: true } } } }),
      prisma.refund.count({ where: { order: { outlet: { propertyId, ...outletWhere } }, createdAt: { gte: bounds.start, lt: bounds.end } } }),
    ]);
    const paymentSource = payments.filter((payment) => payment.method !== "COMPLIMENTARY").map((payment) => ({ key: payment.method, label: payment.method.replaceAll("_", " "), ...groupedOutlet(payment.outletId, payment.outlet.name), staffKey: payment.staff.id, staff: `${payment.staff.name} · ${payment.staff.staffId ?? "Staff ID pending"}`, dateKey: new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(payment.createdAt), date: payment.createdAt.toLocaleDateString("en-NG", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Africa/Lagos" }), expectedMinor: Number(payment.amountMinor), actualMinor: isMoneyReceived(payment.method, payment.status) ? Number(payment.amountMinor) : 0 }));
    const source = stored.length ? stored.map((row) => ({ key: row.method, label: row.method.replaceAll("_", " "), ...groupedOutlet(row.outletId, row.outlet.name), dateKey: row.businessDate.toISOString().slice(0, 10), date: row.businessDate.toLocaleDateString("en-NG", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Africa/Lagos" }), expectedMinor: Number(row.expectedMinor), actualMinor: Number(row.verifiedMinor) })) : paymentSource;
    const byMethod = aggregate(source.map((row) => ({ key: row.key, label: row.label, expectedMinor: row.expectedMinor, actualMinor: row.actualMinor })));
    const byOutlet = aggregate(source.map((row) => ({ key: row.outletKey, label: row.outlet, expectedMinor: row.expectedMinor, actualMinor: row.actualMinor })));
    const byStaff = aggregate(paymentSource.map((row) => ({ key: row.staffKey, label: row.staff, expectedMinor: row.expectedMinor, actualMinor: row.actualMinor })));
    const byDate = aggregate(source.map((row) => ({ key: row.dateKey, label: row.date, expectedMinor: row.expectedMinor, actualMinor: row.actualMinor })));
    const expectedMinor = source.reduce((sum, row) => sum + row.expectedMinor, 0); const actualMinor = source.reduce((sum, row) => sum + row.actualMinor, 0); const varianceMinor = actualMinor - expectedMinor;
    const pendingBank = payments.filter((p) => p.method === "BANK_TRANSFER" && ["PENDING", "RECORDED"].includes(p.status)).length;
    const pendingPos = payments.filter((p) => p.method === "POS_CARD" && p.status !== "SETTLED").length;
    const roomCharges = payments.filter((p) => p.method === "ROOM_CHARGE" && p.status !== "SETTLED").length;
    return { connected: true, outlets: [...outlets.filter(outlet => !isBarService(outlet.type)), ...(barIds.length ? [{ id: "bar-services", name: barServiceLabel }] : [])], expectedMinor, actualMinor, varianceMinor, variancePercent: expectedMinor ? Number((varianceMinor / expectedMinor * 100).toFixed(1)) : 0, reconciledOutlets: byOutlet.filter((r) => r.varianceMinor === 0 && r.expectedMinor > 0).length, totalOutlets: byOutlet.length, byMethod, byOutlet, byStaff, byDate, trend: byDate.map((row) => ({ label: row.label, valueMinor: row.varianceMinor })), unreconciled: { bankTransfers: pendingBank, posSettlements: pendingPos, roomCharges, unmatched: stored.filter((r) => r.status === "OPEN" || r.status === "INVESTIGATING").length, refundsVoids: refunds } };
  } catch { return { ...empty, outlets: [] as { id: string; name: string }[] }; }
}
