// @vitest-environment node
import { expect, it, vi } from "vitest";

const findMany = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: { auditLog: { findMany }, user: { findMany: async () => [] } } }));

import { cashHandoverReport } from "./staff-cash-handover-report";

it("queries only confirmed property receipts in the Lagos range and sums instalments once", async () => {
  const at = new Date("2026-12-16T23:15:00Z");
  const row = { entityId: "2026-12-16T23:00:00.000Z", createdAt: at };
  const detail = { employeeId: "staff-1", employeeName: "Test Staff", amountMinor: 10000 };
  findMany.mockResolvedValue([
    { ...row, id: "1", after: detail },
    { ...row, id: "2", after: { ...detail, amountMinor: 5000 } },
    { ...row, id: "3", after: { ...detail, employeeId: "staff-2" } },
  ]);

  const report = await cashHandoverReport("hotel-1", { period: "custom", from: "2026-12-16", to: "2026-12-17" });
  expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {
    propertyId: "hotel-1", action: "RECEIVE_STAFF_DAILY_CASH", status: "Success",
    createdAt: { gte: new Date("2026-12-15T23:00:00.000Z"), lt: new Date("2026-12-17T23:00:00.000Z") },
  } }));
  expect(report.total).toBe(25000);
  expect(report.daily).toMatchObject([{ count: 2, received: 15000 }, { count: 1, received: 10000 }]);

  const filtered = await cashHandoverReport("hotel-1", { period: "day", from: "2026-12-17", staff: "staff-2" });
  expect(filtered.staffOptions).toHaveLength(2);
  expect(filtered.selectedStaff).toBe("staff-2");
  expect(filtered.receipts.map(row => row.id)).toEqual(["3"]);
  expect(filtered.daily).toHaveLength(1);
  expect(filtered.total).toBe(10000);
});
