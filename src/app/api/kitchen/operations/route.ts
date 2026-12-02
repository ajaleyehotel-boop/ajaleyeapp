import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { detectOperationalDiscrepancies } from "@/lib/discrepancy-detector";
import { getKitchenContext } from "@/lib/kitchen-access";
import { verifyKitchenVerification } from "@/lib/kitchen-verification";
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
  verificationToken: z.string().min(20),
  deviceId: z.string().trim().min(1).max(80),
  action: z.enum(["ACCEPT", "PREPARE", "PRODUCTION", "ISSUE", "READY", "COLLECT", "KITCHEN_ONLY"]),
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
  if (input.action === "PRODUCTION") {
    required(input.itemId, "itemId");
    for (const field of ["received", "prepared", "rejected", "extras", "remakes", "waste"] as const) required(input[field], field);
  }
  if (input.action === "ISSUE") {
    required(input.itemId, "itemId");
    required(input.issued, "issued");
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
  })).digest("hex");
}

function safeError(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  return ({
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
  } as Record<string, string>)[code] ?? "The Kitchen action could not be saved. Refresh the board and try again.";
}

export async function POST(request: Request) {
  const context = await getKitchenContext();
  if (!context) return NextResponse.json({ error: "Sign in at the Kitchen Station first." }, { status: 403, headers });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the Kitchen action details." }, { status: 400, headers });
  const input = parsed.data;

  let proof;
  try {
    proof = await verifyKitchenVerification(input.verificationToken, {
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
      const employee = await transaction.user.findFirst({
        where: {
          id: proof.employeeId,
          propertyId: context.station.propertyId,
          active: true,
          role: { in: ["STAFF", "MANAGER"] },
          transactionPinVersion: proof.pinVersion,
          OR: [{ permissions: { has: "kitchen.record_production" } }, { permissions: { has: "*" } }],
          NOT: { permissions: { hasSome: ["pos.login", "kitchen.station"] } },
          outlets: { some: { outletId: context.outlet.id, outlet: { propertyId: context.station.propertyId } } },
        },
        select: { id: true, name: true, staffId: true },
      });
      if (!employee) throw new Error("KITCHEN_VERIFICATION_REPLAY");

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
        return { ok: true, duplicate: true };
      }
      if (await transaction.auditLog.findFirst({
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
        verificationId: proof.verificationId,
        stationAccountId: context.station.id,
        stationId: context.station.staffId,
        deviceId: input.deviceId,
        employeeId: employee.id,
        employeeStaffId: employee.staffId,
      };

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
          items: { some: { destination: "KITCHEN" } },
        },
        select: {
          id: true,
          reference: true,
          staffId: true,
          status: true,
          items: { select: { id: true, destination: true } },
        },
      });
      if (!order || ["COMPLETED", "CANCELLED", "VOIDED"].includes(order.status)) throw new Error("PRODUCTION_TICKET_NOT_FOUND");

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
          reasonRecorded: Boolean(input.text),
          originalOrderingEmployeeId: order.staffId,
          ...attribution,
        },
      } });
      return { ok: true, duplicate: false };
    }, { isolationLevel: "Serializable" });

    if (!result.duplicate && ["PRODUCTION", "ISSUE", "READY", "COLLECT", "KITCHEN_ONLY"].includes(input.action)) {
      await detectOperationalDiscrepancies(context.station.propertyId).catch(() => undefined);
    }
    return NextResponse.json(result, { headers });
  } catch (error) {
    const verificationError = error instanceof Error && error.message === "KITCHEN_VERIFICATION_REPLAY";
    return NextResponse.json({ error: safeError(error) }, { status: verificationError ? 403 : 400, headers });
  }
}
