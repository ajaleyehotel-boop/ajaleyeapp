import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  findFollowUp: vi.fn(),
  findEmployee: vi.fn(),
  pinAttempt: vi.fn(),
  issueProof: vi.fn(),
}));

vi.mock("@/lib/staff-access", () => ({ getStaffContext: mocks.context }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  cashHandoverAction: { findFirst: mocks.findFollowUp },
  user: { findFirst: mocks.findEmployee },
} }));
vi.mock("@/lib/staff-pin", () => ({ fourDigitPin: /^\d{4}$/ }));
vi.mock("@/lib/staff-pin-attempt", () => ({ verifyStaffPinAttempt: mocks.pinAttempt }));
vi.mock("@/lib/handover-followup-verification", () => ({ issueHandoverFollowUpProof: mocks.issueProof }));

import { POST } from "./route";

const request = (body: unknown = { requestId: "request-1", staffId: "st-024", pin: "4826", deviceId: "device-1" }) => new Request("http://localhost/api/staff/handover-followups/verification", { method: "POST", body: JSON.stringify(body) });
const followUp = { id: "request-1", handover: { id: "handover-1", cashierId: "cashier-1", posAccountId: "pos-1" } };

describe("handover follow-up staff verification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.context.mockResolvedValue({ user: { id: "pos-1", propertyId: "hotel-1" } });
    mocks.findFollowUp.mockResolvedValue(followUp);
    mocks.findEmployee.mockResolvedValue({ id: "cashier-1", permissions: ["order.create"] });
    mocks.pinAttempt.mockResolvedValue({ status: "VALID", pinVersion: 4 });
    mocks.issueProof.mockResolvedValue("signed-follow-up-proof");
  });

  it("requires the signed-in POS that owns the handover", async () => {
    mocks.context.mockResolvedValue(null);
    expect((await POST(request())).status).toBe(403);
    mocks.context.mockResolvedValue({ user: { id: "other-pos", propertyId: "hotel-1" } });
    expect((await POST(request())).status).toBe(403);
    expect(mocks.findEmployee).not.toHaveBeenCalled();
  });

  it("atomically verifies the recorded cashier and binds the proof to the returned PIN version", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(mocks.findEmployee).toHaveBeenCalledWith({
      where: { id: "cashier-1", staffId: "ST-024", propertyId: "hotel-1", active: true, role: { in: ["STAFF", "MANAGER"] } },
      select: { id: true, permissions: true },
    });
    expect(mocks.pinAttempt).toHaveBeenCalledWith("cashier-1", "4826");
    expect(mocks.issueProof).toHaveBeenCalledWith({ employeeId: "cashier-1", propertyId: "hotel-1", requestId: "request-1", handoverId: "handover-1", posAccountId: "pos-1", deviceId: "device-1", pinVersion: 4 });
    expect(await response.json()).toEqual({ token: "signed-follow-up-proof", expiresIn: 300 });
  });

  it.each(["INVALID", "LOCKED"] as const)("does not issue a proof after an atomic %s PIN result", async status => {
    mocks.pinAttempt.mockResolvedValue({ status });
    const response = await POST(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Verification failed." });
    expect(mocks.issueProof).not.toHaveBeenCalled();
  });

  it("never accepts a shared POS identity as the responsible cashier", async () => {
    mocks.findEmployee.mockResolvedValue({ id: "cashier-1", permissions: ["pos.login"] });
    expect((await POST(request())).status).toBe(403);
    expect(mocks.pinAttempt).not.toHaveBeenCalled();
  });
});
