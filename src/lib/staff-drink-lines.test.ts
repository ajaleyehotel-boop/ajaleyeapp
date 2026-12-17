// @vitest-environment node
import { expect, it, vi } from "vitest";
import { recordDrinkLines } from "./staff-drink-lines";

const order = {
  id: "order-1", status: "OPEN", subtotalMinor: 170000n, totalMinor: 170000n,
  discountMinor: 0n, serviceChargeMinor: 0n, taxMinor: 0n, productionTickets: [],
  items: [
    { id: "drink-1", destination: "INDOOR_BAR", quantity: 1, totalMinor: 70000n, unitPriceMinor: 70000n, product: { name: "Malt" } },
    { id: "drink-2", destination: "INDOOR_BAR", quantity: 1, totalMinor: 100000n, unitPriceMinor: 100000n, product: { name: "Juice" } },
  ],
} as unknown as Parameters<typeof recordDrinkLines>[1];

function database(history: unknown[] = [], payments: unknown[] = []) {
  const mocks = {
    auditLog: { findMany: vi.fn().mockResolvedValue(history), create: vi.fn() },
    order: { update: vi.fn() }, orderItem: { count: vi.fn().mockResolvedValue(0), deleteMany: vi.fn() }, productionTicket: { updateMany: vi.fn() },
    payment: { findMany: vi.fn().mockResolvedValue(payments) }, refund: { findMany: vi.fn().mockResolvedValue([]) },
  };
  return { mocks, tx: mocks as unknown as Parameters<typeof recordDrinkLines>[0] };
}
const actor = { propertyId: "hotel", employeeId: "staff" };

it("serves one line and keeps the other drink pending", async () => {
  const { tx, mocks } = database();
  const result = await recordDrinkLines(tx, order, { ...actor, action: "SERVE_DRINK", itemId: "drink-1" });
  expect(result.itemIds).toEqual(["drink-1"]);
  expect(mocks.productionTicket.updateMany).not.toHaveBeenCalled();
});

it("cancels all unserved drinks while retaining served drinks and their charges", async () => {
  const { tx, mocks } = database([{ action: "SERVE_DRINK", after: { itemIds: ["drink-1"] } }]);
  const result = await recordDrinkLines(tx, order, { ...actor, action: "CANCEL_ALL_DRINKS" });
  expect(result.cancelled).toEqual([{ id: "drink-2", name: "Juice", quantity: 1, unitPriceMinor: 100000, totalMinor: 100000 }]);
  expect(mocks.order.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ totalMinor: 70000n }) }));
  expect(mocks.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "MARK_SERVED" }) });
});

it("blocks a cancellation that would leave a payment above the revised total", async () => {
  const { tx, mocks } = database([], [{ method: "CASH", status: "RECORDED", amountMinor: 120000n, refunds: [] }]);
  await expect(recordDrinkLines(tx, order, { ...actor, action: "CANCEL_DRINK", itemId: "drink-2" })).rejects.toThrow("existing payment");
  expect(mocks.orderItem.deleteMany).not.toHaveBeenCalled();
});
