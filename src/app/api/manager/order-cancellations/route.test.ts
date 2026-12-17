import { beforeEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  order: vi.fn(), updateOrder: vi.fn(), updateRequests: vi.fn(), pin: vi.fn(), audit: vi.fn(),
  list: vi.fn(), findRequest: vi.fn(),
}));
vi.mock("@/lib/authorization", () => ({
  requireCashHandoverManager: async () => ({ id: "manager", propertyId: "hotel" }),
  authorizationStatus: () => undefined,
}));
vi.mock("@/lib/account-password-attempt", () => ({ verifyAccountPasswordAttempt: db.pin }));
vi.mock("@/lib/operational-events", () => ({
  emitOperationalEvents: vi.fn(), operationalAudience: () => [],
}));
const transaction = {
    user: { findFirst: async () => ({ id: "manager" }) },
    order: { findFirst: db.order, update: db.updateOrder },
    productionEvent: { findFirst: async () => null },
    auditLog: {
      findFirst: db.findRequest, findUnique: async () => null,
      updateMany: db.updateRequests, create: db.audit,
    },
    notification: { create: async () => ({}) },
};
vi.mock("@/lib/prisma", () => ({ prisma: {
  auditLog: { findMany: db.list, findFirst: db.findRequest },
  $transaction: (run: (tx: unknown) => unknown) => run(transaction),
} }));
import { GET, POST } from "./route";
import { GET as reviewQueue, POST as reviewItem } from "@/app/api/management/order-corrections/route";
import { recordOrderCancellation } from "@/lib/order-cancellation";
import type { Prisma } from "@prisma/client";

const request = (decision = "APPROVE") => new Request("http://localhost/api/manager/order-cancellations", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: "request", decision, note: "Confirmed with staff" }),
});

beforeEach(() => {
  vi.clearAllMocks();
  db.pin.mockResolvedValue({ status: "VALID", passwordVersion: 1 });
  db.findRequest.mockImplementation(async ({ where }) => where.id ? { entityId: "order" } : null);
  db.order.mockResolvedValue({
    id: "order", reference: "ORD-1", status: "OPEN", productionTickets: [],
    debt: null, _count: { payments: 0, refunds: 0, productionEvents: 0 },
  });
  db.updateRequests.mockResolvedValue({ count: 1 });
});

it.each(["NEW", "READY"])("lets a manager cancel an unserved unpaid %s order", async stage => {
  db.order.mockResolvedValue({
    id: "order", reference: "ORD-1", status: "OPEN", productionTickets: [{ status: stage }],
    debt: null, _count: { payments: 0, refunds: 0 },
  });
  expect((await POST(request())).status).toBe(200);
  expect(db.updateOrder).toHaveBeenCalledWith({ where: { id: "order" }, data: { status: "CANCELLED" } });
  expect(db.audit).toHaveBeenCalledWith({ data: expect.objectContaining({
    userId: "manager", action: "REVIEW_CANCELLATION", entityId: "order",
  }) });
});

it("keeps an order with payment history intact", async () => {
  db.order.mockResolvedValue({ id: "order", status: "OPEN", productionTickets: [], _count: { payments: 1 } });
  expect((await POST(request())).status).toBe(409);
  expect(db.updateOrder).not.toHaveBeenCalled();
  expect(db.updateRequests).not.toHaveBeenCalled();
});

it("can reject a pending request without changing the order", async () => {
  expect((await POST(request("REJECT"))).status).toBe(200);
  expect(db.pin).not.toHaveBeenCalled();
  expect(db.updateOrder).not.toHaveBeenCalled();
  expect(db.updateRequests).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "Rejected" } }));
});

it("retains PIN verification for refunds", async () => {
  db.findRequest.mockResolvedValue({ after: { correction: { change: { quantity: 0 } } } });
  const fourDigits = () => new Request("http://localhost/api/manager/order-cancellations", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      id: "11111111-1111-4111-8111-111111111111", decision: "REFUND", note: "Confirmed with staff",
    }),
  });
  expect((await reviewItem(fourDigits())).status).toBe(400);
  expect(db.pin).not.toHaveBeenCalled();
});

