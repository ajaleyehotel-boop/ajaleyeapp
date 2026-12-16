import { beforeEach, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { orderDateKey } from "@/lib/staff-order-view";
import { signOfflineWashCatalog } from "@/lib/car-wash-offline";

const mocks = vi.hoisted(() => ({
  access: vi.fn(), actor: vi.fn(), transaction: vi.fn(), execute: vi.fn(),
  rate: vi.fn(), rateCreate: vi.fn(), rateUpdate: vi.fn(), outlet: vi.fn(),
  orderCreate: vi.fn(), orderUpdate: vi.fn(), job: vi.fn(), jobUpdate: vi.fn(),
  payment: vi.fn(), reference: vi.fn(), debt: vi.fn(), stock: vi.fn(),
  stockUpdate: vi.fn(), stockEntry: vi.fn(), auditFind: vi.fn(), auditCreate: vi.fn(), createEvents: vi.fn(), history: vi.fn(), stockFind: vi.fn(), stockEdit: vi.fn(), stockDelete: vi.fn(),
  tillReceipts: vi.fn(), tillCosts: vi.fn(), handover: vi.fn(), handoverSave: vi.fn(), handoverConfirm: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/car-wash-access", () => ({ carWashAccess: mocks.access }));
vi.mock("@/lib/staff-service-actor", () => ({ serviceActor: mocks.actor }));
vi.mock("@/lib/authorization", () => ({ authorizationStatus: () => undefined }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));

import { POST } from "./route";

const order = { id: "order-101", reference: "CW-101", outletId: "hotel", status: "OPEN", totalMinor: 250000n, payments: [], refunds: [], debt: null };
function request(payload: object, portal = "owner", verified = false, offline?: { grant: string; recordedAt: string }) {
  return POST(new Request("https://hotel.test/api/car-wash", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requestId: crypto.randomUUID(), portal, payload, offline, ...(verified ? { verificationToken: "proof", deviceId: "station" } : {}) }),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue({ propertyId: "ajaleye", managerId: "owner", staffContext: null });
  mocks.rate.mockResolvedValue({ id: "suv", name: "SUV", priceMinor: 250000n, active: true });
  mocks.outlet.mockResolvedValue({ id: "hotel" });
  mocks.orderCreate.mockResolvedValue({ id: order.id });
  mocks.job.mockResolvedValue({ orderId: order.id, stage: "READY", order });
  mocks.payment.mockResolvedValue({ reference: "RCP-101" });
  mocks.stock.mockResolvedValue({ litres: new Prisma.Decimal(10) });
  mocks.stockEntry.mockResolvedValue({ id: "entry" });
  mocks.transaction.mockImplementation(async run => run({
    $executeRaw: mocks.execute,
    operationalEvent: { createMany: mocks.createEvents },
    auditLog: { findFirst: mocks.auditFind, create: mocks.auditCreate },
    carWashService: { findFirst: mocks.rate, create: mocks.rateCreate, update: mocks.rateUpdate },
    outlet: { findFirst: mocks.outlet },
    order: { create: mocks.orderCreate, update: mocks.orderUpdate },
    carWashJob: { findFirst: mocks.job, update: mocks.jobUpdate },
    payment: { create: mocks.payment, findFirst: mocks.reference, findMany: mocks.tillReceipts },
    orderDebt: { upsert: mocks.debt },
    carWashSupply: { upsert: mocks.stock, update: mocks.stockUpdate },
    carWashStockEntry: { create: mocks.stockEntry, findFirst: mocks.stockFind, findMany: mocks.history, update: mocks.stockEdit, delete: mocks.stockDelete, aggregate: mocks.tillCosts },
    carWashHandover: { findUnique: mocks.handover, upsert: mocks.handoverSave, update: mocks.handoverConfirm },
  }));
});

it("syncs the original signed price and time only under the enrolled station", async () => {
  vi.stubEnv("AUTH_SECRET", "car-wash-offline-catalog-test-secret");
  try {
    mocks.access.mockResolvedValue({
      propertyId: "ajaleye", managerId: null,
      staffContext: { user: { id: "wash-station", staffId: "CWS-01", permissions: ["car-wash.station"] } },
    });
    const rate = { id: "suv", name: "SUV", priceMinor: 200000 };
    const recordedAt = new Date().toISOString();
    const wrongStation = await signOfflineWashCatalog("another-station", "ajaleye", [rate]);
    expect((await request({ action: "CREATE_JOB", rateId: "suv" }, "staff", false, { grant: wrongStation, recordedAt })).status).toBe(409);
    expect(mocks.orderCreate).not.toHaveBeenCalled();
    const grant = await signOfflineWashCatalog("wash-station", "ajaleye", [rate]);
    expect((await request({ action: "CREATE_JOB", rateId: "suv" }, "staff", false, { grant, recordedAt })).status).toBe(200);
    expect(mocks.orderCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ totalMinor: 200000n, createdAt: new Date(recordedAt) }),
    }));
  } finally { vi.unstubAllEnvs(); }
});

