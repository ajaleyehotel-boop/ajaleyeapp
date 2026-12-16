import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  reservation: { findMany: vi.fn(), update: vi.fn() },
  user: { findFirst: vi.fn() },
  product: { findMany: vi.fn() },
  order: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn() },
  operationalEvent: { create: vi.fn() },
  auditLog: { create: vi.fn(), findMany: vi.fn() },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({
  prisma: { $transaction: (run: (tx: typeof db) => unknown) => run(db) },
}));

import { POST } from "./route";
import { stayPin } from "@/lib/guest-room-service";

const stay = {
  id: "stay", roomServicePinNonce: "check-in-random-1", roomServicePinFailures: 0, roomServicePinLockedUntil: null, roomServiceStaffId: "employee",
  guestId: "guest", room: { outletId: "hotel", outlet: { propertyId: "property" } },
};

function request(overrides: Record<string, unknown> = {}) {
  return new Request("https://hotel.example/api/guest-room-service", {
    method: "POST",
    body: JSON.stringify({
      action: "order", roomId: "room", code: stayPin(stay), note: "",
      requestId: "22074e5e-7cbc-4f7f-b82d-13f749efbb31",
      items: [
        { productId: "food", quantity: 2, priceMinor: 450000 },
        { productId: "drink", quantity: 1, priceMinor: 120000 },
      ],
      ...overrides,
    }),
  });
}

describe("guest room orders", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("AUTH_SECRET", "guest-room-service-test-secret-at-least-32-characters");
    db.reservation.findMany.mockResolvedValue([stay]);
    db.user.findFirst.mockResolvedValue({ id: "employee" });
    db.product.findMany.mockResolvedValue([
      { id: "food", priceMinor: 450000n, productionClass: "FOOD" },
      { id: "drink", priceMinor: 120000n, productionClass: "DRINK" },
    ]);
    db.order.create.mockResolvedValue({ id: "order", reference: "ORD-GUEST" });
  });

  it("accepts only four digits, including leading zeros", async () => {
    expect((await POST(request({code:"B123456789ABCDEF01234567"}))).status).toBe(400);
    expect((await POST(request({code:"12345"}))).status).toBe(400);
    expect(db.reservation.findMany).not.toHaveBeenCalled();
    expect((await POST(request({code:"0012"}))).status).not.toBe(400);
  });

  it("rejects a code for a past stay in the same room", async () => {
    db.reservation.findMany.mockResolvedValue([{ ...stay, id: "next-stay" }]);
    const response = await POST(request());
    expect(response.status).toBe(403);
    expect(db.order.create).not.toHaveBeenCalled();
  });

  it("rejects the old PIN once Reception checks out the guest", async () => {
    db.reservation.findMany.mockResolvedValue([]);
    const result = await POST(request());
    expect(result.status).toBe(403);
    expect(db.reservation.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: "CHECKED_IN", actualCheckOutAt: null }),
    }));
    expect(db.order.create).not.toHaveBeenCalled();
  });

  it("locks a stay after five failed PIN attempts", async () => {
    db.reservation.findMany.mockResolvedValue([{ ...stay, roomServicePinFailures: 4 }]);
    const wrong = stayPin(stay) === "0000" ? "0001" : "0000";
    expect((await POST(request({ code: wrong }))).status).toBe(429);
    expect(db.reservation.update).toHaveBeenCalledWith({
      where: { id: stay.id },
      data: { roomServicePinFailures: 5, roomServicePinLockedUntil: expect.any(Date) },
    });
    expect(db.order.create).not.toHaveBeenCalled();
  });

  it("routes food to Kitchen and drinks to the bar immediately", async () => {
    const response = await POST(request());
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ reference: "ORD-GUEST", totalMinor: 1020000 });
    expect(db.order.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        reservationId: "stay", guestId: "guest", staffId: "employee", totalMinor: 1020000n,
        status: "SENT_TO_KITCHEN",
        productionTickets: { create: [
          expect.objectContaining({ department: "KITCHEN", propertyId: "property" }),
          expect.objectContaining({ department: "INDOOR_BAR", propertyId: "property" }),
        ] },
      }),
    }));
    expect(db.operationalEvent.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({eventType:"GUEST_ORDER_RECEIVED",targetDepartment:"KITCHEN"})}));
    expect(db.operationalEvent.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({eventType:"GUEST_ORDER_RECEIVED",targetDepartment:"INDOOR_BAR"})}));

  });

  it("returns the existing reference when a submission is retried", async () => {
    db.order.findUnique.mockResolvedValue({ reference: "ORD-GUEST", totalMinor: 1020000n });
    const response = await POST(request());
    expect(await response.json()).toEqual({ reference: "ORD-GUEST", totalMinor: 1020000 });
    expect(db.order.create).not.toHaveBeenCalled();
  });

  it("shows the recorded combined total in order history", async () => {
    db.order.findMany.mockResolvedValue([{
      id:"order",reference:"ORD-GUEST",status:"OPEN",totalMinor:1020000n,productionTickets:[],refunds:[],
      payments:[{method:"CASH",status:"RECORDED",amountMinor:1020000n,refunds:[]}],
    }]);
    db.auditLog.findMany.mockResolvedValue([]);
    const response = await POST(request({ action: "orders" }));
    expect(await response.json()).toEqual({
      orders: [{ reference: "ORD-GUEST", status: "OPEN", totalMinor: 1020000, productionTickets: [], delivered: false, paid:true }],
    });
  });

  it("requires the guest to review changed prices before submitting", async () => {
    db.product.findMany.mockResolvedValue([
      { id: "food", priceMinor: 500000n, productionClass: "FOOD" },
      { id: "drink", priceMinor: 120000n, productionClass: "DRINK" },
    ]);
    const response = await POST(request());
    expect(response.status).toBe(409);
    expect(db.order.create).not.toHaveBeenCalled();
  });
  it("requires the current room QR token for an open guest page to keep ordering", async () => {
    const currentToken = "qr-22074e5e-7cbc-4f7f-b82d-13f749efbb31";
    db.reservation.findMany.mockImplementation(async ({ where }) =>
      where.room.roomServiceQrToken === currentToken ? [stay] : [],
    );

    expect((await POST(request())).status).toBe(403);
    expect((await POST(request({ qrToken: "qr-22074e5e-7cbc-4f7f-b82d-13f749efbb32" }))).status).toBe(403);
    expect(db.order.create).not.toHaveBeenCalled();
    expect((await POST(request({ qrToken: currentToken }))).status).toBe(201);
  });
});
