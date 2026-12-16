import { describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ outlets: vi.fn(), orders: vi.fn(), issued: vi.fn(), audit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/authorization", () => ({ requireOwnerFinancialAccess: async () => ({ propertyId: "hotel" }) }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  outlet: { findMany: db.outlets }, order: { findMany: db.orders }, productionTicket:{findMany:db.issued}, auditLog: { findMany: db.audit },
} }));
import { getKitchenDisplay, kitchenOrdersForView } from "./kitchen";

describe("owner kitchen drill-down", () => {
  it("uses the Kitchen ticket stage and scopes board and table to the same outlet", async () => {
    db.outlets.mockResolvedValue([{ id: "lounge", name: "Lounge" }]);
    const createdAt = new Date(Date.now() - 45 * 60_000);
    db.orders.mockResolvedValueOnce([{
      id: "order", reference: "ORD-1", status: "SENT_TO_KITCHEN", createdAt, totalMinor: 200000n,
      staff: { name: "Ordering employee", staffId: "STAFF" }, outlet: { name: "Lounge" }, serviceLocation: "LOUNGE",
      productionTickets: [{ reference: "PRD-1", status: "NEW", updatedAt: createdAt, events: [] }],
      items: [{ id: "item", quantity: 1, totalMinor: 200000n, product: { name: "Abula", category: "Food" }, productionEvents: [] }],
    }]);
    db.issued.mockResolvedValueOnce([]);
    const data = await getKitchenDisplay("lounge");
    expect(db.orders).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ outlet: { propertyId: "hotel" }, outletId: "lounge" }) }));
    expect(kitchenOrdersForView(data, "new")).toMatchObject([{ reference: "ORD-1", ticket: "PRD-1", server: "Ordering employee", location: "Lounge", items: [{ name: "Abula" }] }]);
    expect(kitchenOrdersForView(data, "preparing")).toHaveLength(0);
    expect(kitchenOrdersForView(data, "delayed")).toHaveLength(1);
    expect(db.audit).not.toHaveBeenCalled();
  });

  it("keeps an issued ticket visible without counting it as active or delayed", async () => {
    db.outlets.mockResolvedValue([{ id: "lounge", name: "Lounge" }]);
    const createdAt = new Date(Date.now() - 45 * 60_000);
    db.orders.mockResolvedValueOnce([{
      id: "order", reference: "ORD-2", status: "READY", createdAt, totalMinor: 200000n,
      staff: { name: "Server", staffId: "STAFF" }, outlet: { name: "Lounge" },
      productionTickets: [{ reference: "PRD-2", status: "COLLECTED", updatedAt: createdAt, events: [] }],
      items: [{ id: "item", quantity: 1, totalMinor: 200000n, product: { name: "Abula", category: "Food" }, productionEvents: [] }],
    }]);
    db.issued.mockResolvedValueOnce([{ createdAt, updatedAt: new Date() }]);
    const data = await getKitchenDisplay("lounge");
    expect(data).toMatchObject({ activeOrders: 0, delayedOrders: 0, completedToday: 1, stations: [] });
    expect(kitchenOrdersForView(data, "active")).toEqual([]);
    expect(kitchenOrdersForView(data, "delayed")).toEqual([]);
    expect(data.issued).toHaveLength(1);
    expect(kitchenOrdersForView(data, "issued")).toMatchObject([{ reference: "ORD-2" }]);
    expect(db.issued).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: "COLLECTED" }) }));
    expect(db.orders).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      OR:expect.arrayContaining([
        {status:{in:["OPEN","SENT_TO_KITCHEN","READY"]},completedAt:null},
        {status:"COMPLETED",productionTickets:{some:{propertyId:"hotel",department:"KITCHEN",status:{in:["NEW","ACCEPTED","PREPARING","READY"]}}}},
      ]),
    }) }));
  });
});
