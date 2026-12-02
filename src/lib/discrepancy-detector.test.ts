import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tickets: vi.fn(),
  reviewEvents: vi.fn(),
  orders: vi.fn(),
  existingCase: vi.fn(),
  createCase: vi.fn(),
  createRespondents: vi.fn(),
  createNotification: vi.fn(),
}));

const transaction = {
  varianceCase: { findFirst: mocks.existingCase, create: mocks.createCase },
  varianceCaseRespondent: { createMany: mocks.createRespondents },
  notification: { create: mocks.createNotification },
};

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productionTicket: { findMany: mocks.tickets },
    productionEvent: { findMany: mocks.reviewEvents },
    order: { findMany: mocks.orders },
    $transaction: async (run: (tx: typeof transaction) => unknown) => run(transaction),
  },
}));

import { detectOperationalDiscrepancies } from "@/lib/discrepancy-detector";

function collectedTicket(department = "KITCHEN") {
  return {
    id: "ticket-1",
    orderId: "order-1",
    propertyId: "property-1",
    department,
    status: "COLLECTED",
    version: 4,
    events: [],
    order: {
      id: "order-1",
      outletId: "outlet-1",
      staffId: "server-1",
      outlet: { id: "outlet-1" },
      items: [{
        id: "item-1",
        productId: "product-1",
        destination: department,
        quantity: 3,
        product: { id: "product-1" },
        productionEvents: [
          { type: "PREPARED", quantity: 3, employeeId: "prep-cook-1" },
          { type: "ISSUED", quantity: 2, employeeId: "issue-cook-1" },
        ],
      }],
    },
  };
}

describe("issued quantity discrepancy detection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.tickets.mockResolvedValue([]);
    mocks.reviewEvents.mockResolvedValue([]);
    mocks.orders.mockResolvedValue([]);
    mocks.existingCase.mockResolvedValue(null);
    mocks.createCase.mockResolvedValue({ id: "case-1", reference: "VAR-1" });
    mocks.createRespondents.mockResolvedValue({ count: 3 });
    mocks.createNotification.mockResolvedValue({ id: "notification-1" });
  });

  it("compares the immutable server quantity with Kitchen issue evidence and attributes both workers", async () => {
    mocks.tickets.mockResolvedValue([collectedTicket()]);
    await expect(detectOperationalDiscrepancies("property-1")).resolves.toMatchObject({ created: 1, candidates: 1 });
    expect(mocks.createCase).toHaveBeenCalledWith({ data: expect.objectContaining({
      detectionRule: "ISSUED_QUANTITY_MISMATCH",
      orderItemId: "item-1",
      salesStaffId: "server-1",
      kitchenStaffId: "issue-cook-1",
      salesQuantity: 3,
      kitchenQuantity: 2,
      evidence: expect.objectContaining({
        ordered: 3,
        kitchenIssued: 2,
        originalOrderingEmployeeId: "server-1",
        kitchenEmployeeId: "issue-cook-1",
      }),
    }) });
    expect(mocks.createRespondents).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ userId: "server-1", role: "ORDERING_EMPLOYEE" }),
        expect.objectContaining({ userId: "issue-cook-1", role: "PRODUCTION_EMPLOYEE" }),
      ]),
      skipDuplicates: true,
    });
  });

  it("does not apply the Kitchen-issued rule to a Lounge ticket", async () => {
    mocks.tickets.mockResolvedValue([collectedTicket("LOUNGE")]);
    await expect(detectOperationalDiscrepancies("property-1")).resolves.toMatchObject({ created: 0, candidates: 0 });
    expect(mocks.createCase).not.toHaveBeenCalled();
  });
});
