import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ transaction: vi.fn(), verifyPin: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("@/lib/staff-pin", () => ({ verifyStaffTransactionPin: mocks.verifyPin }));

import { verifyStaffPinAttempt } from "@/lib/staff-pin-attempt";

const employee = { transactionPinHash: "pin-hash", transactionPinVersion: 3, pinFailedAttempts: 0, pinLockedUntil: null as Date | null };

describe("atomic staff PIN attempts", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.verifyPin.mockResolvedValue(true); });

  it("locks the employee row before checking and clears prior failures after success", async () => {
    const lock = vi.fn().mockResolvedValue([{ id: "staff-1" }]), find = vi.fn().mockResolvedValue(employee), update = vi.fn().mockResolvedValue({});
    mocks.transaction.mockImplementation(async callback => callback({ $queryRaw: lock, user: { findUnique: find, update } }));
    await expect(verifyStaffPinAttempt("staff-1", "4826")).resolves.toEqual({ status: "VALID", pinVersion: 3 });
    expect(lock).toHaveBeenCalledBefore(mocks.verifyPin);
    expect(update).toHaveBeenCalledWith({ where: { id: "staff-1" }, data: { pinFailedAttempts: 0, pinLockedUntil: null } });
  });

  it("serializes concurrent failures so parallel guesses reach the lock threshold", async () => {
    mocks.verifyPin.mockResolvedValue(false);
    let state = { ...employee };
    let queue = Promise.resolve();
    mocks.transaction.mockImplementation(async callback => {
      const previous = queue;
      let release = () => {};
      queue = new Promise<void>(resolve => { release = resolve; });
      await previous;
      try {
        return await callback({
          $queryRaw: vi.fn().mockResolvedValue([{ id: "staff-1" }]),
          user: {
            findUnique: vi.fn().mockImplementation(async () => ({ ...state })),
            update: vi.fn().mockImplementation(async ({ data }) => { state = { ...state, ...data }; return state; }),
          },
        });
      } finally { release(); }
    });
    const results = await Promise.all(Array.from({ length: 6 }, () => verifyStaffPinAttempt("staff-1", "0000")));
    expect(results.filter(result => result.status === "INVALID")).toHaveLength(5);
    expect(results.filter(result => result.status === "LOCKED")).toHaveLength(1);
    expect(state.pinFailedAttempts).toBe(5);
    expect(state.pinLockedUntil).toBeInstanceOf(Date);
  });
});
