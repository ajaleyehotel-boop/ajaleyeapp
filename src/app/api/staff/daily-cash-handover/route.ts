import { NextResponse } from "next/server";
import { z } from "zod";
import { getStaffContext } from "@/lib/staff-access";
import { serviceActor } from "@/lib/staff-service-actor";
import { fourDigitPin } from "@/lib/staff-pin";
import { verifyStaffPinAttempt } from "@/lib/staff-pin-attempt";
import { businessRangeBounds } from "@/lib/date-range";
import { prisma } from "@/lib/prisma";
import { staffCashReceiptAction, staffCashReceipts, type CashReceiptDetails } from "@/lib/staff-daily-cash-handover";

const schema = z.object({
  verificationToken: z.string(), deviceId: z.string().min(1).max(80),
  requestId: z.uuid(), day: z.iso.datetime(), amountMinor: z.number().int().positive().max(10_000_000_000),
  managerCode: z.string().trim().min(1).max(80), pin: z.string().regex(fourDigitPin),
  note: z.string().trim().max(300),
});
const headers = { "Cache-Control": "private, no-store" };

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers });
}

export async function POST(request: Request) {
  const context = await getStaffContext();
  if (!context?.allowed.includes("daily-activity")) return error("Sign in at an authorized staff station.", 403);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return error("Enter the cash amount, manager staff ID and four-digit PIN.", 400);
  const input = parsed.data;
  let employee;
  try { employee = (await serviceActor(context, input, "PERSONAL")).user; }
  catch { return error("Verify your staff ID and PIN again.", 403); }

  const propertyId = context.user.propertyId;
  const managerWhere = { propertyId, active: true, role: "MANAGER" as const, NOT: { permissions: { hasSome: ["pos.login", "kitchen.station"] } } };
  const manager = await prisma.user.findFirst({
    where: { ...managerWhere, staffId: input.managerCode.toUpperCase() },
    select: { id: true },
  });
  if (!manager || manager.id === employee.id) return error("A different active manager must confirm receipt.", 400);
  const verify = await verifyStaffPinAttempt(manager.id, input.pin);
  if (verify.status !== "VALID") return error("Manager verification failed.", verify.status === "LOCKED" ? 429 : 400);

  try {
    const result = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"staff-cash:" + propertyId + ":" + employee.id}))`;
      const verifiedManager = await tx.user.findFirst({
        where: { ...managerWhere, id: manager.id, transactionPinVersion: verify.pinVersion },
        select: { name: true },
      });
      if (!verifiedManager) return "manager";
      const previous = await tx.auditLog.findFirst({
        where: { id: input.requestId, propertyId, action: staffCashReceiptAction, userId: manager.id, entityId: input.day },
        select: { after: true },
      });
      if (previous) {
        const detail = previous.after as CashReceiptDetails | null;
        return detail?.employeeId === employee.id && detail.amountMinor === input.amountMinor && (detail.note ?? "") === input.note ? "saved" : "duplicate";
      }
      const { start, end } = businessRangeBounds("today");
      if (input.day !== start.toISOString()) return "date";
      const createdAt = { gte: start, lt: end };
      const cash = { staffId: employee.id, method: "CASH" as const, outlet: { propertyId }, order: { serviceType: { not: "CAR_WASH" as const } } };
      const [paid, refunded, receipts] = await Promise.all([
        tx.payment.aggregate({ where: { ...cash, createdAt, status: { in: ["RECORDED", "VERIFIED", "SETTLED", "REFUNDED"] } }, _sum: { amountMinor: true } }),
        tx.refund.aggregate({ where: { createdAt, payment: cash }, _sum: { amountMinor: true } }),
        staffCashReceipts(tx, propertyId, employee.id, input.day),
      ]);
      const net = Number((paid._sum.amountMinor ?? 0n) - (refunded._sum.amountMinor ?? 0n));
      const remitted = receipts.reduce((sum, receipt) => sum + ((receipt.after as CashReceiptDetails | null)?.amountMinor ?? 0), 0);
      const remaining = net - remitted;
      if (input.amountMinor > remaining) return "amount";
      const details: CashReceiptDetails = {
        employeeId: employee.id, employeeName: employee.name, employeeCode: employee.staffId, managerName: verifiedManager.name,
        station: context.user.staffId, amountMinor: input.amountMinor, netCashMinor: net,
        remainingMinor: remaining - input.amountMinor, note: input.note || null,
      };
      await tx.auditLog.create({ data: {
        id: input.requestId, propertyId, userId: manager.id, module: "Cash Handover", action: staffCashReceiptAction,
        status: "Success", entityType: "StaffDailyCashHandover", entityId: input.day,
        description: "Manager confirmed cash received from staff", after: details,
      } });
      return "saved";
    });
    if (result === "saved") return NextResponse.json({ ok: true }, { headers });
    if (result === "amount") return error("Cash exceeds the remaining amount to remit. Refresh the report and check the amount.", 409);
    if (result === "date") return error("The business day changed. Reload today’s report.", 409);
    if (result === "duplicate") return error("The handover reference was already used.", 409);
    return error("Verify the manager again.", 400);
  } catch {
    return error("Could not confirm the handover. Refresh the report before trying again.", 500);
  }
}
