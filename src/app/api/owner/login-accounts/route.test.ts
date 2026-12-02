import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ owner: vi.fn(), transaction: vi.fn(), unique: vi.fn(), first: vi.fn(), many: vi.fn(), create: vi.fn(), update: vi.fn(), audit: vi.fn(), revoke: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("bcryptjs", () => ({ hash: vi.fn(async () => "hashed-temporary-password") }));
vi.mock("@/lib/authorization", () => ({ requireOwnerFinancialAccess: mocks.owner, authorizationStatus: () => 403 }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction, user: { findMany: mocks.many } } }));
import { POST } from "@/app/api/owner/login-accounts/route";
const request = (body: object) => new Request("https://hotel.example/api/owner/login-accounts", { method: "POST", headers: { "Content-Type": "application/json", origin: "https://hotel.example" }, body: JSON.stringify(body) });
describe("owner-managed initial logins", () => {
  beforeEach(() => {
    vi.clearAllMocks(); mocks.owner.mockResolvedValue({ id: "owner", propertyId: "property" }); mocks.unique.mockResolvedValue(null); mocks.many.mockResolvedValue([]);
    mocks.create.mockResolvedValue({ id: "manager", email: "ada@example.test", staffId: "ADAMA", role: "MANAGER", name: "Ada Manager", passwordChangeRequired: true });
    mocks.transaction.mockImplementation(async fn => fn({ $executeRaw: vi.fn(), user: { findUnique: mocks.unique, findMany: mocks.many, findFirst: mocks.first, create: mocks.create, update: mocks.update }, outlet: { findMany: vi.fn().mockResolvedValue([{ id: "outlet" }]) }, accountPasswordResetToken: { updateMany: mocks.revoke }, auditLog: { create: mocks.audit } }));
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
    mocks.first.mockResolvedValue({ id: "station", staffId: "RCP-01", role: "STAFF" });
    mocks.update.mockResolvedValue({ id: "station", staffId: "RCP-01", role: "STAFF" });
    expect((await POST(request({ kind: "station", stationId: "RCP-01", recoveryEmail: "hotel@example.test" }))).status).toBe(201);
    expect(mocks.first).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ propertyId: "property", role: "STAFF", staffId: "RCP-01" }) }));
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ accountRecoveryEmail: "hotel@example.test", passwordChangeRequired: true, passwordVersion: { increment: 1 } }) }));
  });
  it("rejects arbitrary station identifiers", async () => {
    expect((await POST(request({ kind: "station", stationId: "other-property-station", recoveryEmail: "hotel@example.test" }))).status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
