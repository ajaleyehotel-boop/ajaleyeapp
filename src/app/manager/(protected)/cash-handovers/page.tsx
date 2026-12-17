import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { requireCashHandoverManager } from "@/lib/authorization";
import { businessRangeBounds } from "@/lib/date-range";
import { cashHandoverReport, type CashHandoverParams } from "@/lib/staff-cash-handover-report";
import { StaffCashHandoverReport } from "@/components/StaffCashHandoverReport";
import { prisma } from "@/lib/prisma";

const action = "RECORD_DAILY_CASH_HANDOVER";
const path = "/manager/cash-handovers";
const currency = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" });

async function dailyCash(db: Prisma.TransactionClient, propertyId: string, now: Date) {
  const { start, end } = businessRangeBounds("today", undefined, undefined, now);
  const createdAt = { gte: start, lt: end };
  const order = { serviceType: { not: "CAR_WASH" } };
  const [payments, refunds, handover] = await Promise.all([
    db.payment.aggregate({
      where: { method: "CASH", status: { in: ["RECORDED", "VERIFIED", "SETTLED", "REFUNDED"] },
        outlet: { propertyId }, order, createdAt },
      _sum: { amountMinor: true },
    }),
    db.refund.aggregate({
      where: { createdAt, payment: { method: "CASH", outlet: { propertyId }, order } },
      _sum: { amountMinor: true },
    }),
    db.auditLog.findFirst({ where: { propertyId, action, createdAt }, orderBy: { createdAt: "desc" } }),
  ]);
  return {
    expected: Number((payments._sum.amountMinor ?? 0n) - (refunds._sum.amountMinor ?? 0n)),
    handover, day: start.toISOString(),
  };
}

async function recordCash(form: FormData) {
  "use server";
  const manager = await requireCashHandoverManager();
  const raw = String(form.get("amount") ?? "").trim();
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(raw)) redirect(path + "?result=invalid");
  const received = Math.round(Number(raw) * 100);
  const result = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"daily-cash:" + manager.propertyId}))`;
    const now = new Date();
    const { expected, handover, day } = await dailyCash(tx, manager.propertyId, now);
    if (String(form.get("day")) !== day) return "day-changed";
    const prior = handover?.after as { received?: number; expected?: number } | null;
    if (prior?.received === received && prior.expected === expected) return "saved";
    await tx.auditLog.create({ data: {
      propertyId: manager.propertyId, userId: manager.id, module: "Cash Handover",
      action, status: "Success", entityType: "DailyCashHandover", entityId: day,
      description: "Manager recorded end-of-day cash received", createdAt: now,
      after: { received, expected, difference: received - expected },
    } });
    return "saved";
  });
  redirect(path + "?result=" + result);
}

export default async function ManagerCashHandoversPage({ searchParams }: {
  searchParams: Promise<CashHandoverParams & { result?: string }>;
}) {
  const manager = await requireCashHandoverManager();
  const now = new Date();
  const params = await searchParams;
  const [{ expected, handover, day }, report] = await Promise.all([
    dailyCash(prisma, manager.propertyId, now), cashHandoverReport(manager.propertyId, params),
  ]);
  const prior = handover?.after as { received?: number; expected?: number; difference?: number } | null;
  const { result } = params;
  const money = (minor: number) => currency.format(minor / 100);
  return <main className="staff-page">
    <header className="staff-heading"><h1>Daily Cash Handover</h1></header>
    <div className="staff-panel"><StaffCashHandoverReport key={JSON.stringify([report.filter, report.selectedStaff])} report={report}/></div>
    <section className="staff-panel">
      <h2>Property cash count</h2>
      <p>{now.toLocaleDateString("en-GB", { timeZone: "Africa/Lagos" })} WAT</p>
      <p>Expected cash from sales after cash refunds <strong>{money(expected)}</strong></p>
      {prior && typeof prior.received === "number" && typeof prior.difference === "number" && <>
        <p>Last cash count received <strong>{money(prior.received)}</strong></p>
        <p>Difference at last count <strong>{money(prior.difference)}</strong></p>
        {prior.expected !== expected && <p>Cash sales have changed since the last count.</p>}
      </>}
      <form action={recordCash}>
        <input type="hidden" name="day" value={day}/>
        <label>Cash received from staff (₦) <input name="amount" type="number" min="0" max="9999999999.99" step="0.01" required/></label>
        <button type="submit">Record cash handover</button>
      </form>
      {result === "saved" && <p role="status">Cash handover saved.</p>}
      {result === "invalid" && <p role="alert">Enter a valid cash amount.</p>}
      {result === "day-changed" && <p role="alert">The business day changed. Review the current totals before saving.</p>}
    </section>
  </main>;
}
