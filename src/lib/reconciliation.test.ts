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
});
