import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { detectOperationalDiscrepancies } from "@/lib/discrepancy-detector";
import { getKitchenContext } from "@/lib/kitchen-access";
import { verifyKitchenVerification } from "@/lib/kitchen-verification";
import { orderBalance } from "@/lib/accounting";
import { emitOperationalEvent } from "@/lib/operational-events";
import { pendingOrderCancellations } from "@/lib/pending-order-cancellations";
import { cancellationNeedsVerification, cancellationReasonRequired, recordOrderCancellation } from "@/lib/order-cancellation";
import { prisma } from "@/lib/prisma";
import {
  recordItemIssue,
  recordItemProduction,
  recordKitchenOnlyProduction,
  transitionProductionTicket,
} from "@/lib/production-service";

const count = z.number().int().min(0).max(9999);
const schema = z.object({
  eventId: z.string().uuid(),
  verificationToken: z.string().min(20).optional(),
  deviceId: z.string().trim().min(1).max(80),
  action: z.enum(["ACCEPT", "PREPARE", "PRODUCTION", "ISSUE", "READY", "COLLECT", "KITCHEN_ONLY", "ROOM_CASH_PAYMENT", "ROOM_DEBT", "CANCEL"]),
  orderId: z.string().trim().min(1).optional(),
  itemId: z.string().trim().min(1).optional(),
  productId: z.string().trim().min(1).optional(),
  text: z.string().trim().max(500).optional(),
  received: count.optional(),
  prepared: count.optional(),
  rejected: count.optional(),
  extras: count.optional(),
  remakes: count.optional(),
  waste: count.optional(),
  issued: count.optional(),
  amountMinor: z.number().int().min(1).max(10_000_000_000).optional(),
  promisedDate: z.iso.date().optional(), // Retained in hashes for retries from older clients.
  phone: z.string().trim().max(30).optional(),
  quantities: z.array(z.object({ itemId: z.string().trim().min(1), quantity: count })).max(50).optional(),
}).superRefine((input, context) => {
  const required = (value: unknown, path: string) => {
    if (value === undefined) context.addIssue({ code: "custom", path: [path], message: `${path} is required` });
  };
  if (input.action === "KITCHEN_ONLY") {
    required(input.productId, "productId");
    if (!input.prepared) context.addIssue({ code: "custom", path: ["prepared"], message: "prepared must be positive" });
    if (!input.text || input.text.length < 5) context.addIssue({ code: "custom", path: ["text"], message: "a reason is required" });
    return;
  }
  required(input.orderId, "orderId");
  if (input.action === "ROOM_CASH_PAYMENT") required(input.amountMinor, "amountMinor");
  if (input.action === "PRODUCTION") {
    required(input.itemId, "itemId");
    for (const field of ["received", "prepared", "rejected", "extras", "remakes", "waste"] as const) required(input[field], field);
  }
  if (input.action === "ISSUE") {
    required(input.itemId, "itemId");
    required(input.issued, "issued");
  }
  if (input.quantities && (!["READY", "COLLECT"].includes(input.action) || new Set(input.quantities.map(item => item.itemId)).size !== input.quantities.length)) {
    context.addIssue({ code: "custom", path: ["quantities"], message: "Provide one quantity per item." });
  }
});
const headers = { "Cache-Control": "private, no-store" };

function operationHash(input: z.infer<typeof schema>) {
  return createHash("sha256").update(JSON.stringify({
    action: input.action,
    orderId: input.orderId ?? null,
    itemId: input.itemId ?? null,
    productId: input.productId ?? null,
    text: input.text ?? null,
    received: input.received ?? null,
    prepared: input.prepared ?? null,
    rejected: input.rejected ?? null,
    extras: input.extras ?? null,
    remakes: input.remakes ?? null,
    waste: input.waste ?? null,
    issued: input.issued ?? null,
    ...(input.amountMinor === undefined ? {} : { amountMinor: input.amountMinor }),
    ...(input.action === "ROOM_DEBT" ? { promisedDate: input.promisedDate, phone: input.phone } : {}),
    ...(input.quantities ? { quantities: input.quantities } : {}),
  })).digest("hex");
}

