import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const booking = {
    id: "booking", status: "ENQUIRY", version: 0, bookingMinor: 100_000n,
    startsAt: new Date("2026-12-12T15:00:00Z"), endsAt: new Date("2026-12-12T17:00:00Z"),
    payments: [], holdExpiresAt: null,
  };
  const account = { id: "owner", role: "OWNER", propertyId: "hotel", permissions: ["*"] };
  const tx = {
    $executeRaw: vi.fn(),
    hall: { findMany: vi.fn(async () => [{ id: "hall" }]) },
    hallBooking: {
      findFirst: vi.fn<() => Promise<typeof booking | null>>(async () => booking), create: vi.fn(async () => booking), updateMany: vi.fn(async () => ({ count: 1 })),
      findUniqueOrThrow: vi.fn(async () => ({ ...booking, status: "CONFIRMED", version: 1 })),
    },
    auditLog: { create: vi.fn() },
    hallBookingEvent: { findUnique: vi.fn(async () => null), create: vi.fn() },
    hallPayment: { findUnique: vi.fn(async () => null), create: vi.fn() },
  };
  return { tx, account };
});

vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: (run: (tx: typeof mocks.tx) => unknown) => run(mocks.tx) } }));
vi.mock("@/lib/authorization", () => ({
  authorizationStatus: () => undefined,
  requireOwnerFinancialAccess: async () => mocks.account,
  requireManagerOperationalAccess: async () => ({ ...mocks.account, role: "MANAGER" }),
}));

import { POST } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tx.hallBooking.findFirst.mockReset();
  mocks.tx.hallBooking.findFirst.mockImplementationOnce(async () => ({
    id: "booking", status: "ENQUIRY", version: 0, bookingMinor: 100_000n,
    startsAt: new Date("2026-12-12T15:00:00Z"), endsAt: new Date("2026-12-12T17:00:00Z"),
    payments: [], holdExpiresAt: null,
  })).mockResolvedValue(null);
});

function payment(overrides: Record<string, unknown> = {}, owner = true) {
  return POST(new Request(`https://hotel.test/api/manager/property-services${owner ? "?portal=owner" : ""}`, {
    method: "POST",
    body: JSON.stringify({
      action: "HALL_VALIDATE_PAYMENT", idempotencyKey: crypto.randomUUID(), bookingId: "booking",
      expectedVersion: 0, paymentMinor: 100_000, paymentMethod: "POS_CARD", paymentVerified: true,
      ...overrides,
    }),
  }));
}

it("records a verified card payment with no terminal reference and confirms the fully paid booking", async () => {
  const response = await payment();
  expect(response.status).toBe(200);
  expect(mocks.tx.hallPayment.create).toHaveBeenCalledWith({ data: {
    hallBookingId: "booking", amountMinor: 100_000n, reference: expect.stringMatching(/^HALL-RCP-/), paymentTimeRecorded: true,
  } });
  expect(mocks.tx.hallBooking.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
    data: expect.objectContaining({ status: "CONFIRMED", confirmedById: "owner" }),
  }));
});

it("rejects overpayment without writing a receipt", async () => {
  expect((await payment({ paymentMinor: 100_001 })).status).toBe(400);
  expect(mocks.tx.hallPayment.create).not.toHaveBeenCalled();
});

it("allows an authorized manager to validate the payment", async () => {
  expect((await payment({}, false)).status).toBe(200);
  expect(mocks.tx.hallPayment.create).toHaveBeenCalled();
});

it("books consecutive Lagos dates and multiplies the agreed daily rate", async () => {
  mocks.tx.hallBooking.findFirst.mockReset().mockResolvedValue(null);
  const response = await POST(new Request("https://hotel.test/api/manager/property-services?portal=owner", {
    method: "POST",
    body: JSON.stringify({
      action: "HALL_CREATE", idempotencyKey: crypto.randomUUID(), eventName: "Wedding Reception",
      clientName: "Client", bookingDate: "2026-12-12", bookingDays: 2, dailyRateMinor: 100_000,
    }),
  }));
  expect(response.status).toBe(200);
  expect(mocks.tx.hallBooking.create).toHaveBeenCalledWith({ data: expect.objectContaining({
    startsAt: new Date("2026-12-11T23:00:00Z"), endsAt: new Date("2026-12-13T23:00:00Z"),
    bookingMinor: 200_000n, status: "ENQUIRY",
  }) });
});

