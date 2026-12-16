import { expect, it, vi } from "vitest";
import { getOperatingResults } from "./operating-results";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => {
  const wash = { serviceType: "CAR_WASH", outlet: { type: "HOTEL" }, items: [] };
  return { prisma: {
    order: { findMany: async () => [{ ...wash, totalMinor: 800000n }] },
    refund: { findMany: async () => [{ order: wash, amountMinor: 100000n }] },
    dailyExpense: { groupBy: async () => [{ outlet: "CAR_WASH", _sum: { amountMinor: 20000n } }] },
    stockMovement: { findMany: async () => [] },
    goodsReceipt: { findMany: async () => [] },
    carWashStockEntry: { aggregate: async () => ({ _sum: { costMinor: 300000n } }) },
    stockValuation: { findMany: async () => [
      { outlet: "CAR_WASH", day: "2026-12-14", valueMinor: 100000n },
      { outlet: "CAR_WASH", day: "2026-12-15", valueMinor: 250000n },
    ] },
  } };
});

const start = new Date("2026-12-15T00:00:00+01:00");
const end = new Date("2026-12-16T00:00:00+01:00");

it("allocates wash sales once and only charges wash profit for supplies used", async () => {
  const results = await getOperatingResults("property", start, end);
  expect(results.rows.find(row => row.key === "CAR_WASH")).toMatchObject({
    salesMinor: 700000, purchasesMinor: 300000, openingMinor: 100000, closingMinor: 250000,
    stockUsedMinor: 150000, expensesMinor: 20000, profitMinor: 530000,
  });
  expect(results.rows.find(row => row.key === "HOTEL")).toMatchObject({ salesMinor: 0, profitMinor: null });
  expect(results.totalProfitMinor).toBeNull();
});

it("provides the same result for the independent Car Wash report", async () => {
  const results = await getOperatingResults("property", start, end, "CAR_WASH");
  expect(results.rows.map(row => row.key)).toEqual(["CAR_WASH"]);
  expect(results.totalProfitMinor).toBe(530000);
});
