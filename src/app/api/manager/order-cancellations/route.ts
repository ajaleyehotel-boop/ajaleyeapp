import { z } from "zod";
import { authorizationStatus, requireCashHandoverManager } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";
import { passwordForRole } from "@/lib/account-password-policy";
import { verifyAccountPasswordAttempt } from "@/lib/account-password-attempt";
import { emitOperationalEvents, operationalAudience } from "@/lib/operational-events";
import { cancellationOrderInclude, orderCancellationState } from "@/lib/order-cancellation";

const headers = { "Cache-Control": "private, no-store" };
const decisionSchema = z.object({
  id: z.string().min(1).max(80),
  decision: z.enum(["APPROVE", "REJECT"]),
  note: z.string().trim().min(5).max(500),
  pin: passwordForRole("MANAGER"),
});
const pending = { action: "REQUEST_CANCELLATION", entityType: "Order", status: "Pending" };

export async function GET(request: Request) {
  try {
    const manager = await requireCashHandoverManager();
    const orderId = new URL(request.url).searchParams.get("orderId");
    if (!orderId) return Response.json({ error: "Select an order." }, { status: 400, headers });
    const rows = await prisma.auditLog.findMany({
      where: {
        propertyId: manager.propertyId, entityId: orderId, entityType: "Order", status: "Pending",
        OR: [
          { action: "REQUEST_CANCELLATION" },
          { action: "REQUEST_ORDER_EDIT", after: { path: ["correction", "change", "quantity"], equals: 0 } },
        ],
      },
      select: { id: true, action: true, after: true, description: true, user: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    });
    return Response.json({ requests: rows.map(row => {
      const details = row.after as { reason?: string; correction?: { before?: { item?: string | null; quantity?: number } } } | null;
      const item = details?.correction?.before;
      return {
        id: row.id, reason: details?.reason ?? row.description, staff: row.user?.name,
        kind: row.action === "REQUEST_ORDER_EDIT" ? "item" : "order",
        ...(item?.item ? { item: `${item.quantity} × ${item.item}` } : {}),
      };
    }) }, { headers });
  } catch (error) {
    return Response.json({ error: "Could not load cancellation requests." }, { status: authorizationStatus(error) ?? 500, headers });
  }
}

export async function POST(request: Request) {
  try {
    const manager = await requireCashHandoverManager();
    const parsed = decisionSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "Enter a decision, reason and manager PIN." }, { status: 400, headers });
    const { id, decision, note, pin } = parsed.data;
    const proof = await verifyAccountPasswordAttempt(manager.id, pin, 6, { recordLogin: false });
    if (proof.status !== "VALID") return Response.json({ error: "Manager PIN verification failed." }, { status: proof.status === "LOCKED" ? 429 : 403, headers });
    const propertyId = manager.propertyId;
    const approved = decision === "APPROVE";
    const outcome = await prisma.$transaction(async tx => {
      const account = await tx.user.findFirst({
        where: { id: manager.id, propertyId, active: true, role: "MANAGER", passwordVersion: proof.passwordVersion },
        select: { id: true },
      });
      if (!account) throw new Error("Manager verification changed. Verify again.");
      const saved = await tx.auditLog.findFirst({ where: { ...pending, propertyId, id } });
      if (!saved?.entityId) throw new Error("This cancellation request is no longer pending.");
      const order = await tx.order.findFirst({
        where: { id: saved.entityId, outlet: { propertyId }, serviceType: { notIn: ["LODGING", "CAR_WASH"] } },
        include: cancellationOrderInclude,
      });
      if (!order) throw new Error("Order unavailable.");
      if (approved) {
        if (!(await orderCancellationState(tx, order, propertyId)).canApprove) {
          throw new Error("This order has payment or service history, or is already closed. Use the correction workflow for adjustments.");
        }
        await tx.order.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
        await tx.auditLog.updateMany({
          where: { propertyId, entityType: "Order", entityId: order.id, action: "REQUEST_ORDER_EDIT", status: "Pending",
            after: { path: ["correction", "change", "quantity"], equals: 0 } },
          data: { status: "Closed by order cancellation" },
        });
      }
      const status = approved ? "Approved" : "Rejected";
      const changed = await tx.auditLog.updateMany({
        where: { ...pending, propertyId, ...(approved ? { entityId: order.id } : { id }) },
        data: { status },
      });
      if (!changed.count) throw new Error("This cancellation request is no longer pending.");
      await tx.auditLog.create({ data: {
        propertyId, userId: manager.id, module: "Staff Orders", action: "REVIEW_CANCELLATION",
        status: "Success", entityType: "Order", entityId: order.id,
        description: `${status} cancellation of ${order.reference}`,
        after: { requestId: id, decision, note },
      } });
      await emitOperationalEvents(tx, operationalAudience(
        propertyId, "Order", order.id, "ORDER_CANCELLATION_REVIEWED", 0, { staffBroadcast: true },
      ));
      return approved ? "Order cancelled." : "Cancellation request rejected.";
    }, { isolationLevel: "Serializable" });
    return Response.json({ outcome }, { headers });
  } catch (error) {
    const supported = [
      "Manager verification changed. Verify again.", "This cancellation request is no longer pending.",
      "Order unavailable.", "This order has payment or service history, or is already closed. Use the correction workflow for adjustments.",
    ];
    const message = error instanceof Error ? error.message : "";
    const status = authorizationStatus(error);
    return Response.json({ error: supported.includes(message) ? message : "Could not save the cancellation decision. Refresh and try again." },
      { status: status ?? (supported.includes(message) ? 409 : 500), headers });
  }
}
