import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { assertProductionTransition, itemReady, productionTotals, type ProductionDepartment, type ProductionStage } from "@/lib/production-policy";

export type ProductionActor = {
  id: string;
  propertyId: string;
  shiftId?: string | null;
  stationAccountId?: string | null;
  deviceId?: string | null;
};

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const quantityTypes = ["RECEIVED", "PREPARED", "REJECTED", "EXTRA", "REMAKE", "WASTE"] as const;

function provenance(actor: ProductionActor) {
  const hasShift = Boolean(actor.shiftId);
  const hasStation = Boolean(actor.stationAccountId);
  if (hasShift === hasStation) throw Error("PRODUCTION_PROVENANCE_REQUIRED");
  if (hasStation && !actor.deviceId?.trim()) throw Error("PRODUCTION_DEVICE_REQUIRED");
  return {
    shiftId: actor.shiftId ?? null,
    stationAccountId: actor.stationAccountId ?? null,
    deviceId: hasStation ? actor.deviceId!.trim() : null,
  };
}

export async function recordItemProduction(
  tx: Prisma.TransactionClient,
  actor: ProductionActor,
  input: {
    operationId: string;
    orderId: string;
    itemId: string;
    department: ProductionDepartment;
    values: { received: number; prepared: number; rejected: number; extra: number; remake: number; waste: number };
    reason?: string;
  },
) {
  const ticket = await tx.productionTicket.findFirst({
    where: { orderId: input.orderId, propertyId: actor.propertyId, department: input.department },
    include: { order: { select: { staffId: true, items: { where: { id: input.itemId, quantity: { gt: 0 } }, select: { id: true, productId: true, quantity: true, destination: true } } } } },
  });
  const item = ticket?.order?.items[0];
  if (!ticket || !item || item.destination !== input.department) throw Error("WRONG_PRODUCTION_DEPARTMENT");
  const exceptional = input.values.rejected + input.values.extra + input.values.remake + input.values.waste > 0;
  if (exceptional && (!input.reason || input.reason.trim().length < 5)) throw Error("PRODUCTION_REASON_REQUIRED");
  const source = provenance(actor);
  const rows = quantityTypes.flatMap(type => {
    const key = type.toLowerCase() as keyof typeof input.values;
    const quantity = input.values[key];
    return quantity > 0 ? [{
      propertyId: actor.propertyId,
      ticketId: ticket.id,
      orderId: input.orderId,
      orderItemId: item.id,
      productId: item.productId,
      department: input.department,
      type,
      quantity,
      employeeId: actor.id,
      ...source,
      reason: input.reason?.trim() || null,
      idempotencyKey: `${input.operationId}:${type}:${item.id}`,
      payloadHash: hash({ type, quantity, reason: input.reason?.trim() || null }),
      reviewStatus: exceptional ? "PENDING_REVIEW" : "NOT_REQUIRED",
    }] : [];
  });
  for (const data of rows) await tx.productionEvent.create({ data });
  return { ticketId: ticket.id, originalOrderingEmployeeId: ticket.order!.staffId, eventCount: rows.length };
}

export async function recordItemIssue(
  tx: Prisma.TransactionClient,
  actor: ProductionActor,
  input: { operationId: string; orderId: string; itemId: string; department: ProductionDepartment; quantity: number; reason?: string },
) {
  if (input.department !== "KITCHEN") throw Error("STATION_PRODUCTION_KITCHEN_ONLY");
  if (!Number.isSafeInteger(input.quantity) || input.quantity < 0 || input.quantity > 9999) throw Error("INVALID_ISSUED_QUANTITY");
  const ticket = await tx.productionTicket.findFirst({
    where: { orderId: input.orderId, propertyId: actor.propertyId, department: input.department },
    include: { order: { select: { staffId: true, items: { where: { id: input.itemId, quantity: { gt: 0 } }, select: { id: true, productId: true, quantity: true, destination: true, productionEvents: { select: { type: true, quantity: true } } } } } } },
  });
  const item = ticket?.order?.items[0];
  if (!ticket || !item || item.destination !== input.department) throw Error("WRONG_PRODUCTION_DEPARTMENT");
  if (ticket.status !== "READY") throw Error("ISSUE_REQUIRES_READY_TICKET");
  const priorIssued = productionTotals(item.productionEvents).issued;
  const nextIssued = priorIssued + input.quantity;
  const reason = input.reason?.trim() || "";
  if (input.quantity === 0 && reason.length < 5) throw Error("ISSUED_QUANTITY_REASON_REQUIRED");
  const source = provenance(actor);
  const event = await tx.productionEvent.create({
    data: {
      propertyId: actor.propertyId,
      ticketId: ticket.id,
      orderId: input.orderId,
      orderItemId: item.id,
      productId: item.productId,
      department: input.department,
      type: "ISSUED",
      quantity: input.quantity,
      employeeId: actor.id,
      ...source,
      reason: reason || null,
      idempotencyKey: `${input.operationId}:ISSUED:${item.id}`,
      payloadHash: hash({ quantity: input.quantity, reason: reason || null }),
      reviewStatus: "NOT_REQUIRED",
    },
    select: { id: true },
  });
  return { ticketId: ticket.id, eventId: event.id, originalOrderingEmployeeId: ticket.order!.staffId, issuedTotal: nextIssued };
}

