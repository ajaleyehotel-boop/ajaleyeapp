import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  outlet: vi.fn(),
  transaction: vi.fn(),
  lock: vi.fn(),
  existing: vi.fn(),
  createUser: vi.fn(),
  audit: vi.fn(),
  deliver: vi.fn(),
}));

vi.mock("@/lib/authorization", () => ({ requireManagerOperationalAccess: mocks.authorize, authorizationStatus: () => undefined }));
vi.mock("@/lib/staff-pin-reset", () => ({ deliverStaffPinLink: mocks.deliver }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  outlet: { findFirst: mocks.outlet, findMany: vi.fn() },
  $transaction: mocks.transaction,
} }));

import { POST } from "./route";

const request = (overrides: Record<string, unknown> = {}) => new Request("http://localhost/api/staff-administration", {
  method: "POST",
  body: JSON.stringify({ name: "Tunde Adebayo", email: "tunde@example.test", outletId: "restaurant-1", duty: "KITCHEN", ...overrides }),
});

describe("name-based Staff ID registration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorize.mockResolvedValue({ id: "manager-1", propertyId: "hotel-1" });
    mocks.outlet.mockResolvedValue({ id: "restaurant-1", type: "RESTAURANT" });
    mocks.lock.mockResolvedValue([{ pg_advisory_xact_lock: null }]);
    mocks.existing.mockResolvedValue([]);
    mocks.createUser.mockImplementation(async ({ data }) => ({ id: "staff-1", name: data.name, email: data.email, staffId: data.staffId }));
    mocks.audit.mockResolvedValue({});
    mocks.transaction.mockImplementation(async callback => callback({
      $executeRaw: mocks.lock,
      user: { findMany: mocks.existing, create: mocks.createUser },
      auditLog: { create: mocks.audit },
    }));
    mocks.deliver.mockResolvedValue("reset-1");
  });

  it("derives a letters-only Staff ID of at most five characters and reports the actual ID", async () => {
    const response = await POST(request({ staffId: "CLIENT-CANNOT-CHOOSE" }));
    expect(response.status).toBe(201);
    expect(mocks.lock).toHaveBeenCalledOnce();
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ staffId: "TUNAD" }) }));
    const body = await response.json();
    expect(body).toMatchObject({ staff: { staffId: "TUNAD" }, emailSent: true });
    expect(body.message).toContain("Staff ID TUNAD");
    expect(body.staff.staffId).toMatch(/^[A-Z]{2,5}$/);
  });

  it("chooses another letters-only name combination while holding the registration lock", async () => {
    mocks.existing.mockResolvedValue([{ staffId: "TUNAD", email: "other@example.test" }]);
    const response = await POST(request());
    expect(response.status).toBe(201);
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ staffId: "TUADE" }) }));
  });

  it("rejects a duplicate email without creating an account or sending a PIN email", async () => {
    mocks.existing.mockResolvedValue([{ staffId: "OTHER", email: "tunde@example.test" }]);
    const response = await POST(request());
    expect(response.status).toBe(409);
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(mocks.deliver).not.toHaveBeenCalled();
  });
});
