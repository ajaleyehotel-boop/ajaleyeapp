import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { summarizeLodgingBalances } from "./order-debtors";

it("shows part-paid stays before debt registration and combines lodging charges by reservation", () => {
  const reservation = {
    id: "stay", reference: "RES-1", status: "CHECKED_IN",
    guest: { name: "Test Guest", phone: null }, room: { number: "101", displayName: null },
  };
  const payment = { method: "CASH", status: "RECORDED", amountMinor: 500000n, refunds: [] };
  const bill = { totalMinor: 2000000n, refunds: [], payments: [payment], debt: null, reservation };
  const paidCharge = { ...bill, totalMinor: 500000n };
  expect(summarizeLodgingBalances([bill, paidCharge])).toMatchObject([
    { id: "stay", charged: 2500000, paid: 1000000, balance: 1500000, promisedDate: null },
  ]);
  expect(summarizeLodgingBalances([paidCharge])).toEqual([]);
});