it("rejects a different time on an already booked Lagos date", async () => {
  mocks.tx.hallBooking.findFirst.mockReset().mockResolvedValue({
    id: "other", status: "CONFIRMED", version: 0, bookingMinor: 100_000n, payments: [], holdExpiresAt: null,
    startsAt: new Date("2026-12-12T09:00:00Z"), endsAt: new Date("2026-12-12T11:00:00Z"),
  });
  const response = await POST(new Request("https://hotel.test/api/manager/property-services?portal=owner", {
    method: "POST", body: JSON.stringify({
      action: "HALL_CREATE", idempotencyKey: crypto.randomUUID(), eventName: "Another event", clientName: "Client",
      startsAt: "2026-12-12T15:00:00.000Z", endsAt: "2026-12-12T17:00:00.000Z", bookingMinor: 100_000,
    }),
  }));
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatch(/already booked/);
  expect(mocks.tx.hallBooking.findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({
      startsAt: {lt: new Date("2026-12-12T23:00:00Z")},
      endsAt: {gt: new Date("2026-12-11T23:00:00Z")},
    }),
  }));
  expect(mocks.tx.hallBooking.create).not.toHaveBeenCalled();
});

it("rejects payment validation when another booking holds the event slot", async () => {
  mocks.tx.hallBooking.findFirst.mockResolvedValue({
    id: "other", status: "CONFIRMED", version: 0, bookingMinor: 100_000n, payments: [], holdExpiresAt: null,
    startsAt: new Date("2026-12-12T15:30:00Z"), endsAt: new Date("2026-12-12T17:30:00Z"),
  });
  expect((await payment()).status).toBe(409);
  expect(mocks.tx.hallPayment.create).not.toHaveBeenCalled();
});

it("uses the database recording timestamp for partial payments even if an older client sends a date and time", async () => {
  const response = await payment({ paymentDate: "2026-11-27", paymentTime: "17:35", paymentMinor: 500 });
  expect(response.status).toBe(200);
  expect(mocks.tx.hallPayment.create).toHaveBeenCalledWith({ data: {
    hallBookingId: "booking", amountMinor: 500n, reference: expect.stringMatching(/^HALL-RCP-/), paymentTimeRecorded: true,
  } });
  expect(mocks.tx.hallBooking.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
    data: { version: { increment: 1 } },
  }));
});

it("cancels a confirmed booking while retaining its payment records", async () => {
  mocks.tx.hallBooking.findFirst.mockReset().mockResolvedValue({
    id: "booking", status: "CONFIRMED", version: 0, bookingMinor: 100_000n, payments: [], holdExpiresAt: null,
    startsAt: new Date("2026-12-12T15:00:00Z"), endsAt: new Date("2026-12-12T17:00:00Z"),
  });
  const response = await payment({ action: "HALL_CANCEL", reason: "Client cancelled the event" });
  expect(response.status).toBe(200);
  expect(mocks.tx.hallBooking.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
    data: expect.objectContaining({ status: "CANCELLED", holdExpiresAt: null }),
  }));
  expect(mocks.tx.hallPayment.create).not.toHaveBeenCalled();
});

it("creates an internal receipt for a verified transfer without a reference", async () => {
  expect((await payment({paymentMethod:"BANK_TRANSFER",paymentReference:" "})).status).toBe(200);
  expect(mocks.tx.hallPayment.create).toHaveBeenCalledWith({data:expect.objectContaining({
    hallBookingId:"booking",reference:expect.stringMatching(/^HALL-RCP-/),
  })});
});

it("saves the hall agreement recipient with the booking", async () => {
  mocks.tx.hallBooking.findFirst.mockReset().mockResolvedValue(null);
  const result = await payment({
    action: "HALL_CREATE", eventName: "Wedding Reception", clientName: "Test Client",
    bookingDate: "2026-12-12", bookingDays: 1, clientEmail: "client@example.com",
  });
  expect(result.status).toBe(200);
  expect(mocks.tx.hallBooking.create).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ clientEmail: "client@example.com" }),
  }));
});

it("rejects an invalid hall agreement recipient before creating the booking", async () => {
  const result = await payment({
    action: "HALL_CREATE", eventName: "Wedding Reception", clientName: "Test Client",
    bookingDate: "2026-12-12", bookingDays: 1, clientEmail: "invalid-address",
  });
  expect(result.status).toBe(400);
  expect(mocks.tx.hallBooking.create).not.toHaveBeenCalled();
});