it("rejects pre-reset offline writes even if the station and catalog still authenticate", async () => {
  vi.stubEnv("AUTH_SECRET", "car-wash-offline-catalog-test-secret");
  try {
    mocks.access.mockResolvedValue({
      propertyId: "ajaleye", managerId: null,
      staffContext: { user: { id: "wash-station", staffId: "CWS-01", permissions: ["car-wash.station"] } },
    });
    const now = new Date();
    mocks.auditFind.mockResolvedValueOnce({ createdAt: now });
    const grant = await signOfflineWashCatalog("wash-station", "ajaleye", [{ id: "suv", name: "SUV", priceMinor: 200000 }]);
    const result = await request({ action: "CREATE_JOB", rateId: "suv" }, "staff", false, { grant, recordedAt: now.toISOString() });
    expect(result.status).toBe(409);
    expect((await result.json()).code).toBe("OFFLINE_QUEUE_RESET");
    expect(mocks.orderCreate).not.toHaveBeenCalled();
  } finally { vi.unstubAllEnvs(); }
});

it("records station activity without asking for a separate staff PIN", async () => {
  mocks.access.mockResolvedValue({
    propertyId: "ajaleye", managerId: null,
    staffContext: { user: { id: "wash-station", staffId: "CWS-01", permissions: ["car-wash.station"] } },
  });
  expect((await request({ action: "CREATE_JOB", rateId: "suv", priceMinor: 1 }, "staff")).status).toBe(200);
  expect(mocks.actor).not.toHaveBeenCalled();
  expect(mocks.orderCreate).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ staffId: "wash-station", totalMinor: 250000n }),
  }));
});

it("subtracts only till purchases from cash receipts when staff submit a handover", async () => {
  const day = orderDateKey(new Date().toISOString());
  mocks.tillReceipts.mockResolvedValue([
    { method: "CASH", status: "RECORDED", amountMinor: 2000000n, refunds: [] },
    { method: "POS_CARD", status: "VERIFIED", amountMinor: 700000n, refunds: [] },
  ]);
  mocks.tillCosts.mockResolvedValue({ _sum: { costMinor: 600000n } });
  const payload = { action: "SUBMIT_HANDOVER", day, countedMinor: 1350000, expectedMinor: 1400000 };
  expect((await staffRequest({ ...payload, expectedMinor: 2000000 })).status).toBe(400);
  expect(mocks.handoverSave).not.toHaveBeenCalled();
  expect((await staffRequest(payload)).status).toBe(200);
  expect(mocks.tillCosts).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ propertyId: "ajaleye", paidFromTill: true, type: "PURCHASE" }),
  }));
  expect(mocks.handoverSave).toHaveBeenCalledWith(expect.objectContaining({
    create: expect.objectContaining({ cashMinor: 2000000n, nonCashMinor: 700000n, tillCostsMinor: 600000n, countedMinor: 1350000n }),
  }));
});

it("allows managers to confirm the actual cash received and blocks owners from confirming", async () => {
  const day = orderDateKey(new Date().toISOString());
  const payload = { action: "CONFIRM_HANDOVER", day, receivedMinor: 1350000 };
  expect((await request(payload)).status).toBe(403);
  mocks.access.mockResolvedValue({ propertyId: "ajaleye", managerId: "manager", managementRole: "MANAGER", staffContext: null });
  mocks.handover.mockResolvedValue({ cashMinor: 2000000n, tillCostsMinor: 600000n, confirmedAt: null });
  mocks.tillReceipts.mockResolvedValue([{ method: "CASH", status: "RECORDED", amountMinor: 2000000n, refunds: [] }]);
  mocks.tillCosts.mockResolvedValue({ _sum: { costMinor: 600000n } });
  expect((await request(payload, "manager")).status).toBe(200);
  expect(mocks.handoverConfirm).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ receivedMinor: 1350000n, confirmedAt: expect.any(Date) }),
  }));
});

it("requires a real phone number and customer name for debt", async () => {
  const payload = { action: "SAVE_DEBT", jobId: order.id, name: "Ajaleye Guest", phone: "+234 803 123 4567" };
  expect((await staffRequest({ ...payload, phone: "+++++++" })).status).toBe(400);
  expect((await staffRequest({ ...payload, name: " " })).status).toBe(400);
  expect((await staffRequest(payload)).status).toBe(200);
  expect(mocks.debt).toHaveBeenCalledWith(expect.objectContaining({
    create: expect.objectContaining({ customerName: payload.name, phone: payload.phone }),
  }));
});

