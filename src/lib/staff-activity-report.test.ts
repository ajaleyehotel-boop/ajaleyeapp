import { describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  auditLog: { findMany: vi.fn() }, payment: { findMany: vi.fn() }, refund: { findMany: vi.fn() },
  order: { findMany: vi.fn() }, orderDebt: { findMany: vi.fn() },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { activityBounds, activityFilter } from "./staff-activity-range";
import { staffActivityReport } from "./staff-activity-report";

describe("staff activity report", () => {
  it("uses Lagos boundaries for last week, last month and an inclusive custom range", () => {
    const now = new Date("2026-12-17T09:00:00Z");
    const week = activityBounds({ period: "lastWeek" }, now);
    expect(week.start.toISOString()).toBe("2026-12-06T23:00:00.000Z");
    expect(week.end.toISOString()).toBe("2026-12-13T23:00:00.000Z");
    expect(activityBounds({ period: "lastMonth" }, now).start.toISOString()).toBe("2026-10-31T23:00:00.000Z");
    expect(activityBounds({ period: "custom", from: "2026-12-15", to: "2026-12-17" }, now).end.toISOString()).toBe("2026-12-17T23:00:00.000Z");
    expect(activityFilter.safeParse({ period: "custom", from: "2026-12-17", to: "2026-12-15" }).success).toBe(false);
  });

  it("calculates cash from receipts and refunds, and includes only debts backed by the employee's records", async () => {
    const createdAt = new Date("2026-12-17T09:00:00Z");
    const order = { reference: "ORD-1", items: [{ quantity: 2, product: { name: "Jollof Rice" } }] };
    db.auditLog.findMany.mockImplementation(({ where }) => Promise.resolve(where.action.in ? [
      { action: "ROOM_DEBT", entityId: "order-1", entityType: "Order", createdAt },
    ] : []));
    db.payment.findMany.mockResolvedValue([
      { id: "cash", reference: "RCP-1", method: "CASH", status: "RECORDED", amountMinor: 750000n, createdAt, order },
      { id: "transfer", reference: "RCP-2", method: "BANK_TRANSFER", status: "VERIFIED", amountMinor: 200000n, createdAt, order },
    ]);
    db.refund.findMany.mockResolvedValue([{ id: "refund", reference: "REF-1", amountMinor: 50000n, createdAt, payment: { method: "CASH" }, order }]);
    db.orderDebt.findMany.mockResolvedValue([{
      orderId: "order-1", customerName: "Test Guest", phone: "08000000000", recordedAt: createdAt, promisedDate: createdAt,
      order: { ...order, staffId: "different-ordering-staff", totalMinor: 900000n, payments: [], refunds: [] },
    }]);

    const report = await staffActivityReport("property-1", "staff-1", { period: "day", from: "2026-12-17" });
    expect(db.payment.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ staffId: "staff-1", outlet: { propertyId: "property-1" } }) }));
    expect(db.orderDebt.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ orderId: { in: ["order-1"] } }) }));
    expect(report).toMatchObject({ cashReceived: 750000, cashRefunded: 50000, netCash: 700000, debts: [{ balance: 900000 }] });
    expect(report.activity.find(row => row.receipt === "RCP-2")).toMatchObject({ cashEffect: 0, items: [{ quantity: 2, name: "Jollof Rice" }] });
  });
});
