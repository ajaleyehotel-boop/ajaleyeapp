import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ owner: vi.fn(), transaction: vi.fn(), unique: vi.fn(), first: vi.fn(), many: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), audit: vi.fn(), revoke: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("bcryptjs", () => ({ hash: vi.fn(async () => "hashed-temporary-password") }));
vi.mock("@/lib/authorization", () => ({ requireOwnerFinancialAccess: mocks.owner, authorizationStatus: (error: unknown) => error instanceof Error && error.message === "FORBIDDEN" ? 403 : undefined }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction, user: { findMany: mocks.many } } }));
import { DELETE, POST } from "@/app/api/owner/login-accounts/route";
const request = (body: object) => new Request("https://hotel.example/api/owner/login-accounts", { method: "POST", headers: { "Content-Type": "application/json", origin: "https://hotel.example" }, body: JSON.stringify(body) });
describe("owner-managed initial logins", () => {
  beforeEach(() => {
    vi.clearAllMocks(); mocks.owner.mockResolvedValue({ id: "owner", propertyId: "property" }); mocks.unique.mockResolvedValue(null); mocks.many.mockResolvedValue([]);
    mocks.create.mockResolvedValue({ id: "manager", email: "ada@example.test", staffId: "ADAMA", role: "MANAGER", name: "Ada Manager", passwordChangeRequired: true });
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.transaction.mockImplementation(async fn => fn({ $executeRaw: vi.fn(), user: { findUnique: mocks.unique, findMany: mocks.many, findFirst: mocks.first, create: mocks.create, update: mocks.update, updateMany: mocks.updateMany }, outlet: { findMany: vi.fn().mockResolvedValue([{ id: "outlet" }]) }, accountPasswordResetToken: { updateMany: mocks.revoke }, auditLog: { create: mocks.audit } }));
  });
  it("requires owner authority before creating any credential", async () => {
    mocks.owner.mockRejectedValue(new Error("FORBIDDEN"));
    expect((await POST(request({ kind: "manager", name: "Ada Manager", email: "ada@example.test" }))).status).toBe(403);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("creates a manager scoped to the owner property and reveals the temporary password once", async () => {
    const response = await POST(request({ kind: "manager", name: "Ada Manager", email: "ada@example.test", role: "OWNER", propertyId: "attacker-property" }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.temporaryPassword.length).toBeGreaterThan(20);
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ role: "MANAGER", propertyId: "property", passwordChangeRequired: true, passwordHash: "hashed-temporary-password" }) }));
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain(body.temporaryPassword);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it("station reset is constrained to the owner's property and fixed station identity", async () => {
    mocks.first.mockResolvedValue({ id: "station", staffId: "RCP-01", role: "STAFF", active: true });
    mocks.update.mockResolvedValue({ id: "station", staffId: "RCP-01", role: "STAFF" });
    expect((await POST(request({ kind: "station", stationId: "RCP-01", recoveryEmail: "hotel@example.test" }))).status).toBe(201);
    expect(mocks.first).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ propertyId: "property", role: "STAFF", staffId: "RCP-01" }) }));
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ accountRecoveryEmail: "hotel@example.test", passwordChangeRequired: true, passwordVersion: { increment: 1 } }) }));
  });
  it("rejects arbitrary station identifiers", async () => {
    expect((await POST(request({ kind: "station", stationId: "other-property-station", recoveryEmail: "hotel@example.test" }))).status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("only the owner can remove a manager login", async () => {
    mocks.owner.mockRejectedValue(new Error("FORBIDDEN"));
    expect((await DELETE(request({ userId: "manager" }))).status).toBe(403);
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
  it("removes only an active same-property manager and revokes passwords, sessions and recovery links", async () => {
    expect((await DELETE(request({ userId: "manager" }))).status).toBe(200);
    expect(mocks.updateMany).toHaveBeenCalledWith({ where: { id: "manager", propertyId: "property", role: "MANAGER", active: true }, data: expect.objectContaining({ active: false, passwordHash: null, passwordVersion: { increment: 1 }, passwordChangeRequired: true }) });
    expect(mocks.revoke).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "manager", usedAt: null, revokedAt: null } }));
  });
  it("does not mutate another property's manager, an owner, or an absent account", async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });
    expect((await DELETE(request({ userId: "outside-scope" }))).status).toBe(404);
    expect(mocks.revoke).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("cannot reactivate removed managers by reissuing a password", async () => {
    mocks.first.mockResolvedValue({ id: "manager", role: "MANAGER", active: false });
    expect((await POST(request({ kind: "manager-reset", userId: "manager" }))).status).toBe(400);
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
