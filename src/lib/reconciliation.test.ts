import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  property: vi.fn(),
  outlets: vi.fn(),
  stored: vi.fn(),
  payments: vi.fn(),
  refunds: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("../../auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    property: { findFirst: mocks.property },
    outlet: { findMany: mocks.outlets },
    reconciliation: { findMany: mocks.stored },
    payment: { findMany: mocks.payments },
    refund: { count: mocks.refunds },
  },
}));

import { getReconciliationData } from "@/lib/reconciliation";

describe("shift-free reconciliation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "local-owner" } });
    mocks.property.mockResolvedValue({ id: "property-1" });
    mocks.outlets.mockResolvedValue([{ id: "outlet-1", name: "Reception" }]);
    mocks.stored.mockResolvedValue([]);
    mocks.refunds.mockResolvedValue(0);
  });

  it("groups a payment without a shift under its responsible staff identity", async () => {
    mocks.payments.mockResolvedValue([{
      id: "payment-1",
      outletId: "outlet-1",
      shiftId: null,
      method: "CASH",
      status: "RECORDED",
      amountMinor: 500_000n,
      createdAt: new Date(),
      outlet: { name: "Reception" },
      staff: { id: "staff-1", name: "Tola Ade", staffId: "TOLAD" },
    }]);

    const result = await getReconciliationData("today");

    expect(result.byStaff).toEqual([expect.objectContaining({
      key: "staff-1",
      label: "Tola Ade · TOLAD",
      expectedMinor: 500_000,
      actualMinor: 500_000,
      status: "BALANCED",
    })]);
    expect(JSON.stringify(result.byStaff)).not.toMatch(/shift|unassigned/i);
  });

  it("adds legacy Lounge and Bar payments to the same reconciliation row", async () => {
    mocks.outlets.mockResolvedValue([
      { id: "bar", name: "Main Bar", type: "BAR" },
      { id: "lounge", name: "Lounge", type: "LOUNGE" },
    ]);
    mocks.payments.mockResolvedValue(["bar", "lounge"].map(outletId => ({
      outletId, method: "CASH", status: "RECORDED", amountMinor: 300000n, createdAt: new Date(),
      outlet: { name: outletId }, staff: { id: "staff-1", name: "Operator", staffId: "OPER" },
    })));
    const result = await getReconciliationData("today", "lounge");
    expect(result.outlets).toEqual([{ id: "bar-services", name: "Bar Services" }]);
    expect(result.byOutlet).toEqual([expect.objectContaining({ key: "bar-services", expectedMinor: 600000, actualMinor: 600000 })]);
    expect(mocks.payments).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ outlet: { propertyId: "property-1", id: { in: ["bar", "lounge"] } } }),
    }));
  });
});