function safeError(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  return ({
    ROOM_CASH_UNAVAILABLE: "Cash can only be recorded for issued food orders for a checked-in guest.",
    ROOM_CASH_BALANCE_CHANGED: "The amount exceeds the current balance. Refresh the order before trying again.",
    ROOM_CANCELLATION_REVIEW: "Payment is on hold while cancellation is under review.",
    ROOM_DEBT_NO_BALANCE: "This order has no outstanding balance.",
    ROOM_DEBT_EXISTS: "This order is already in Debtors.",
    ROOM_DEBT_PHONE: "Enter a valid phone number for the guest.",
    WRONG_PRODUCTION_DEPARTMENT: "Select a valid Kitchen item.",
    PRODUCTION_REASON_REQUIRED: "Enter a reason for rejection, extra portions, remakes or waste.",
    PRODUCTION_TICKET_NOT_FOUND: "The Kitchen ticket is unavailable.",
    INVALID_PRODUCTION_TRANSITION: "This Kitchen ticket has already moved to another stage.",
    PRODUCTION_QUANTITIES_INCOMPLETE: "Record the full prepared quantity before marking the ticket ready.",
    PRODUCTION_TICKET_CHANGED: "The ticket changed on another device. Refresh and try again.",
    CONFIGURED_FOOD_REQUIRED: "Select a configured food item.",
    ISSUE_QUANTITY_REQUIRED: "Record the actual issued quantity for every item.",
    ISSUE_REASON_REQUIRED: "Enter a reason for a zero or exceptional issued quantity.",
    INVALID_ISSUED_QUANTITY: "Record a valid actual issued quantity.",
    ISSUE_REQUIRES_READY_TICKET: "Mark the Kitchen ticket ready before recording what was issued.",
    ISSUED_QUANTITIES_INCOMPLETE: "Record the actual issued quantity for every item before collection.",
    ISSUED_QUANTITY_REASON_REQUIRED: "Explain the difference between the server order and the Kitchen-issued quantity.",
    IDEMPOTENCY_KEY_REUSED: "This saved action identifier was already used for different details.",
    KITCHEN_VERIFICATION_REPLAY: "Verify your Staff ID and PIN again for this action.",
    KITCHEN_ACCEPTANCE_REQUIRED: "This action requires a ticket accepted at this Kitchen Station by an active Kitchen employee.",
    "Order unavailable": "This order is unavailable at the Kitchen Station.",
    "Order is closed": "This order has already been closed.",
    "Choose a food item on this order.": "Choose a food item on this order.",
    [cancellationNeedsVerification]: cancellationNeedsVerification,
  } as Record<string, string>)[code] ?? "The Kitchen action could not be saved. Refresh the board and try again.";
}

