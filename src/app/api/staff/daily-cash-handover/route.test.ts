// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  station: vi.fn(), employee: vi.fn(), manager: vi.fn(), pin: vi.fn(), save: vi.fn(),
  prior: vi.fn(), receipts: vi.fn(),
}));
vi.mock("@/lib/staff-access", () => ({ getStaffContext: m.station }));
vi.mock("@/lib/staff-service-actor", () => ({ serviceActor: m.employee }));
vi.mock("@/lib/staff-pin-attempt", () => ({ verifyStaffPinAttempt: m.pin }));
vi.mock("@/lib/staff-daily-cash-handover", () => ({ staffCashReceiptAction: "RECEIVE_STAFF_DAILY_CASH", staffCashReceipts: m.receipts }));
vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findFirst: m.manager }, $transaction: async (run: (tx: unknown) => unknown) => run({
    $executeRaw: vi.fn(), user: { findFirst: () => ({ name: "Test Manager" }) },
    payment: { aggregate: () => ({ _sum: { amountMinor: 750000n } }) },
    refund: { aggregate: () => ({ _sum: { amountMinor: 0n } }) },
    auditLog: { findFirst: m.prior, create: m.save },
  }) },
}));

import { businessRangeBounds } from "@/lib/date-range";
import { POST } from "./route";

const request = (override = {}) => new Request("http://localhost/api/staff/daily-cash-handover", {
  method: "POST", body: JSON.stringify({
    verificationToken: "test-proof", deviceId: "test-device", requestId: "39ee507b-65de-454a-9597-745369002a34",
    day: businessRangeBounds("today").start.toISOString(), amountMinor: 500000,
    managerCode: "MGR", pin: "0123", note: "", ...override,
  }),
});

beforeEach(() => {
  vi.clearAllMocks();
  m.station.mockResolvedValue({ user: { propertyId: "hotel", staffId: "RCP-01" }, allowed: ["daily-activity"] });
  m.employee.mockResolvedValue({ user: { id: "staff", name: "Test Staff", staffId: "EMP" } });
  m.manager.mockResolvedValue({ id: "manager" });
  m.pin.mockResolvedValue({ status: "VALID", pinVersion: 1 });
  m.prior.mockResolvedValue(null);
  m.receipts.mockResolvedValue([]);
});

it("records cash received without persisting the entered PIN or proof", async () => {
  expect((await POST(request())).status).toBe(200);
  expect(m.pin).toHaveBeenCalledWith("manager", "0123");
  expect(m.save).toHaveBeenCalledWith({ data: expect.objectContaining({
    userId: "manager", after: expect.objectContaining({ employeeId: "staff", amountMinor: 500000, remainingMinor: 250000 }),
  }) });
  const stored = JSON.stringify(m.save.mock.calls);
  expect(stored).not.toContain('"0123"');
  expect(stored).not.toContain("test-proof");
});

it("rejects failed manager verification and prevents remitting the same balance twice", async () => {
  m.pin.mockResolvedValueOnce({ status: "INVALID" });
  expect((await POST(request())).status).toBe(400);
  m.receipts.mockResolvedValue([{ after: { amountMinor: 500000 } }]);
  expect((await POST(request())).status).toBe(409);
  expect(m.save).not.toHaveBeenCalled();
});
