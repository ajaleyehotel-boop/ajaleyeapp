import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  verifyProof: vi.fn(),
  transaction: vi.fn(),
  findEmployee: vi.fn(),
  findAuditById: vi.fn(),
  findProofUse: vi.fn(),
  createAudit: vi.fn(),
  findOrder: vi.fn(),
  updateOrder: vi.fn(),
  deleteOrderItem: vi.fn(),
  createPayment: vi.fn(),
  createDebt: vi.fn(),
  findProductionEvent: vi.fn(),
  createNotification: vi.fn(),
  recordProduction: vi.fn(),
  recordIssue: vi.fn(),
  recordKitchenOnly: vi.fn(),
  transition: vi.fn(),
  detect: vi.fn(),
}));

vi.mock("@/lib/kitchen-access", () => ({ getKitchenContext: mocks.context }));
vi.mock("@/lib/kitchen-verification", () => ({ verifyKitchenVerification: mocks.verifyProof }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("@/lib/production-service", () => ({
  recordItemProduction: mocks.recordProduction,
  recordItemIssue: mocks.recordIssue,
  recordKitchenOnlyProduction: mocks.recordKitchenOnly,
  transitionProductionTicket: mocks.transition,
}));
vi.mock("@/lib/discrepancy-detector", () => ({ detectOperationalDiscrepancies: mocks.detect }));
vi.mock("@/lib/operational-events", () => ({ emitOperationalEvent: vi.fn(), emitOperationalEvents: vi.fn(), operationalAudience: () => [] }));

import { POST } from "./route";

const station = { station: { id: "station-1", propertyId: "hotel-1", staffId: "KIT-01", permissions: ["kitchen.station"] }, outlet: { id: "restaurant-1", name: "Restaurant" } };
const proof = { employeeId: "cook-1", stationAccountId: "station-1", propertyId: "hotel-1", deviceId: "kitchen-device", pinVersion: 2, verificationId: "proof-jti-1" };
const employee = { id: "cook-1", name: "Kitchen One", staffId: "KIT-007" };
const order = { id: "order-1", reference: "ORD-001", staffId: "server-1", status: "SENT_TO_KITCHEN", items: [{ id: "item-1", destination: "KITCHEN", quantity: 2 }] };
const eventId = "11111111-1111-4111-8111-111111111111";
const request = (change: Record<string, unknown> = {}) => new Request("http://localhost/api/kitchen/operations", { method: "POST", body: JSON.stringify({
  eventId,
  verificationToken: "signed-proof-value-long-enough",
  deviceId: "kitchen-device",
  action: "PRODUCTION",
  orderId: "order-1",
  itemId: "item-1",
  received: 2,
  prepared: 2,
  rejected: 0,
  extras: 0,
  remakes: 0,
  waste: 0,
  ...change,
}) });

describe("Kitchen Station operations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.context.mockResolvedValue(station);
    mocks.verifyProof.mockResolvedValue(proof);
    mocks.findEmployee.mockResolvedValue(employee);
    mocks.findAuditById.mockResolvedValue(null);
    mocks.findProofUse.mockResolvedValue(null);
    mocks.createAudit.mockResolvedValue({});
    mocks.findOrder.mockResolvedValue(order);
    mocks.createPayment.mockResolvedValue({ reference: "RCP-001" });
    mocks.findProductionEvent.mockResolvedValue(null);
    mocks.createNotification.mockResolvedValue({});
    mocks.recordProduction.mockResolvedValue({ ticketId: "ticket-1" });
    mocks.recordIssue.mockResolvedValue({ ticketId: "ticket-1" });
    mocks.recordKitchenOnly.mockResolvedValue({ ticketId: "ticket-1", eventId: "production-1" });
    mocks.transition.mockResolvedValue({ ticketId: "ticket-1" });
    mocks.detect.mockResolvedValue({ created: 0 });
    mocks.transaction.mockImplementation(async (callback: (transaction: unknown) => unknown) => callback({
      user: { findFirst: mocks.findEmployee },
      auditLog: { findUnique: mocks.findAuditById, findFirst: mocks.findProofUse, create: mocks.createAudit, updateMany: vi.fn() },
      order: { findFirst: mocks.findOrder, findUniqueOrThrow: mocks.findOrder, update: mocks.updateOrder },
      orderItem: { delete: mocks.deleteOrderItem },
      payment: { create: mocks.createPayment },
      orderDebt: { create: mocks.createDebt },
      productionEvent: { findFirst: mocks.findProductionEvent },
      notification: { create: mocks.createNotification },
    }));
  });

  it("requires the dedicated Kitchen Station session", async () => {
    mocks.context.mockResolvedValue(null);
    expect((await POST(request())).status).toBe(403);
    expect(mocks.verifyProof).not.toHaveBeenCalled();
  });

  it("lets the signed-in Kitchen station cancel a lodger's unstarted food order", async () => {
    mocks.findOrder.mockResolvedValue({ ...order, serviceType: "ROOM_SERVICE", productionTickets: [{ status: "NEW" }],
      _count: { payments: 0, refunds: 0 } });
    const response = await POST(request({ action: "CANCEL", itemId: undefined, verificationToken: undefined }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ cancelled: true });
    expect(mocks.verifyProof).not.toHaveBeenCalled();
    expect(mocks.findOrder).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      productionTickets: { some: { propertyId: "hotel-1", department: "KITCHEN" } },
    }) }));
    expect(mocks.updateOrder).toHaveBeenCalledWith({ where: { id: "order-1" }, data: { status: "CANCELLED" } });
  });

  it("sends prepared food to manager review and preserves the Kitchen record", async () => {
    mocks.findOrder.mockResolvedValue({ ...order, serviceType: "ROOM_SERVICE", productionTickets: [{ department: "KITCHEN", status: "READY" }],
      _count: { payments: 0, refunds: 0 } });
    const missingReason = await POST(request({ action: "CANCEL", itemId: undefined, verificationToken: undefined }));
    expect(await missingReason.json()).toMatchObject({ reasonRequired: true });
    const missingProof = await POST(request({ action: "CANCEL", itemId: undefined, text: "Lodger requested cancellation", verificationToken: undefined }));
    expect(missingProof.status).toBe(403);
    expect(await missingProof.json()).toMatchObject({ verificationRequired: true });
    expect(mocks.createAudit).not.toHaveBeenCalled();

    const response = await POST(request({ action: "CANCEL", itemId: undefined, text: "Lodger requested cancellation" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ cancelled: false });
    expect(mocks.updateOrder).not.toHaveBeenCalled();
    expect(mocks.createAudit).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      action: "REQUEST_CANCELLATION", status: "Pending",
    }) }));
  });

  it.each(["NEW", "PREPARING"])("routes a food item cancellation correctly at %s", async stage => {
    mocks.findOrder.mockResolvedValue({
      ...order, updatedAt: new Date(), totalMinor: 10000n, status: "SENT_TO_KITCHEN",
      productionTickets: [{ department: "KITCHEN", status: stage }],
      payments: [], refunds: [], _count: { payments: 0, refunds: 0 },
      discountMinor: 0n, serviceChargeMinor: 0n, taxMinor: 0n,
      items: [
        { id: "food", productId: "rice", destination: "KITCHEN", product: { name: "Rice" }, quantity: 1,
          totalMinor: 5000n, unitPriceMinor: 5000n, _count: {} },
        { id: "drink", destination: "INDOOR_BAR" },
      ],
    });
    const response = await POST(request({ action: "CANCEL", itemId: "food", ...(stage === "NEW" ? { verificationToken: undefined } : { text: "Customer cancelled" }) }));
    expect(response.status).toBe(200);
    if (stage === "NEW") {
      expect(await response.json()).toMatchObject({ itemCancelled: true, cancelled: false });
      expect(mocks.deleteOrderItem).toHaveBeenCalledWith({ where: { id: "food" } });
      expect(mocks.updateOrder).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "OPEN" }) }));
    } else {
      expect(await response.json()).toMatchObject({ itemCancelled: false, correctionId: eventId });
      expect(mocks.deleteOrderItem).not.toHaveBeenCalled();
      expect(mocks.updateOrder).not.toHaveBeenCalled();
      expect(mocks.createAudit).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "REQUEST_ORDER_EDIT", status: "Pending" }) });
    }
  });

  it("credits a partial room-service cash payment to the verified Kitchen employee", async () => {
    mocks.findOrder.mockResolvedValue({ ...order, status: "OPEN", outletId: "hotel-outlet", totalMinor: 500000n, payments: [], refunds: [] });
    const response = await POST(request({ action: "ROOM_CASH_PAYMENT", amountMinor: 200000 }));
    expect(response.status).toBe(200);
    expect(mocks.findOrder).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      serviceType: "ROOM_SERVICE",
      reservation: { status: "CHECKED_IN", actualCheckOutAt: null },
      productionTickets: { some: { department: "KITCHEN", status: "COLLECTED", propertyId: "hotel-1" } },
    }) }));
    expect(mocks.createPayment).toHaveBeenCalledWith({ data: expect.objectContaining({
      orderId: "order-1", staffId: "cook-1", method: "CASH", status: "RECORDED", amountMinor: 200000n,
    }) });
  });

  it("rejects Kitchen cash above the remaining balance", async () => {
    mocks.findOrder.mockResolvedValue({ ...order, totalMinor: 500000n, refunds: [],
      payments: [{ method: "CASH", status: "RECORDED", amountMinor: 400000n, refunds: [] }] });
    const response = await POST(request({ action: "ROOM_CASH_PAYMENT", amountMinor: 200000 }));
    expect(response.status).toBe(400);
    expect(mocks.createPayment).not.toHaveBeenCalled();
  });

  it("registers the guest's outstanding room-service balance without logging cash", async () => {
    mocks.findOrder.mockResolvedValue({ ...order, totalMinor: 500000n, refunds: [], debt: null,
      reservation: { guest: { name: "Test Guest", phone: "08000000000", email: null } },
      payments: [{ method: "CASH", status: "RECORDED", amountMinor: 400000n, refunds: [] }] });
    const response = await POST(request({ action: "ROOM_DEBT" }));
    expect(response.status).toBe(200);
    expect(mocks.createDebt).toHaveBeenCalledWith({ data: expect.objectContaining({
      orderId: "order-1", customerName: "Test Guest", phone: "08000000000",
    }) });
    expect(mocks.createAudit).toHaveBeenCalledWith({ data: expect.objectContaining({
      userId: "cook-1", action: "ROOM_DEBT", after: expect.objectContaining({ amountMinor: 100000 }),
    }) });
    expect(mocks.createPayment).not.toHaveBeenCalled();
  });

  it("continues production on a paid order already marked completed", async () => {
    mocks.findOrder.mockResolvedValue({ ...order, status: "COMPLETED" });
    expect((await POST(request())).status).toBe(200);
    expect(mocks.recordProduction).toHaveBeenCalled();
  });

  it("uses the same station's recorded acceptance to mark ready without another PIN", async () => {
    mocks.findProductionEvent.mockResolvedValue({ id: "acceptance-1", employeeId: "cook-1" });
    const response = await POST(request({ action: "READY", verificationToken: undefined, quantities: [{ itemId: "item-1", quantity: 2 }] }));
    expect(response.status).toBe(200);
    expect(mocks.verifyProof).not.toHaveBeenCalled();
    expect(mocks.findProductionEvent).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ orderId: "order-1", stationAccountId: "station-1", type: "ACCEPTED" }) }));
    expect(mocks.recordProduction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: "cook-1" }), expect.objectContaining({ itemId: "item-1", values: expect.objectContaining({ prepared: 2 }) }));
    expect(mocks.transition).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ next: "READY" }));
  });

  it("rejects PIN-free preparation if the ticket has no recorded station acceptance", async () => {
    expect((await POST(request({ action: "PREPARE", verificationToken: undefined }))).status).toBe(403);
    expect(mocks.transition).not.toHaveBeenCalled();
  });

  it("records issue quantities and finishes the order with a single PIN verification", async () => {
    const payload = { action: "COLLECT", quantities: [{ itemId: "item-1", quantity: 2 }] };
    expect((await POST(request({ ...payload, verificationToken: undefined }))).status).toBe(403);
    expect(mocks.recordIssue).not.toHaveBeenCalled();
    expect((await POST(request(payload))).status).toBe(200);
    expect(mocks.verifyProof).toHaveBeenCalledTimes(1);
    expect(mocks.recordIssue).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ itemId: "item-1", quantity: 2 }));
    expect(mocks.transition).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ next: "COLLECTED" }));
  });

  it("requires a proof bound to this station, property and device", async () => {
    mocks.verifyProof.mockRejectedValue(new Error("KITCHEN_VERIFICATION_REQUIRED"));
    const response = await POST(request());
    expect(response.status).toBe(403);
    expect(mocks.verifyProof).toHaveBeenCalledWith("signed-proof-value-long-enough", { stationAccountId: "station-1", propertyId: "hotel-1", deviceId: "kitchen-device" });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("rejects an unsupported action and missing action identifiers before any write", async () => {
    expect((await POST(request({ action: "PAYMENT" }))).status).toBe(400);
    expect((await POST(request({ orderId: undefined }))).status).toBe(400);
    expect(mocks.verifyProof).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("records production with employee, station and device provenance but no shift", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(mocks.findEmployee).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: "cook-1",
        propertyId: "hotel-1",
        transactionPinVersion: 2,
        outlets: { some: { outletId: "restaurant-1", outlet: { propertyId: "hotel-1" } } },
      }),
      select: { id: true, name: true, staffId: true },
    });
    expect(mocks.recordProduction).toHaveBeenCalledWith(expect.anything(), {
      id: "cook-1",
      propertyId: "hotel-1",
      shiftId: null,
      stationAccountId: "station-1",
      deviceId: "kitchen-device",
    }, expect.objectContaining({ orderId: "order-1", itemId: "item-1", department: "KITCHEN", values: { received: 2, prepared: 2, rejected: 0, extra: 0, remake: 0, waste: 0 } }));
    expect(mocks.createAudit).toHaveBeenCalledWith({ data: expect.objectContaining({
      userId: "cook-1",
      action: "RECORD_PRODUCTION",
      after: expect.objectContaining({ verificationId: "proof-jti-1", stationAccountId: "station-1", deviceId: "kitchen-device", originalOrderingEmployeeId: "server-1" }),
    }) });
    expect(mocks.findOrder).toHaveBeenCalledWith({
      where: {
        id: "order-1",
        outlet: { propertyId: "hotel-1" },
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
    const writes = JSON.stringify(mocks.createAudit.mock.calls);
    expect(writes).not.toContain("signed-proof-value-long-enough");
    expect(writes).not.toContain("price");
    expect(await response.json()).toEqual({ ok: true, duplicate: false });
  });

  it("rejects a cross-property order or an order without Kitchen-routed items before any production write", async () => {
    mocks.findOrder.mockResolvedValue(null);
    const response = await POST(request());
    expect(response.status).toBe(400);
    expect(mocks.findOrder).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        id: "order-1",
        outlet: { propertyId: "hotel-1" },
        items: { some: { destination: "KITCHEN", quantity: { gt: 0 } } },
      },
    }));
    expect(mocks.recordProduction).not.toHaveBeenCalled();
    expect(mocks.createAudit).not.toHaveBeenCalled();
  });

  it("rejects a non-Kitchen item even when the same-property order has a Kitchen ticket", async () => {
    mocks.findOrder.mockResolvedValue({
      ...order,
      items: [
        { id: "item-1", destination: "KITCHEN", quantity: 2 },
        { id: "drink-1", destination: "LOUNGE", quantity: 1 },
      ],
    });
    const response = await POST(request({ itemId: "drink-1" }));
    expect(response.status).toBe(400);
    expect(mocks.recordProduction).not.toHaveBeenCalled();
    expect(mocks.createAudit).not.toHaveBeenCalled();
  });

  it("records actual issued quantity separately from preparation", async () => {
    const response = await POST(request({ action: "ISSUE", issued: 1, received: undefined, prepared: undefined, rejected: undefined, extras: undefined, remakes: undefined, waste: undefined }));
    expect(response.status).toBe(200);
    expect(mocks.recordIssue).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ stationAccountId: "station-1", shiftId: null }), {
      operationId: eventId,
      orderId: "order-1",
      itemId: "item-1",
      department: "KITCHEN",
      quantity: 1,
      reason: undefined,
    });
    expect(mocks.recordProduction).not.toHaveBeenCalled();
  });

  it("maps the public collect action to the COLLECTED production state", async () => {
    const response = await POST(request({ action: "COLLECT", received: undefined, prepared: undefined, rejected: undefined, extras: undefined, remakes: undefined, waste: undefined }));
    expect(response.status).toBe(200);
    expect(mocks.transition).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ shiftId: null, stationAccountId: "station-1", deviceId: "kitchen-device" }), {
      operationId: eventId,
      orderId: "order-1",
      department: "KITCHEN",
      next: "COLLECTED",
      reason: undefined,
    });
    expect(mocks.detect).toHaveBeenCalledWith("hotel-1");
  });

  it("consumes a proof once and rejects reuse for another write", async () => {
    mocks.findProofUse.mockResolvedValue({ id: "prior-action" });
    const response = await POST(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Verify your Staff ID and PIN again for this action." });
    expect(mocks.recordProduction).not.toHaveBeenCalled();
    expect(mocks.createAudit).not.toHaveBeenCalled();
  });

  it("accepts an identical idempotent retry without producing a second event", async () => {
    mocks.findAuditById.mockResolvedValue({ userId: "cook-1", after: { operationHash: expect.any(String), stationAccountId: "station-1", deviceId: "kitchen-device" } });
    // Replace the asymmetric matcher with the actual digest captured by the first dry request.
    mocks.findAuditById.mockImplementationOnce(async () => null);
    await POST(request());
    const digest = (mocks.createAudit.mock.calls[0][0].data.after as { operationHash: string }).operationHash;
    vi.clearAllMocks();
    mocks.context.mockResolvedValue(station);
    mocks.verifyProof.mockResolvedValue(proof);
    mocks.findEmployee.mockResolvedValue(employee);
    mocks.findAuditById.mockResolvedValue({ userId: "cook-1", after: { operationHash: digest, stationAccountId: "station-1", deviceId: "kitchen-device" } });
    mocks.transaction.mockImplementation(async (callback: (transaction: unknown) => unknown) => callback({
      user: { findFirst: mocks.findEmployee },
      auditLog: { findUnique: mocks.findAuditById, findFirst: mocks.findProofUse, create: mocks.createAudit },
      order: { findFirst: mocks.findOrder },
      notification: { create: mocks.createNotification },
    }));
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, duplicate: true });
    expect(mocks.recordProduction).not.toHaveBeenCalled();
    expect(mocks.detect).not.toHaveBeenCalled();
  });
});
