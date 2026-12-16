import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ find: vi.fn(), token: vi.fn(), attempt: vi.fn(), transaction: vi.fn(), update: vi.fn(), claim: vi.fn(), revoke: vi.fn(), audit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("bcryptjs", () => ({ hash: vi.fn(async () => "new-hash"), compare: vi.fn(async () => false) }));
vi.mock("@/lib/account-password-attempt", () => ({ verifyAccountPasswordAttempt: mocks.attempt }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findFirst: mocks.find }, accountPasswordResetToken: { findUnique: mocks.token }, $transaction: mocks.transaction } }));
import { changeAccountPassword, completeAccountPasswordReset } from "@/lib/account-password";
import { accountCanUsePortal, newAccountPassword } from "@/lib/account-password-policy";
const user = { id: "u", propertyId: "p", role: "MANAGER", staffId: "ADAMA", permissions: [], active: true, passwordHash: "old-hash", passwordVersion: 4 };
describe("pre-login account password replacement", () => {
  beforeEach(() => {
    vi.clearAllMocks(); mocks.find.mockResolvedValue(user); mocks.attempt.mockResolvedValue({ status: "VALID" }); mocks.update.mockResolvedValue({ count: 1 }); mocks.claim.mockResolvedValue({ count: 1 });
    mocks.transaction.mockImplementation(async fn => fn({ user: { updateMany: mocks.update }, accountPasswordResetToken: { updateMany: mocks.revoke }, auditLog: { create: mocks.audit } }));
  });
  it("requires the correct current password and uses version/hash guards", async () => {
    expect(await changeAccountPassword({ identifier: "manager@example.test", portal: "manager", currentPassword: "OldPassword!8", password: "028419" })).toBe(true);
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ passwordVersion: 4, passwordHash: "old-hash", active: true }), data: expect.objectContaining({ passwordChangeRequired: false, passwordVersion: { increment: 1 } }) }));
    expect(mocks.audit.mock.calls[0][0].data).not.toHaveProperty("password");
  });
  it("replaces the six-digit temporary manager password with a different six-digit password", async () => {
    expect(await changeAccountPassword({ identifier: "ADAMA", portal: "manager", currentPassword: "001234", password: "065432" })).toBe(true);
    expect(mocks.attempt).toHaveBeenCalledWith(user.id, "001234", 1);
    expect(await changeAccountPassword({ identifier: "ADAMA", portal: "manager", currentPassword: "001234", password: "5432" })).toBe(false);
  });
  it("rejects wrong/locked attempts, same passwords, and cross-portal accounts", async () => {
    mocks.attempt.mockResolvedValue({ status: "LOCKED" });
    expect(await changeAccountPassword({ identifier: "x", portal: "manager", currentPassword: "OldPassword!8", password: "028419" })).toBe(false);
    expect(await changeAccountPassword({ identifier: "x", portal: "manager", currentPassword: "039529", password: "039529" })).toBe(false);
    expect(await changeAccountPassword({ identifier: "x", portal: "owner", currentPassword: "OldPassword!8", password: "028419" })).toBe(false);
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("rejects concurrent account changes without claiming success", async () => {
    mocks.update.mockResolvedValue({ count: 0 });
    expect(await changeAccountPassword({ identifier: "x", portal: "manager", currentPassword: "OldPassword!8", password: "028419" })).toBe(false);
    expect(mocks.revoke).not.toHaveBeenCalled();
  });
  it.each(["expired", "used", "revoked", "failed-delivery", "old-version", "inactive"])("rejects %s email links", async kind => {
    mocks.token.mockResolvedValue({ id: "t", userId: "u", user: { ...user, active: kind !== "inactive" }, usedAt: kind === "used" ? new Date() : null, revokedAt: kind === "revoked" ? new Date() : null, expiresAt: new Date(Date.now() + (kind === "expired" ? -60000 : 60000)), deliveryStatus: kind === "failed-delivery" ? "FAILED" : "SENT", passwordVersion: kind === "old-version" ? 3 : 4 });
    expect(await completeAccountPasswordReset("private-reset-token", "028419")).toBe(false);
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("claims a valid email link once, clears lockout and revokes other links", async () => {
    mocks.token.mockResolvedValue({ id: "t", userId: "u", user, usedAt: null, revokedAt: null, expiresAt: new Date(Date.now() + 60000), deliveryStatus: "SENT", passwordVersion: 4 });
    mocks.transaction.mockImplementation(async fn => fn({ user: { updateMany: mocks.update }, accountPasswordResetToken: { updateMany: vi.fn().mockResolvedValueOnce({ count: 1 }).mockImplementation(mocks.revoke) }, auditLog: { create: mocks.audit } }));
    expect(await completeAccountPasswordReset("private-reset-token", "028419")).toBe(true);
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ failedLogins: 0, lockedUntil: null }) }));
    expect(mocks.revoke).toHaveBeenCalled();
  });
  it("requires numeric passwords and isolates station roles", () => {
    expect(newAccountPassword.safeParse("weak").success).toBe(false);
    expect(newAccountPassword.safeParse("028419").success).toBe(true);
    expect(newAccountPassword.safeParse("Aa1!" + "é".repeat(40)).success).toBe(false);
    expect(accountCanUsePortal({ role: "STAFF", staffId: "RCP-01", permissions: ["pos.login"] }, "owner")).toBe(false);
    expect(accountCanUsePortal({ role: "STAFF", staffId: "KIT-01", permissions: ["kitchen.station"] }, "staff")).toBe(false);
  });
});
