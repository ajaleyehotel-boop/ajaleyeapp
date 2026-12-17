import { beforeEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  order: vi.fn(), updateOrder: vi.fn(), updateRequests: vi.fn(), pin: vi.fn(), audit: vi.fn(),
}));
vi.mock("@/lib/authorization", () => ({
  requireCashHandoverManager: async () => ({ id: "manager", propertyId: "hotel" }),
  authorizationStatus: () => undefined,
}));
vi.mock("@/lib/staff-pin-attempt", () => ({ verifyStaffPinAttempt: db.pin }));
vi.mock("@/lib/staff-pin", () => ({ fourDigitPin: /^[0-9]{4}$/ }));
vi.mock("@/lib/operational-events", () => ({
  emitOperationalEvents: vi.fn(), operationalAudience: () => [],
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  $transaction: (run: (tx: unknown) => unknown) => run({
    user: { findFirst: async () => ({ id: "manager" }) },
    order: { findFirst: db.order, update: db.updateOrder },
    productionEvent: { findFirst: async () => null },
    auditLog: {
      findFirst: async ({ where }: { where: { id?: string } }) => where.id ? { entityId: "order" } : null,
      updateMany: db.updateRequests, create: db.audit,
    },
  }),
} }));
import { POST } from "./route";

const request = (decision = "APPROVE") => new Request("http://localhost/api/manager/order-cancellations", {
  method: "POST", body: JSON.stringify({ id: "request", decision, note: "Confirmed with staff", pin: "0000" }),
});

beforeEach(() => {
  vi.clearAllMocks();
  db.pin.mockResolvedValue({ status: "VALID", pinVersion: 1 });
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
  expect(db.updateOrder).not.toHaveBeenCalled();
  expect(db.updateRequests).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "Rejected" } }));
});