export async function POST(request: Request) {
  let context;
  try { context = await getKitchenContext(); }
  catch {
    return NextResponse.json({ error: "The Kitchen Station couldn’t verify its session. Try again in a moment." }, { status: 503, headers });
  }
  if (!context) return NextResponse.json({ error: "Sign in at the Kitchen Station first." }, { status: 403, headers });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the Kitchen action details." }, { status: 400, headers });
  const input = parsed.data;

  const requiresPin = ["ACCEPT", "ISSUE", "COLLECT", "KITCHEN_ONLY", "ROOM_CASH_PAYMENT", "ROOM_DEBT"].includes(input.action);
  let proof: Awaited<ReturnType<typeof verifyKitchenVerification>> | undefined;
  try {
    if (requiresPin && !input.verificationToken) throw new Error("KITCHEN_VERIFICATION_REQUIRED");
    if (input.verificationToken) proof = await verifyKitchenVerification(input.verificationToken, {
      stationAccountId: context.station.id,
      propertyId: context.station.propertyId,
      deviceId: input.deviceId,
    });
  } catch {
    return NextResponse.json({ error: "Verify your Staff ID and PIN again for this Kitchen action." }, { status: 403, headers });
  }

  const digest = operationHash(input);
  try {
    const result = await prisma.$transaction(async transaction => {
      if (input.action === "CANCEL" && !proof) {
        return recordOrderCancellation(transaction, {
          orderId: input.orderId!, propertyId: context.station.propertyId, userId: context.station.id,
          eventId: input.eventId, reason: input.text, operationHash: digest,
          attribution: { stationAccountId: context.station.id, stationId: context.station.staffId, deviceId: input.deviceId },
          verified: false, kitchen: true, itemId: input.itemId,
        });
      }
      const acceptance = proof ? null : await transaction.productionEvent.findFirst({
        where: { propertyId: context.station.propertyId, department: "KITCHEN", type: "ACCEPTED", orderId: input.orderId!, stationAccountId: context.station.id },
        orderBy: { occurredAt: "desc" },
        select: { id: true, employeeId: true },
      });
      const employeeId = proof?.employeeId ?? acceptance?.employeeId;
      if (!employeeId) throw new Error("KITCHEN_ACCEPTANCE_REQUIRED");
      const employee = await transaction.user.findFirst({
        where: {
          id: employeeId,
          propertyId: context.station.propertyId,
          active: true,
          role: { in: ["STAFF", "MANAGER"] },
          ...(proof ? { transactionPinVersion: proof.pinVersion } : {}),
          OR: [{ permissions: { has: "kitchen.record_production" } }, { permissions: { has: "*" } }],
          NOT: { permissions: { hasSome: ["pos.login", "kitchen.station"] } },
          outlets: { some: { outletId: context.outlet.id, outlet: { propertyId: context.station.propertyId } } },
        },
        select: { id: true, name: true, staffId: true },
      });
      if (!employee) throw new Error(proof ? "KITCHEN_VERIFICATION_REPLAY" : "KITCHEN_ACCEPTANCE_REQUIRED");

      const previous = await transaction.auditLog.findUnique({ where: { id: input.eventId } });
      if (previous) {
        const after = previous.after as Record<string, unknown> | null;
        if (
          previous.userId !== employee.id ||
          after?.operationHash !== digest ||
          after?.stationAccountId !== context.station.id ||
          after?.deviceId !== input.deviceId
        ) {
          throw new Error("IDEMPOTENCY_KEY_REUSED");
        }
        return { ok: true, duplicate: true, ...(input.action === "CANCEL" ? { cancelled: previous.action === "CANCEL_ORDER", itemCancelled: previous.action === "CANCEL_FOOD_ITEM", ...(previous.action === "REQUEST_ORDER_EDIT" ? { correctionId: previous.id } : {}) } : {}) };
      }
      if (proof && await transaction.auditLog.findFirst({
        where: {
          propertyId: context.station.propertyId,
          after: { path: ["verificationId"], equals: proof.verificationId },
        },
      })) throw new Error("KITCHEN_VERIFICATION_REPLAY");

      const actor = {
        id: employee.id,
        propertyId: context.station.propertyId,
        shiftId: null,
        stationAccountId: context.station.id,
        deviceId: input.deviceId,
      };
      const attribution = {
        ...(proof ? { verificationId: proof.verificationId } : { acceptanceEventId: acceptance!.id }),
        stationAccountId: context.station.id,
        stationId: context.station.staffId,
        deviceId: input.deviceId,
        employeeId: employee.id,
        employeeStaffId: employee.staffId,
      };

      if (input.action === "CANCEL") return recordOrderCancellation(transaction, {
        orderId: input.orderId!, propertyId: actor.propertyId, userId: employee.id,
        eventId: input.eventId, reason: input.text, operationHash: digest, attribution, verified: true, kitchen: true, itemId: input.itemId,
      });

      if (input.action === "ROOM_CASH_PAYMENT" || input.action === "ROOM_DEBT") {
        const order = await transaction.order.findFirst({
          where: {
            id: input.orderId, outlet: { propertyId: actor.propertyId },
            serviceType: "ROOM_SERVICE", reservation: { status: "CHECKED_IN", actualCheckOutAt: null },
            status: { notIn: ["DRAFT", "CANCELLED", "VOIDED"] },
            productionTickets: { some: { department: "KITCHEN", status: "COLLECTED", propertyId: actor.propertyId } },
          },
          include: {
            payments: { include: { refunds: true } }, refunds: true, debt: { select: { orderId: true } },
            reservation: { select: { guest: { select: { name: true, phone: true, email: true } } } },
          },
        });
        if (!order) throw new Error("ROOM_CASH_UNAVAILABLE");
        const balance = orderBalance(order);
        if (await transaction.auditLog.findFirst({
          where: { ...pendingOrderCancellations, propertyId: actor.propertyId, entityId: order.id },
          select: { id: true },
        })) throw new Error("ROOM_CANCELLATION_REVIEW");
        if (input.action === "ROOM_DEBT") {
          if (balance <= 0n) throw new Error("ROOM_DEBT_NO_BALANCE");
          if (order.debt) throw new Error("ROOM_DEBT_EXISTS");
          const guest = order.reservation!.guest;
          const phone = input.phone || guest.phone;
          if (!phone || !/^[+0-9()\s-]+$/.test(phone) || phone.replace(/\D/g, "").length < 7) {
            throw new Error("ROOM_DEBT_PHONE");
          }
          await transaction.orderDebt.create({ data: {
            orderId: order.id, customerName: guest.name, phone, email: guest.email,
          } });
          await transaction.auditLog.create({ data: {
            id: input.eventId, propertyId: actor.propertyId, userId: employee.id, module: "Kitchen Station",
            action: "ROOM_DEBT", status: "Success", entityType: "Order", entityId: order.id,
            description: `Recorded outstanding room-service debt for ${order.reference}`,
            after: { operationHash: digest, amountMinor: Number(balance), ...attribution },
          } });
          return { ok: true };
        }
        const amount = BigInt(input.amountMinor!);
        if (amount > balance) throw new Error("ROOM_CASH_BALANCE_CHANGED");
        const payment = await transaction.payment.create({ data: {
          reference: `RCP-${randomUUID()}`, idempotencyKey: input.eventId, orderId: order.id,
          outletId: order.outletId, staffId: employee.id, method: "CASH", status: "RECORDED", amountMinor: amount,
        } });
        if (amount === balance && order.status !== "COMPLETED" && await transaction.auditLog.findFirst({
          where: { propertyId: actor.propertyId, entityType: "Order", entityId: order.id, action: "MARK_SERVED" },
          select: { id: true },
        })) {
          await transaction.order.update({ where: { id: order.id }, data: { status: "COMPLETED", completedAt: new Date() } });
        }
        await transaction.auditLog.create({ data: {
          id: input.eventId, propertyId: actor.propertyId, userId: employee.id, module: "Kitchen Station",
          action: "ROOM_CASH_PAYMENT", status: "Success", entityType: "Order", entityId: order.id,
          description: `Collected room-service cash for ${order.reference}`,
          after: { operationHash: digest, paymentReference: payment.reference, amountMinor: Number(amount), ...attribution },
        } });
        return { ok: true, paymentReference: payment.reference };
      }

      if (input.action === "KITCHEN_ONLY") {
        const production = await recordKitchenOnlyProduction(transaction, actor, {
          operationId: input.eventId,
          productId: input.productId!,
          quantity: input.prepared!,
          reason: input.text!,
        });
        await transaction.auditLog.create({ data: {
          id: input.eventId,
          propertyId: context.station.propertyId,
          userId: employee.id,
          module: "Kitchen Station",
          action: "KITCHEN_ONLY_PRODUCTION",
          status: "Pending Review",
          entityType: "ProductionTicket",
          entityId: production.ticketId,
          description: "Kitchen-only production was recorded for management review.",
          after: { operationHash: digest, productId: input.productId!, quantity: input.prepared!, productionEventId: production.eventId, ...attribution },
        } });
        await transaction.notification.create({ data: {
          propertyId: context.station.propertyId,
          type: "APPROVAL",
          title: "Kitchen-only production requires review",
          body: "A Kitchen-only production record requires management review.",
          entityType: "KitchenProduction",
          entityId: input.eventId,
        } });
        return { ok: true, duplicate: false };
      }

      const order = await transaction.order.findFirst({
        where: {
          id: input.orderId,
          outlet: { propertyId: context.station.propertyId },
          items: { some: { destination: "KITCHEN", quantity: { gt: 0 } } },
        },
        select: {
          id: true,
          reference: true,
          staffId: true,
          status: true,
          items: { where: { quantity: { gt: 0 } }, select: { id: true, destination: true } },
        },
      });
      if (!order || ["DRAFT", "CANCELLED", "VOIDED"].includes(order.status)) throw new Error("PRODUCTION_TICKET_NOT_FOUND");

      let auditAction = "KITCHEN_STAGE";
      let description: string = input.action;
      if (input.action === "PRODUCTION") {
        const item = order.items.find(row => row.id === input.itemId && row.destination === "KITCHEN");
        if (!item || [input.received, input.prepared, input.rejected, input.extras, input.remakes, input.waste].some(value => value === undefined)) {
          throw new Error("WRONG_PRODUCTION_DEPARTMENT");
        }
        await recordItemProduction(transaction, actor, {
          operationId: input.eventId,
          orderId: order.id,
          itemId: item.id,
          department: "KITCHEN",
          values: {
            received: input.received!,
            prepared: input.prepared!,
            rejected: input.rejected!,
            extra: input.extras!,
            remake: input.remakes!,
            waste: input.waste!,
          },
          reason: input.text,
        });
        auditAction = "RECORD_PRODUCTION";
        description = `Kitchen production recorded for ${order.reference}`;
      } else if (input.action === "ISSUE") {
        const item = order.items.find(row => row.id === input.itemId && row.destination === "KITCHEN");
        if (!item || input.issued === undefined) throw new Error("ISSUE_QUANTITY_REQUIRED");
        await recordItemIssue(transaction, actor, {
          operationId: input.eventId,
          orderId: order.id,
          itemId: item.id,
          department: "KITCHEN",
          quantity: input.issued,
          reason: input.text,
        });
        auditAction = "RECORD_KITCHEN_ISSUE";
        description = `Kitchen issue quantity recorded for ${order.reference}`;
      } else {
        for (const entry of input.quantities ?? []) {
          if (!order.items.some(item => item.id === entry.itemId && item.destination === "KITCHEN")) throw new Error("WRONG_PRODUCTION_DEPARTMENT");
          const base = { operationId: input.eventId, orderId: order.id, itemId: entry.itemId, department: "KITCHEN" as const, reason: input.text };
          if (input.action === "COLLECT") {
            const earlierIssue = await transaction.productionEvent.findFirst({
              where: { propertyId: context.station.propertyId, orderId: order.id, orderItemId: entry.itemId, department: "KITCHEN", type: "ISSUED" },
              select: { id: true },
            });
            if (earlierIssue) throw new Error("PRODUCTION_TICKET_CHANGED");
            await recordItemIssue(transaction, actor, { ...base, quantity: entry.quantity });
          } else if (entry.quantity > 0) {
            await recordItemProduction(transaction, actor, { ...base, values: { received: 0, prepared: entry.quantity, rejected: 0, extra: 0, remake: 0, waste: 0 } });
          }
        }
        const next = input.action === "ACCEPT"
          ? "ACCEPTED"
          : input.action === "PREPARE"
            ? "PREPARING"
            : input.action === "COLLECT"
              ? "COLLECTED"
              : "READY";
        await transitionProductionTicket(transaction, actor, {
          operationId: input.eventId,
          orderId: order.id,
          department: "KITCHEN",
          next: next as "ACCEPTED" | "PREPARING" | "READY" | "COLLECTED",
          reason: input.text,
        });
        if (input.action === "ACCEPT") await emitOperationalEvent(transaction, {
          propertyId: actor.propertyId, audience: "STAFF", entityType: "Order", entityId: order.id,
          eventType: "KITCHEN_ORDER_ACCEPTED", recordVersion: 0, targetDepartment: "KITCHEN",
        });
        description = next;
      }

      await transaction.auditLog.create({ data: {
        id: input.eventId,
        propertyId: context.station.propertyId,
        userId: employee.id,
        module: "Kitchen Station",
        action: auditAction,
        status: "Success",
        entityType: "Order",
        entityId: order.id,
        description,
        after: {
          operationHash: digest,
          action: input.action,
          itemId: input.itemId ?? null,
          received: input.received ?? null,
          prepared: input.prepared ?? null,
          rejected: input.rejected ?? null,
          extras: input.extras ?? null,
          remakes: input.remakes ?? null,
          waste: input.waste ?? null,
          issued: input.issued ?? null,
          ...(input.quantities ? { quantities: input.quantities } : {}),
          reasonRecorded: Boolean(input.text),
          originalOrderingEmployeeId: order.staffId,
          ...attribution,
        },
      } });
      return { ok: true, duplicate: false };
    }, { isolationLevel: "Serializable" });

    if (!("duplicate" in result && result.duplicate) && ["PRODUCTION", "ISSUE", "READY", "COLLECT", "KITCHEN_ONLY"].includes(input.action)) {
      await detectOperationalDiscrepancies(context.station.propertyId).catch(() => undefined);
    }
    return NextResponse.json(result, { headers });
  } catch (error) {
    if (error instanceof Error && error.message === cancellationReasonRequired) {
      return NextResponse.json({ error: cancellationReasonRequired, reasonRequired: true }, { status: 400, headers });
    }
    if (error instanceof Error && error.message === cancellationNeedsVerification) {
      return NextResponse.json({ error: cancellationNeedsVerification, verificationRequired: true }, { status: 403, headers });
    }
    const verificationError = error instanceof Error && ["KITCHEN_VERIFICATION_REPLAY", "KITCHEN_ACCEPTANCE_REQUIRED"].includes(error.message);
    return NextResponse.json({ error: safeError(error) }, { status: verificationError ? 403 : 400, headers });
  }
}