it("shows both whole-order and existing zero-quantity item requests under Review Cancellation", async () => {
  db.list.mockResolvedValueOnce([
    { id: "whole", action: "REQUEST_CANCELLATION", description: "Guest cancelled", user: null },
    { id: "item", action: "REQUEST_ORDER_EDIT", description: "Correction requested", user: { name: "Server" },
      after: { reason: "Guest cancelled the dish", correction: { change: { quantity: 0 }, before: { item: "Akara and custard", quantity: 1 } } } },
  ]);
  const response = await GET(new Request("http://localhost/api/manager/order-cancellations?orderId=order"));
  expect(await response.json()).toEqual({ requests: [
    { id: "whole", kind: "order", reason: "Guest cancelled" },
    { id: "item", kind: "item", item: "1 × Akara and custard", reason: "Guest cancelled the dish", staff: "Server" },
  ] });
  expect(db.list).toHaveBeenCalledWith(expect.objectContaining({ where: {
    propertyId: "hotel", entityId: "order", entityType: "Order", status: "Pending",
    OR: [
      { action: "REQUEST_CANCELLATION" },
      { action: "REQUEST_ORDER_EDIT", after: { path: ["correction", "change", "quantity"], equals: 0 } },
    ],
  } }));
});

it("shows a submitted prepared order in the manager queue, deduplicates it, and resolves it after approval", async () => {
  type Event = { id: string; action: string; status: string; entityId: string; createdAt: Date };
  const events: Event[] = [];
  db.order.mockResolvedValue({
    id: "order", reference: "ORD-1", status: "SENT_TO_KITCHEN",
    items: [{ id: "food" }], productionTickets: [{ department: "KITCHEN", status: "PREPARING" }],
    _count: { payments: 0, refunds: 0 },
  });
  db.audit.mockImplementation(async ({ data }) => {
    events.push({ id: "decision", ...data, createdAt: new Date() });
  });
  db.findRequest.mockImplementation(async ({ where }) => {
    if (where.status !== "Pending") return null;
    return events.find(event => event.status === "Pending" && (!where.id || event.id === where.id)) ?? null;
  });
  db.updateRequests.mockImplementation(async ({ where, data }) => {
    if (where.action !== "REQUEST_CANCELLATION") return { count: 0 };
    const row = events.find(event => event.status === "Pending");
    if (row) row.status = data.status;
    return { count: Number(Boolean(row)) };
  });
  db.list.mockImplementation(async ({ where }) => events.filter(event =>
    where.action.in.includes(event.action) && (!where.status || event.status === where.status)));

  const submission = {
    orderId: "order", propertyId: "hotel", userId: "employee", eventId: "request",
    reason: "Guest no longer needs the meal", operationHash: "operation", attribution: {}, verified: true,
  };
  const tx = transaction as unknown as Prisma.TransactionClient;
  expect(await recordOrderCancellation(tx, submission)).toMatchObject({ cancelled: false });
  expect(await recordOrderCancellation(tx, { ...submission, eventId: "retry", verified: false })).toMatchObject({ duplicate: true });
  const queue = new Request("http://localhost/api/management/order-corrections?portal=manager");
  expect(await (await reviewQueue(queue)).json()).toMatchObject({ rows: [{
    id: "request", reference: "ORD-1", wholeCancellation: true, outcome: "Pending",
  }] });
  expect(await (await POST(request())).json()).toEqual({ outcome: "Order cancelled." });
  expect(db.updateOrder).toHaveBeenCalledWith({ where: { id: "order" }, data: { status: "CANCELLED" } });
  expect(await (await reviewQueue(queue)).json()).toMatchObject({ rows: [{
    id: "request", wholeCancellation: true, outcome: "Approved", decision: { requestId: "request" },
  }] });
  expect((await POST(request())).status).toBe(409);
  expect(db.updateOrder).toHaveBeenCalledTimes(1);
  expect(events.filter(event => event.action === "REVIEW_CANCELLATION")).toHaveLength(1);
});