function staffRequest(payload: object) {
  mocks.access.mockResolvedValue({ propertyId: "ajaleye", managerId: null, staffContext: { user: { id: "station" } } });
  mocks.actor.mockResolvedValue({ user: { id: "employee" }, verificationId: "verified" });
  return request(payload, "staff", true);
}

it("blocks wash operations from the management portal", async () => {
  expect((await request({ action: "CREATE_JOB", rateId: "suv" })).status).toBe(403);
  expect(mocks.transaction).not.toHaveBeenCalled();
});

it("snapshots the property's vehicle name and existing rate on each new wash", async () => {
  expect((await staffRequest({ action: "CREATE_JOB", rateId: "suv", vehicleRef: "AJ-101", priceMinor: 5 })).status).toBe(200);
  expect(mocks.rate).toHaveBeenCalledWith({ where: { id: "suv", propertyId: "ajaleye", active: true } });
  expect(mocks.orderCreate).toHaveBeenCalledWith({ data: expect.objectContaining({
    totalMinor: 250000n, serviceType: "CAR_WASH",
    carWash: { create: { vehicleType: "SUV", vehicleRef: "AJ-101", serviceName: "Car Wash" } },
  }), select: { id: true } });
});

it("records an approved transfer without a reference and completes directly from a new wash when marked done", async () => {
  expect((await staffRequest({ action: "PAY_JOB", jobId: order.id, method: "BANK_TRANSFER", amountMinor: 250000, confirmed: true })).status).toBe(200);
  expect(mocks.payment).toHaveBeenCalledWith({data: expect.objectContaining({ amountMinor: 250000n, method: "BANK_TRANSFER", terminalReference: undefined, status: "VERIFIED" })});
  expect(mocks.orderUpdate).not.toHaveBeenCalled();

  mocks.job.mockResolvedValue({ orderId: order.id, stage: "QUEUED", order: {
    ...order, payments: [{ method: "BANK_TRANSFER", status: "VERIFIED", amountMinor: 250000n, refunds: [] }],
  } });
  expect((await staffRequest({ action: "FINISH_JOB", jobId: order.id, expectedStage: "QUEUED" })).status).toBe(200);
  expect(mocks.jobUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ stage: "COLLECTED" }) }));
  expect(mocks.orderUpdate).toHaveBeenCalledWith({ where: { id: order.id }, data: expect.objectContaining({ status: "COMPLETED" }) });
});

it("puts an unpaid collected wash in the shared debtor ledger", async () => {
  mocks.job.mockResolvedValue({ orderId: order.id, stage: "COLLECTED", order });
  const result = await staffRequest({ action: "SAVE_DEBT", jobId: order.id, name: "Customer", phone: "08000000000", promisedDate: "2099-01-01" });
  expect(result.status).toBe(200);
  expect(mocks.debt).toHaveBeenCalledWith(expect.objectContaining({where: { orderId: order.id }}));
  expect(mocks.payment).not.toHaveBeenCalled();
});

it("records purchased litres and rejects new usage entries", async () => {
  expect((await request({ action: "RECORD_STOCK", resource: "FUEL", type: "PURCHASE", litres: 20, costMinor: 1500000 }, "manager")).status).toBe(200);
  expect(mocks.stockEntry).toHaveBeenCalledWith({ data: expect.objectContaining({
    resource: "FUEL", type: "PURCHASE", balance: new Prisma.Decimal(30), costMinor: 1500000n,
  }) });
  expect((await request({ action: "RECORD_STOCK", resource: "ENGINE_OIL", type: "OIL_CHANGE", litres: 2, note: "Wash generator" }, "manager")).status).toBe(400);
  expect(mocks.stockEntry).toHaveBeenCalledTimes(1);
});

it("records a verified attendant's restock request without changing quantities or expenses", async () => {
  expect((await staffRequest({ action: "REQUEST_RESTOCK", resource: "LIQUID_WASH" })).status).toBe(200);
  expect(mocks.auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({
    action: "REQUEST_RESTOCK", entityId: "LIQUID_WASH", userId: "employee",
  }) });
  expect(mocks.stockUpdate).not.toHaveBeenCalled();
  expect(mocks.stockEntry).not.toHaveBeenCalled();
});

it("keeps inventory and vehicle rate changes restricted to management", async () => {
  mocks.access.mockResolvedValue({ propertyId: "ajaleye", managerId: null, staffContext: { user: { id: "station" } } });
  expect((await request({ action: "SAVE_RATE", name: "Van", priceMinor: 300000 }, "staff")).status).toBe(403);
  expect((await request({ action: "RECORD_STOCK", resource: "LIQUID_WASH", type: "COUNT", litres: 5 }, "staff")).status).toBe(403);
  expect((await request({ action: "ADVANCE_JOB", jobId: order.id, expectedStage: "READY" }, "staff")).status).toBe(403);
  expect(mocks.transaction).not.toHaveBeenCalled();
});

