import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: { productionTicket: { findMany: mocks.findMany }, auditLog: { findMany: async () => [] } } }));

import { getKitchenBoard } from "@/lib/kitchen-board";

describe("dedicated Kitchen board projection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findMany.mockResolvedValue([{
      id: "ticket-1",
      orderId: "order-1",
      status: "COLLECTED",
      createdAt: new Date("2026-12-02T10:00:00Z"),
      events: [{ employee: { name: "Kitchen Ada" } }],
      order: {
        reference: "ORD-001",
        createdAt: new Date("2026-12-02T09:55:00Z"),
        serviceLocation: "WALK_IN",
        specialRequests: "No pepper",
        staff: { name: "Server Tunde", staffId: "TUNDE" },
        currentServiceEmployee: { name: "Server Bola", staffId: "BOLAD" },
        outlet: { name: "Restaurant" },
        table: { name: "Table 4" },
        reservation: null,
        items: [{
          id: "item-1",
          productId: "food-1",
          quantity: 2,
          product: { name: "Jollof rice", category: "Rice dishes" },
          productionEvents: [
            { type: "PREPARED", quantity: 2, employee: { name: "Kitchen Ada" } },
            { type: "ISSUED", quantity: 1, employee: { name: "Kitchen Ada" } },
          ],
        }],
      },
    }]);
  });

  it("tags the immutable ordering server, keeps reassignment separate, and reconciles issued quantity", async () => {
    const [ticket] = await getKitchenBoard("hotel-1");
    expect(ticket).toMatchObject({
      reference: "ORD-001",
      originalServer: { name: "Server Tunde", staffId: "TUNDE" },
      currentServer: { name: "Server Bola", staffId: "BOLAD" },
      orderedTotal: 2,
      issuedTotal: 1,
      differenceTotal: -1,
      issueComplete: true,
      lastKitchenEmployee: "Kitchen Ada",
    });
    expect(ticket?.items[0]).toMatchObject({ ordered: 2, prepared: 2, issued: 1, issueRecorded: true, difference: -1 });
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        propertyId: "hotel-1",
        order: { is: {
          outlet: { propertyId: "hotel-1" },
          status: { notIn: ["CANCELLED", "VOIDED"] },
          items: { some: { destination: "KITCHEN", quantity: { gt: 0 } } },
        } },
      }),
    }));
  });

  it("contains no price, payment, cost, or financial fields", async () => {
    const payload = JSON.stringify(await getKitchenBoard("hotel-1"));
    expect(payload).not.toMatch(/price|payment|cost|minor|amount/i);
  });

  it("shows the paid amount and balance for a served room-service order with debt", async () => {
    const [row] = await mocks.findMany();
    mocks.findMany.mockResolvedValue([{ ...row, order: {
      ...row.order,
      serviceType: "ROOM_SERVICE", totalMinor: 500000n, refunds: [],
      reservation: { status: "CHECKED_IN", actualCheckOutAt: null, room: { number: "101" } },
      payments: [{ method: "CASH", status: "RECORDED", amountMinor: 200000n, refunds: [] }],
      debt: { orderId: row.orderId },
    } }]);
    const [ticket] = await getKitchenBoard("hotel-1");
    expect(ticket).toMatchObject({ roomPaidMinor: 200000, roomCashBalanceMinor: 300000, roomDebtRecorded: true });
  });

  it("shows Bar Services as the guest-facing location on Kitchen tickets", async () => {
    const [row] = await mocks.findMany();
    mocks.findMany.mockResolvedValue([{ ...row, order: { ...row.order, table: null, serviceLocation: "INDOOR_BAR" } }]);
    const [ticket] = await getKitchenBoard("hotel-1");
    expect(ticket.location).toBe("Bar Services");
  });
});
