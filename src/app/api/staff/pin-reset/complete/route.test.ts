import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findToken: vi.fn(),
  tokenUpdateMany: vi.fn(),
  userUpdateMany: vi.fn(),
  auditCreate: vi.fn(),
  transaction: vi.fn(),
  hashPin: vi.fn(),
  hashToken: vi.fn(),
}));

vi.mock("@/lib/staff-pin", () => ({ fourDigitPin: /^\d{4}$/, hashStaffTransactionPin: mocks.hashPin }));
vi.mock("@/lib/staff-pin-reset", () => ({ hashStaffPinResetToken: mocks.hashToken }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  staffPinResetToken: { findUnique: mocks.findToken },
  $transaction: mocks.transaction,
} }));

import { POST } from "./route";

const rawToken = "t".repeat(43);
const request = (body: unknown = { token: rawToken, pin: "4826", confirmPin: "4826" }) => new Request("http://localhost/api/staff/pin-reset/complete", { method: "POST", body: JSON.stringify(body) });
const validRow = () => ({
  id: "reset-1",
  propertyId: "hotel-1",
  userId: "staff-1",
  usedAt: null,
  revokedAt: null,
  expiresAt: new Date(Date.now() + 10 * 60_000),
  deliveryStatus: "SENT",
  user: { id: "staff-1", propertyId: "hotel-1", active: true, role: "STAFF", permissions: ["order.create"] },
});

describe("complete staff PIN reset", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hashToken.mockReturnValue("token-digest");
    mocks.hashPin.mockResolvedValue("peppered-bcrypt-pin-hash");
    mocks.findToken.mockResolvedValue(validRow());
    mocks.tokenUpdateMany.mockResolvedValue({ count: 1 });
    mocks.userUpdateMany.mockResolvedValue({ count: 1 });
    mocks.auditCreate.mockResolvedValue({});
    mocks.transaction.mockImplementation(async (callback: (transaction: unknown) => unknown) => callback({
      staffPinResetToken: { updateMany: mocks.tokenUpdateMany },
      user: { updateMany: mocks.userUpdateMany },
      auditLog: { create: mocks.auditCreate },
    }));
  });

  it("requires the same exact four-digit PIN twice", async () => {
    expect((await POST(request({ token: rawToken, pin: "482", confirmPin: "482" }))).status).toBe(400);
    const mismatch = await POST(request({ token: rawToken, pin: "4826", confirmPin: "4827" }));
    expect(mismatch.status).toBe(400);
    expect(await mismatch.json()).toEqual({ error: "The PINs do not match." });
    expect(mocks.findToken).not.toHaveBeenCalled();
  });

  it("looks up only the digest of the one-time link token", async () => {
    await POST(request());
    expect(mocks.hashToken).toHaveBeenCalledWith(rawToken);
    expect(mocks.findToken).toHaveBeenCalledWith(expect.objectContaining({ where: { tokenHash: "token-digest" } }));
  });

  it.each([
    ["expired", { expiresAt: new Date(Date.now() - 1) }],
    ["used", { usedAt: new Date() }],
    ["revoked", { revokedAt: new Date() }],
    ["failed delivery", { deliveryStatus: "FAILED" }],
    ["inactive employee", { user: { ...validRow().user, active: false } }],
    ["POS account", { user: { ...validRow().user, permissions: ["pos.login"] } }],
    ["Kitchen Station account", { user: { ...validRow().user, permissions: ["kitchen.station"] } }],
    ["cross-property subject", { user: { ...validRow().user, propertyId: "other-hotel" } }],
  ])("rejects an %s reset row with the same generic error", async (_label, change) => {
    mocks.findToken.mockResolvedValue({ ...validRow(), ...change });
    const response = await POST(request());
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "This reset link is invalid or expired." });
    expect(mocks.hashPin).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("atomically consumes the link, replaces the hash, clears the lock, and invalidates old proofs", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(mocks.tokenUpdateMany).toHaveBeenNthCalledWith(1, { where: { id: "reset-1", usedAt: null, revokedAt: null, expiresAt: { gt: expect.any(Date) }, deliveryStatus: "SENT" }, data: { usedAt: expect.any(Date) } });
    expect(mocks.userUpdateMany).toHaveBeenCalledWith({
      where: { id: "staff-1", propertyId: "hotel-1", active: true, role: { in: ["STAFF", "MANAGER"] }, NOT: { permissions: { hasSome: ["pos.login", "kitchen.station"] } } },
      data: { transactionPinHash: "peppered-bcrypt-pin-hash", pinFailedAttempts: 0, pinLockedUntil: null, pinUpdatedAt: expect.any(Date), transactionPinVersion: { increment: 1 } },
    });
    expect(mocks.tokenUpdateMany).toHaveBeenNthCalledWith(2, { where: { userId: "staff-1", id: { not: "reset-1" }, usedAt: null, revokedAt: null }, data: { revokedAt: expect.any(Date) } });
    expect(mocks.auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "RESET_STAFF_PIN", entityId: "staff-1", after: { resetTokenId: "reset-1", actionProofsInvalidated: true } }) });
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  });

  it("rejects a replay or concurrent second claim before changing the employee", async () => {
    mocks.tokenUpdateMany.mockResolvedValueOnce({ count: 0 });
    const response = await POST(request());
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "This reset link is invalid or expired." });
    expect(mocks.userUpdateMany).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it("never returns or audits the raw PIN or reset link token", async () => {
    const response = await POST(request());
    const responseText = JSON.stringify(await response.json());
    const databaseWrites = JSON.stringify([mocks.tokenUpdateMany.mock.calls, mocks.userUpdateMany.mock.calls, mocks.auditCreate.mock.calls]);
    expect(responseText).not.toContain("4826");
    expect(responseText).not.toContain(rawToken);
    expect(databaseWrites).not.toContain("4826");
    expect(databaseWrites).not.toContain(rawToken);
  });
});
