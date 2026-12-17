import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rows: vi.fn(), update: vi.fn(), transaction: vi.fn(), compare: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("bcryptjs", () => ({ compare: mocks.compare }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));

import { verifyAccountPasswordAttempt } from "@/lib/account-password-attempt";

describe("shared account password attempt locking", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.transaction.mockImplementation(async callback => callback({ $queryRaw: mocks.rows, user: { update: mocks.update } }));
    mocks.rows.mockResolvedValue([{ passwordHash: "hash", failedLogins: 0, lockedUntil: null, active: true }]);
    mocks.compare.mockResolvedValue(false);
    mocks.update.mockResolvedValue({});
  });

  it("locks the row before incrementing a failed attempt", async () => {
    await expect(verifyAccountPasswordAttempt("station-1", "wrong-password")).resolves.toEqual({ status: "INVALID" });
    const query = mocks.rows.mock.calls[0][0] as { sql?: string };
    expect(query.sql).toContain("FOR UPDATE");
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: { failedLogins: 1, lockedUntil: null } }));
  });

  it("locks on the fifth serialized failure and does not compare an already locked account", async () => {
    mocks.rows.mockResolvedValueOnce([{ passwordHash: "hash", failedLogins: 4, lockedUntil: null, active: true }]);
    await expect(verifyAccountPasswordAttempt("station-1", "wrong-password")).resolves.toEqual({ status: "LOCKED" });
    expect(mocks.update.mock.calls[0][0].data.lockedUntil).toBeInstanceOf(Date);
    vi.clearAllMocks();
    mocks.transaction.mockImplementation(async callback => callback({ $queryRaw: mocks.rows, user: { update: mocks.update } }));
    mocks.rows.mockResolvedValue([{ passwordHash: "hash", failedLogins: 5, lockedUntil: new Date(Date.now() + 60_000), active: true }]);
    await expect(verifyAccountPasswordAttempt("station-1", "correct-password")).resolves.toEqual({ status: "LOCKED" });
    expect(mocks.compare).not.toHaveBeenCalled();
  });

  it("clears failures atomically after a valid password", async () => {
    mocks.rows.mockResolvedValueOnce([{ passwordHash: "hash", passwordVersion: 2, failedLogins: 3, lockedUntil: null, active: true }]);
    mocks.compare.mockResolvedValueOnce(true);
    await expect(verifyAccountPasswordAttempt("station-1", "correct-password")).resolves.toEqual({ status: "VALID", passwordVersion: 2 });
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ failedLogins: 0, lockedUntil: null, lastLoginAt: expect.any(Date) }) }));
  });

  it("verifies a manager action against the current account password without recording a login", async () => {
    mocks.rows.mockResolvedValueOnce([{ passwordHash: "hash", passwordVersion: 3, failedLogins: 0, lockedUntil: null, active: true }]);
    mocks.compare.mockResolvedValueOnce(true);
    await expect(verifyAccountPasswordAttempt("manager", "001234", 6, { recordLogin: false }))
      .resolves.toEqual({ status: "VALID", passwordVersion: 3 });
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "manager" }, data: { failedLogins: 0, lockedUntil: null } });
  });
});
