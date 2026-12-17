import { randomUUID } from "node:crypto";
import { z } from "zod";
import { authorizationStatus, requireCashHandoverManager, requireOwnerFinancialAccess } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";
import { verifyAccountPasswordAttempt } from "@/lib/account-password-attempt";
import { passwordForRole } from "@/lib/account-password-policy";
import { isMoneyReceived } from "@/lib/accounting";
import { applyCorrection, correctionOrderInclude, prepareCorrection, type OrderCorrection } from "@/lib/order-corrections";
import { emitOperationalEvents, operationalAudience } from "@/lib/operational-events";

const headers = { "Cache-Control": "private, no-store" };
const schema = z.object({
  id: z.uuid(), decision: z.enum(["APPROVE", "REJECT", "REFUND"]), pin: passwordForRole("MANAGER").optional(),
  note: z.string().trim().min(5).max(500), receipt: z.string().trim().max(100).optional(),
  amountMinor: z.number().int().positive().safe().optional(),
});

export async function GET(request: Request) {
  try {
    const account = new URL(request.url).searchParams.get("portal") === "owner"
      ? await requireOwnerFinancialAccess() : await requireCashHandoverManager();
    const scope = { propertyId: account.propertyId, entityType: "Order" };
    const fields = { id: true, entityId: true, action: true, status: true, description: true, createdAt: true, after: true, user: { select: { name: true } } } as const;
    const [waiting, recent] = await Promise.all([
      prisma.auditLog.findMany({ where: { ...scope, action: { in: ["REQUEST_ORDER_EDIT", "REQUEST_CANCELLATION"] }, status: "Pending" },
        orderBy: { createdAt: "desc" }, select: fields }),
      prisma.auditLog.findMany({
        where: { ...scope, action: { in: ["REQUEST_ORDER_EDIT", "EDIT_ORDER", "REVIEW_ORDER_EDIT", "REQUEST_CANCELLATION", "REVIEW_CANCELLATION"] } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100, select: fields,
      }),
    ]);
    const events = [...new Map([...waiting, ...recent].map(event => [event.id, event])).values()];
    const decisions = new Map(events.filter(event => ["REVIEW_ORDER_EDIT", "REVIEW_CANCELLATION"].includes(event.action)).map(event => {
      const details = event.after as { requestId?: string; outcome?: string; note?: string; refundReference?: string } | null;
      return [details?.requestId, { ...details, manager: event.user?.name, at: event.createdAt }];
    }));
    const candidates = events.filter(event => !["REVIEW_ORDER_EDIT", "REVIEW_CANCELLATION"].includes(event.action)).map(event => {
      if (event.action === "REQUEST_CANCELLATION") {
        const details = event.after as { orderReference?: string; reason?: string } | null;
        return { id: event.id, at: event.createdAt, by: event.user?.name ?? "Staff",
          reference: details?.orderReference ?? event.description.match(/\bORD-[\w-]+/i)?.[0] ?? event.entityId,
          reason: details?.reason ?? event.description, wholeCancellation: true,
          outcome: event.status, decision: decisions.get(event.id) };
      }
      const details = event.after as { correction: OrderCorrection; reason: string; foodCancellation?: boolean };
      return { id: event.id, at: event.createdAt, by: event.user?.name ?? "Staff",
        reference: details.correction.reference, correction: details.correction, reason: details.reason,
        itemCancellation: details.correction.change.quantity === 0, foodCancellation: details.foodCancellation,
        outcome: event.action === "EDIT_ORDER" ? "Applied" : decisions.get(event.id)?.outcome ?? event.status,
        decision: decisions.get(event.id) };
    });
    return Response.json({ rows: candidates.sort((a, b) => Number(b.outcome === "Pending") - Number(a.outcome === "Pending")
      || b.at.getTime() - a.at.getTime()) }, { headers });
  } catch (failure) {
    return Response.json({ error: "Could not load order corrections." }, { status: authorizationStatus(failure) ?? 500, headers });
  }
}

export async function POST(request: Request) {
  try {
    const manager = await requireCashHandoverManager();
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
      return Response.json({ error: "Send a JSON decision." }, { status: 415, headers });
    }
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "Enter a valid decision and note." }, { status: 400, headers });
    const input = parsed.data;
    const scope = { id: input.id, propertyId: manager.propertyId, action: "REQUEST_ORDER_EDIT", status: "Pending", entityType: "Order" };
    const submitted = await prisma.auditLog.findFirst({ where: scope, select: { after: true } });
    if (!submitted) throw Error("This request is no longer pending.");
    const details = submitted.after as { correction?: { change?: { quantity?: number } } } | null;
    const needsPin = input.decision === "REFUND" || details?.correction?.change?.quantity !== 0;
    if (needsPin && !input.pin) return Response.json({ error: "Enter your manager PIN." }, { status: 400, headers });
    const proof = needsPin && input.pin
      ? await verifyAccountPasswordAttempt(manager.id, input.pin, 6, { recordLogin: false }) : null;
    if (proof && proof.status !== "VALID") return Response.json({ error: "Manager PIN verification failed." }, { status: proof.status === "LOCKED" ? 429 : 403, headers });
    const outcome = await prisma.$transaction(async tx => {
      const propertyId = manager.propertyId;
      await tx.$queryRaw`SELECT id FROM "AuditLog" WHERE id = ${input.id} AND "propertyId" = ${propertyId} FOR UPDATE`;
      if (!await tx.user.findFirst({ where: { id: manager.id, active: true, role: "MANAGER", propertyId, ...(proof?.status === "VALID" ? { passwordVersion: proof.passwordVersion } : {}) }, select: { id: true } })) {
        throw Error("Manager verification changed. Verify again.");
      }
      const event = await tx.auditLog.findFirst({ where: scope });
      if (!event?.entityId) throw Error("This request is no longer pending.");
      if (event.userId === manager.id) throw Error("A different manager must review a pending correction.");
      if (await tx.auditLog.findFirst({ where: { propertyId, action: "REVIEW_ORDER_EDIT", after: { path: ["requestId"], equals: event.id } }, select: { id: true } })) {
        throw Error("This correction has already been reviewed.");
      }
      const pending = event.after as unknown as { correction: OrderCorrection; foodCancellation?: boolean };
      if (!needsPin && pending.correction.change.quantity !== 0) throw Error("This request is no longer pending.");
      const order = await tx.order.findFirst({ where: { id: event.entityId, outlet: { propertyId } }, include: correctionOrderInclude });
      if (!order) throw Error("Order unavailable.");
      let result = "Rejected";
      let refundReference: string | undefined;
      if (input.decision === "APPROVE") {
        const correction = await prepareCorrection(tx, order, propertyId, pending.correction.change);
        if (correction.after.totalMinor !== pending.correction.after.totalMinor || correction.after.item !== pending.correction.after.item ||
          correction.line?.unitMinor !== pending.correction.line?.unitMinor) throw Error("Menu price changed. Ask staff to submit a fresh correction.");
        const line = correction.line;
        const allowFoodCancellation = line?.destination === "KITCHEN" && line.quantity === 0
          && ["OPEN", "SENT_TO_KITCHEN", "READY"].includes(order.status)
          && !order.debt && !order.payments.length && !order.refunds.length
          && !order.discountMinor && !order.taxMinor && !order.serviceChargeMinor
          && !order.productionTickets.some(ticket => ticket.department === "KITCHEN" && ticket.status === "COLLECTED")
          && !await tx.productionEvent.findFirst({
            where: { propertyId, orderId: order.id, orderItemId: line.id, type: { in: ["ISSUED", "COLLECTED"] } },
            select: { id: true },
          })
          && !await tx.auditLog.findFirst({
            where: { propertyId, entityType: "Order", entityId: order.id, action: "MARK_SERVED", status: "Success" }, select: { id: true },
          });
        if (correction.protectedRecord && !allowFoodCancellation) result = "Resolution recorded";
        else {
          await applyCorrection(tx, order, correction, allowFoodCancellation);
          result = "Approved and applied";
        }
      }
      if (input.decision === "REFUND") {
        const payment = order.payments.find(row => row.reference === input.receipt && isMoneyReceived(row.method, row.status));
        const reduction = BigInt(pending.correction.before.totalMinor) - BigInt(pending.correction.after.totalMinor);
        const amount = BigInt(input.amountMinor ?? 0);
        const refundable = payment ? payment.amountMinor - payment.refunds.reduce((sum, refund) => sum + refund.amountMinor, 0n) : 0n;
        if (order.updatedAt.toISOString() !== pending.correction.version || !payment || amount <= 0n || amount > refundable || amount > reduction) {
          throw Error("The order changed or the refund exceeds the requested reduction or available receipt balance.");
        }
        refundReference = `RFD-${randomUUID()}`;
        await tx.refund.create({ data: { reference: refundReference, orderId: order.id, paymentId: payment.id, amountMinor: amount, reason: input.note } });
        // Keep the original receipt recognizable and let the linked refund carry the adjustment.
        await tx.order.update({ where: { id: order.id }, data: { updatedAt: new Date() } });
        result = "Refund recorded";
      }
      await tx.auditLog.create({ data: {
        propertyId, userId: manager.id, module: "Staff Orders", action: "REVIEW_ORDER_EDIT", status: "Success",
        entityType: "Order", entityId: order.id, description: `${result}: ${order.reference}`, before: pending.correction.before,
        after: { requestId: event.id, outcome: result, note: input.note, proposed: pending.correction.after,
          ...(refundReference ? { refundReference, receipt: input.receipt, amountMinor: input.amountMinor } : {}) },
      } });
      await tx.auditLog.update({ where: { id: event.id }, data: { status: result } });
      await emitOperationalEvents(tx, operationalAudience(propertyId, "Order", order.id, "ORDER_CORRECTION_REVIEWED", 0,
        { staffBroadcast: true }));
      return result;
    }, { isolationLevel: "Serializable" });
    return Response.json({ outcome }, { headers });
  } catch (failure) {
    const reason = failure instanceof Error ? failure.message : "";
    if (reason.includes("production order item snapshot is immutable")) {
      return Response.json({ error: "Approval was not saved. The production database needs the food cancellation update." },
        { status: 409, headers });
    }
    const messages = ["This request is no longer pending.","Manager verification changed. Verify again.", "A different manager must review a pending correction.",
      "This correction has already been reviewed.", "Order unavailable.", "Menu price changed. Ask staff to submit a fresh correction.",
      "The order changed. Refresh and review it before saving.", "The order changed or the refund exceeds the requested reduction or available receipt balance."];
    return Response.json({ error: messages.includes(reason) ? reason : "The correction could not be saved. Refresh and try again." },
      { status: authorizationStatus(failure) ?? 409, headers });
  }
}
