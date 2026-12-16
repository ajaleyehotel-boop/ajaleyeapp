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
  update: vi.fn(),
  revokeTokens: vi.fn(),
}));

vi.mock("@/lib/authorization", () => ({ requireManagerOperationalAccess: mocks.authorize, authorizationStatus: () => undefined }));
vi.mock("@/lib/staff-pin-reset", () => ({ deliverStaffPinLink: mocks.deliver }));
vi.mock("@/lib/staff-pin-email", () => ({ staffPinEmailIsConfigured: () => false }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  outlet: { findFirst: mocks.outlet, findMany: vi.fn() },
  $transaction: mocks.transaction,
} }));

import { DELETE, POST } from "./route";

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
      user: { findMany: mocks.existing, create: mocks.createUser, updateMany: mocks.update },
      staffPinResetToken: { updateMany: mocks.revokeTokens },
      accountPasswordResetToken: { updateMany: mocks.revokeTokens },
      auditLog: { create: mocks.audit },
    }));
    mocks.deliver.mockResolvedValue("reset-1");
    mocks.update.mockResolvedValue({ count: 1 });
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
  it("rejects a reserved owner address on employee registration", async () => {
    expect((await POST(request({ email: "emini_akin@yahoo.com" }))).status).toBe(409);
    expect(mocks.createUser).not.toHaveBeenCalled();
  });
  it("reports an employee saved separately from a failed email", async () => {
    mocks.deliver.mockRejectedValueOnce(new Error("SMTP unavailable"));
    const response = await POST(request());
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ staff: { staffId: "TUNAD" }, emailSent: false });
  });
  it("combines reception, room service and bar duties under one employee PIN", async () => {
    mocks.outlet.mockResolvedValueOnce({id:"hotel",type:"HOTEL"}).mockResolvedValueOnce({id:"bar",type:"BAR"});
    const response=await POST(request({assignments:[
      {outletId:"hotel",duty:"RECEPTION"},{outletId:"hotel",duty:"ROOM_SERVICE"},{outletId:"bar",duty:"INDOOR_BAR_POS"},
    ]}));
    expect(response.status).toBe(201);
    expect(mocks.createUser).toHaveBeenCalledOnce();
    expect(mocks.deliver).toHaveBeenCalledOnce();
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({
      permissions:expect.arrayContaining(["reservation.manage","order.create","payment.indoor_bar"]),
      outlets:{create:[{outletId:"hotel"},{outletId:"bar"}]},
    })}));
  });
  it("rejects adding kitchen to a multifunction employee registration", async () => {
    const response=await POST(request({assignments:[
      {outletId:"restaurant-1",duty:"KITCHEN"},{outletId:"hotel",duty:"ROOM_SERVICE"},
    ]}));
    expect(response.status).toBe(400);
    expect(mocks.createUser).not.toHaveBeenCalled();
  });
  it("lets a manager revoke only an active employee and invalidates credentials and links", async () => {
    const response = await DELETE(new Request("http://localhost/api/staff-administration", {
      method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: "employee-1" }),
    }));
    expect(response.status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "employee-1", propertyId: "hotel-1", role: "STAFF", active: true, NOT: { permissions: { hasSome: ["pos.login", "kitchen.station", "car-wash.station"] } } }),
      data: expect.objectContaining({ active: false, transactionPinHash: null, transactionPinVersion: { increment: 1 }, passwordVersion: { increment: 1 } }),
    }));
    expect(mocks.revokeTokens).toHaveBeenCalledTimes(2);
  });
});