export async function transitionProductionTicket(
  tx: Prisma.TransactionClient,
  actor: ProductionActor,
  input: { operationId: string; orderId: string; department: ProductionDepartment; next: Exclude<ProductionStage, "NEW">; reason?: string },
) {
  const ticket = await tx.productionTicket.findFirst({
    where: { orderId: input.orderId, propertyId: actor.propertyId, department: input.department },
    include: { order: { select: { items: { where: { destination: input.department, quantity: { gt: 0 } }, select: { id: true, quantity: true, productionEvents: { select: { type: true, quantity: true } } } } } } },
  });
  if (!ticket) throw Error("PRODUCTION_TICKET_NOT_FOUND");
  assertProductionTransition(ticket.status as ProductionStage, input.next);
  const source = provenance(actor);
  if (input.next === "READY" && !ticket.order!.items.every(item => itemReady(Number(item.quantity), item.productionEvents))) throw Error("PRODUCTION_QUANTITIES_INCOMPLETE");
  let issuedMismatch = false;
  if (input.next === "COLLECTED" && input.department === "KITCHEN") {
    const totals = ticket.order!.items.map(item => ({ ordered: Number(item.quantity), ...productionTotals(item.productionEvents) }));
    if (!totals.every(item => item.issueRecorded)) throw Error("ISSUED_QUANTITIES_INCOMPLETE");
    issuedMismatch = totals.some(item => item.issued !== item.ordered);
    if (issuedMismatch && (!input.reason || input.reason.trim().length < 5)) throw Error("ISSUED_QUANTITY_REASON_REQUIRED");
  }
  const claimed = await tx.productionTicket.updateMany({ where: { id: ticket.id, version: ticket.version, status: ticket.status }, data: { status: input.next, version: { increment: 1 } } });
  if (claimed.count !== 1) throw Error("PRODUCTION_TICKET_CHANGED");
  await tx.productionEvent.create({ data: {
    propertyId: actor.propertyId,
    ticketId: ticket.id,
    orderId: input.orderId,
    department: input.department,
    type: input.next,
    employeeId: actor.id,
    ...source,
    reason: input.reason?.trim() || null,
    idempotencyKey: `${input.operationId}:STAGE`,
    payloadHash: hash({ next: input.next, reason: input.reason?.trim() || null }),
    reviewStatus: issuedMismatch ? "PENDING_REVIEW" : "NOT_REQUIRED",
  } });
  return { ticketId: ticket.id, status: input.next };
}

export async function recordKitchenOnlyProduction(
  tx: Prisma.TransactionClient,
  actor: ProductionActor,
  input: { operationId: string; productId: string; quantity: number; reason: string },
) {
  const source = provenance(actor);
  const product = await tx.product.findFirst({ where: { id: input.productId, propertyId: actor.propertyId, active: true, productionClass: "FOOD" }, select: { id: true } });
  if (!product) throw Error("CONFIGURED_FOOD_REQUIRED");
  const ticket = await tx.productionTicket.create({ data: { reference: `PRD-${randomUUID().slice(0, 8).toUpperCase()}`, propertyId: actor.propertyId, department: "KITCHEN", status: "PREPARING" } });
  const event = await tx.productionEvent.create({ data: {
    propertyId: actor.propertyId,
    ticketId: ticket.id,
    productId: product.id,
    department: "KITCHEN",
    type: "KITCHEN_ONLY",
    quantity: input.quantity,
    employeeId: actor.id,
    ...source,
    reason: input.reason,
    idempotencyKey: input.operationId,
    payloadHash: hash(input),
    reviewStatus: "PENDING_REVIEW",
  }, select: { id: true } });
  return { ticketId: ticket.id, eventId: event.id };
}

export async function completeDrinkProduction(
  tx: Prisma.TransactionClient,
  actor: ProductionActor,
  input: { operationId: string; orderId: string; department: "INDOOR_BAR" | "LOUNGE" },
) {
  const ticket = await tx.productionTicket.findFirst({ where: { orderId: input.orderId, propertyId: actor.propertyId, department: input.department }, include: { order: { select: { items: { where: { destination: input.department, quantity: { gt: 0 } }, select: { id: true, productId: true, quantity: true, productionEvents: { select: { type: true, quantity: true } } } } } } } });
  if (!ticket || !ticket.order?.items.length) throw Error("WRONG_PRODUCTION_DEPARTMENT");
  let status = ticket.status as ProductionStage;
  if (status === "NEW") { await transitionProductionTicket(tx, actor, { operationId: `${input.operationId}:accept`, orderId: input.orderId, department: input.department, next: "ACCEPTED" }); status = "ACCEPTED"; }
  if (status === "ACCEPTED") { await transitionProductionTicket(tx, actor, { operationId: `${input.operationId}:prepare`, orderId: input.orderId, department: input.department, next: "PREPARING" }); status = "PREPARING"; }
  if (status !== "PREPARING") throw Error("INVALID_PRODUCTION_TRANSITION");
  for (const item of ticket.order.items) {
    const prior = item.productionEvents.filter(event => event.type === "PREPARED").reduce((sum, event) => sum + Number(event.quantity), 0);
    const remaining = Math.max(0, Number(item.quantity) - prior);
    if (remaining) await tx.productionEvent.create({ data: {
      propertyId: actor.propertyId,
      ticketId: ticket.id,
      orderId: input.orderId,
      orderItemId: item.id,
      productId: item.productId,
      department: input.department,
      type: "PREPARED",
      quantity: remaining,
      employeeId: actor.id,
      ...provenance(actor),
      idempotencyKey: `${input.operationId}:PREPARED:${item.id}`,
      payloadHash: hash({ remaining }),
    } });
  }
  return transitionProductionTicket(tx, actor, { operationId: `${input.operationId}:ready`, orderId: input.orderId, department: input.department, next: "READY" });
}