it("removes a vehicle rate by deactivating it without deleting historical jobs", async () => {
  expect((await request({ action: "REMOVE_RATE", rateId: "suv" })).status).toBe(200);
  expect(mocks.rateUpdate).toHaveBeenCalledWith({ where: { id: "suv" }, data: { active: false } });
  expect(mocks.jobUpdate).not.toHaveBeenCalled();
});

it("edits a purchase, updates later balances and records the original", async () => {
  const purchase = { id: "fuel-1", resource: "FUEL", type: "PURCHASE",
    litres: new Prisma.Decimal(20), balance: new Prisma.Decimal(20), costMinor: 10000n, note: null, recordedAt: new Date() };
  const use = { ...purchase, id: "fuel-2", type: "OIL_CHANGE", litres: new Prisma.Decimal(5), balance: new Prisma.Decimal(15) };
  mocks.stockFind.mockResolvedValue(purchase);
  mocks.history.mockResolvedValue([purchase, use]);
  expect((await request({ action: "EDIT_STOCK", entryId: purchase.id, litres: 12, costMinor: 12000, reason: "Correct invoice" }, "manager")).status).toBe(200);
  expect(mocks.stockEdit).toHaveBeenCalledWith({ where: { id: use.id }, data: { balance: new Prisma.Decimal(7) } });
  expect(mocks.stockUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: { litres: new Prisma.Decimal(7) } }));
  expect(mocks.auditCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
    before: expect.objectContaining({ litres: "20" }),
  }) }));
});

it("deletes a prior stock entry while respecting a later physical count", async () => {
  const purchase = { id: "fuel-1", resource: "FUEL", type: "PURCHASE",
    litres: new Prisma.Decimal(20), balance: new Prisma.Decimal(20), costMinor: 10000n, note: null, recordedAt: new Date() };
  const count = { ...purchase, id: "fuel-2", type: "COUNT", litres: new Prisma.Decimal(9), balance: new Prisma.Decimal(9) };
  mocks.stockFind.mockResolvedValue(purchase);
  mocks.history.mockResolvedValue([purchase, count]);
  expect((await request({ action: "REMOVE_STOCK", entryId: purchase.id, reason: "Duplicate entry" }, "manager")).status).toBe(200);
  expect(mocks.stockDelete).toHaveBeenCalledWith({ where: { id: purchase.id } });
  expect(mocks.stockUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: { litres: new Prisma.Decimal(9) } }));
});

it("lets a verified attendant record a purchase while keeping stock controls restricted", async () => {
  const fuel = { action: "RECORD_STOCK", resource: "FUEL", type: "PURCHASE", litres: 5, costMinor: 450000 };
  expect((await staffRequest(fuel)).status).toBe(200);
  expect(mocks.stockEntry).toHaveBeenCalledWith({ data: expect.objectContaining({ costMinor: 450000n }) });
  expect((await staffRequest({ ...fuel, alertLitres: 2 })).status).toBe(403);
});

it("keeps owner stock access read-only", async () => {
  expect((await request({ action: "RECORD_STOCK", resource: "FUEL", type: "PURCHASE", litres: 5, costMinor: 1000 })).status).toBe(403);
  expect((await request({ action: "REQUEST_RESTOCK", resource: "FUEL" })).status).toBe(403);
  expect((await request({ action: "EDIT_STOCK", entryId: "fuel-1", litres: 5, costMinor: 1000, reason: "Correction" })).status).toBe(403);
  expect((await request({ action: "REMOVE_STOCK", entryId: "fuel-1", reason: "Duplicate" })).status).toBe(403);
  mocks.access.mockResolvedValue({ propertyId: "ajaleye", managerId: "owner", staffContext: null, managementRole: "OWNER" });
  expect((await request({ action: "REQUEST_RESTOCK", resource: "FUEL" }, "manager")).status).toBe(403);
  expect(mocks.transaction).not.toHaveBeenCalled();
});

it("requires and records an agreed price for each rug wash", async () => {
  expect((await staffRequest({ action: "CREATE_JOB", rateId: "rug-washing" })).status).toBe(400);
  expect((await staffRequest({ action: "CREATE_JOB", rateId: "rug-washing", agreedPriceMinor: 730000 })).status).toBe(200);
  expect(mocks.orderCreate).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ totalMinor: 730000n, carWash: { create: expect.objectContaining({ serviceName: "Rug Washing" }) } }),
  }));
});
