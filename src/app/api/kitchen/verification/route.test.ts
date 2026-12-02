import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  findEmployee: vi.fn(),
  pinAttempt: vi.fn(),
  issue: vi.fn(),
}));

vi.mock("@/lib/kitchen-access", () => ({ getKitchenContext: mocks.context }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findFirst: mocks.findEmployee } } }));
vi.mock("@/lib/staff-pin", () => ({ fourDigitPin: /^\d{4}$/ }));
vi.mock("@/lib/staff-pin-attempt", () => ({ verifyStaffPinAttempt: mocks.pinAttempt }));
vi.mock("@/lib/kitchen-verification", () => ({ issueKitchenVerification: mocks.issue }));

import { POST } from "./route";

const request = (body: unknown = { staffId: "kit-007", pin: "0427", deviceId: "kitchen-device" }) => new Request("http://localhost/api/kitchen/verification", { method: "POST", body: JSON.stringify(body) });
const station = { station: { id: "station-1", propertyId: "hotel-1", staffId: "KIT-01", permissions: ["kitchen.station"] }, outlet: { id: "restaurant-1", name: "Restaurant" } };
const employee = { id: "cook-1", name: "Kitchen One", staffId: "KIT-007" };

describe("Kitchen Station employee verification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.context.mockResolvedValue(station);
    mocks.findEmployee.mockResolvedValue(employee);
    mocks.pinAttempt.mockResolvedValue({ status: "VALID", pinVersion: 3 });
    mocks.issue.mockResolvedValue("signed-kitchen-proof");
  });

  it("requires a signed-in Kitchen Station", async () => {
    mocks.context.mockResolvedValue(null);
    expect((await POST(request())).status).toBe(403);
    expect(mocks.findEmployee).not.toHaveBeenCalled();
  });

  it("accepts exactly four PIN digits", async () => {
    expect((await POST(request({ staffId: "KIT-007", pin: "427", deviceId: "kitchen-device" }))).status).toBe(400);
    expect(mocks.findEmployee).not.toHaveBeenCalled();
  });

  it("scopes the cook lookup and returns a station-bound five-minute proof", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(mocks.findEmployee).toHaveBeenCalledWith({
      where: {
        staffId: "KIT-007",
        propertyId: "hotel-1",
        active: true,
        role: { in: ["STAFF", "MANAGER"] },
        OR: [{ permissions: { has: "kitchen.record_production" } }, { permissions: { has: "*" } }],
        NOT: { permissions: { hasSome: ["pos.login", "kitchen.station"] } },
        outlets: { some: { outletId: "restaurant-1", outlet: { propertyId: "hotel-1" } } },
      },
      select: { id: true, name: true, staffId: true },
    });
    expect(mocks.pinAttempt).toHaveBeenCalledWith("cook-1", "0427");
    expect(mocks.issue).toHaveBeenCalledWith({ employeeId: "cook-1", stationAccountId: "station-1", propertyId: "hotel-1", deviceId: "kitchen-device", pinVersion: 3 });
    expect(await response.json()).toMatchObject({ token: "signed-kitchen-proof", employee: { id: "cook-1", name: "Kitchen One", staffId: "KIT-007" } });
  });

  it("uses an isolated PIN lock counter and a generic credential error", async () => {
    mocks.pinAttempt.mockResolvedValue({ status: "INVALID" });
    const response = await POST(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Staff ID or PIN is incorrect or temporarily unavailable." });
    expect(mocks.issue).not.toHaveBeenCalled();
  });

  it("does not issue proof after an atomic failed PIN attempt", async () => {
    mocks.pinAttempt.mockResolvedValue({ status: "INVALID" });
    const response = await POST(request());
    expect(response.status).toBe(403);
    expect(mocks.issue).not.toHaveBeenCalled();
  });

  it("does not verify a temporarily locked PIN", async () => {
    mocks.pinAttempt.mockResolvedValue({ status: "LOCKED" });
    const response = await POST(request());
    expect(response.status).toBe(429);
    expect(mocks.issue).not.toHaveBeenCalled();
  });
});
