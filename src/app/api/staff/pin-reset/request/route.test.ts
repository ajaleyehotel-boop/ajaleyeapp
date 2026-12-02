import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  kitchenContext: vi.fn(),
  emailConfigured: vi.fn(),
  deliver: vi.fn(),
  transaction: vi.fn(),
  lock: vi.fn(),
  auditCount: vi.fn(),
  auditCreate: vi.fn(),
  findUser: vi.fn(),
}));

vi.mock("@/lib/staff-access", () => ({ getStaffContext: mocks.context }));
vi.mock("@/lib/kitchen-access", () => ({ getKitchenContext: mocks.kitchenContext }));
vi.mock("@/lib/staff-pin-email", () => ({ staffPinEmailIsConfigured: mocks.emailConfigured }));
vi.mock("@/lib/staff-pin-reset", () => ({
  deliverStaffPinLink: mocks.deliver,
  staffPinEmailUnavailable: "Email unavailable.",
  staffPinResetMessage: "If an active staff account matches, a private reset link will be sent to its registered email.",
}));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));

import { POST } from "./route";

const request = (body: unknown = { staffId: "st-024" }) => new Request("http://localhost/api/staff/pin-reset/request", { method: "POST", body: JSON.stringify(body) });
const genericMessage = "If an active staff account matches, a private reset link will be sent to its registered email.";
const transactionClient = () => ({
  $executeRaw: mocks.lock,
  auditLog: { count: mocks.auditCount, create: mocks.auditCreate },
  user: { findFirst: mocks.findUser },
});
type TransactionClient = ReturnType<typeof transactionClient>;
type TransactionCallback = (transaction: TransactionClient) => Promise<unknown>;

describe("staff PIN reset request", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.context.mockResolvedValue({ user: { id: "pos-1", propertyId: "hotel-1", staffId: "RCP-01", permissions: ["pos.login"] } });
    mocks.kitchenContext.mockResolvedValue(null);
    mocks.emailConfigured.mockReturnValue(true);
    mocks.lock.mockResolvedValue([]);
    mocks.auditCount.mockResolvedValue(0);
    mocks.auditCreate.mockResolvedValue({});
    mocks.findUser.mockResolvedValue({ id: "staff-1", email: "staff@example.test", name: "Staff One" });
    mocks.transaction.mockImplementation((callback: TransactionCallback) => callback(transactionClient()));
    mocks.deliver.mockResolvedValue("reset-row-1");
  });

  it("requires a registered shared POS or Kitchen Station context", async () => {
    mocks.context.mockResolvedValue({ user: { id: "staff-1", propertyId: "hotel-1", staffId: "ST-024", permissions: [] } });
    expect((await POST(request())).status).toBe(403);
    expect(mocks.findUser).not.toHaveBeenCalled();
  });

  it("requires configured email delivery before accepting requests", async () => {
    mocks.emailConfigured.mockReturnValue(false);
    const response = await POST(request());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Email unavailable." });
    expect(mocks.findUser).not.toHaveBeenCalled();
  });

  it("normalizes and scopes the employee lookup to the same property and excludes POS identities", async () => {
    const response = await POST(request());
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ message: genericMessage });
    expect(mocks.findUser).toHaveBeenCalledWith({
      where: { propertyId: "hotel-1", staffId: "ST-024", active: true, role: { in: ["STAFF", "MANAGER"] }, NOT: { permissions: { hasSome: ["pos.login", "kitchen.station"] } } },
      select: { id: true, email: true, name: true },
    });
    expect(mocks.deliver).toHaveBeenCalledWith({ propertyId: "hotel-1", user: { id: "staff-1", email: "staff@example.test", name: "Staff One" }, requestedByPosId: "pos-1", mode: "reset" });
  });

  it("lets the Kitchen Station reset only a Kitchen-authorized employee assigned to its outlet", async () => {
    mocks.context.mockResolvedValue(null);
    mocks.kitchenContext.mockResolvedValue({ station: { id: "kitchen-station-1", propertyId: "hotel-1" }, outlet: { id: "restaurant-1" } });
    const response = await POST(request());
    expect(response.status).toBe(202);
    expect(mocks.findUser).toHaveBeenCalledWith({
      where: {
        propertyId: "hotel-1",
        staffId: "ST-024",
        active: true,
        role: { in: ["STAFF", "MANAGER"] },
        NOT: { permissions: { hasSome: ["pos.login", "kitchen.station"] } },
        OR: [{ permissions: { has: "kitchen.record_production" } }, { permissions: { has: "*" } }],
        outlets: { some: { outletId: "restaurant-1" } },
      },
      select: { id: true, email: true, name: true },
    });
    expect(mocks.deliver).toHaveBeenCalledWith({ propertyId: "hotel-1", user: { id: "staff-1", email: "staff@example.test", name: "Staff One" }, requestedByPosId: "kitchen-station-1", mode: "reset" });
  });

  it("returns the generic response and sends no email when a Kitchen target is absent, unauthorized, or in another outlet", async () => {
    mocks.context.mockResolvedValue(null);
    mocks.kitchenContext.mockResolvedValue({ station: { id: "kitchen-station-1", propertyId: "hotel-1" }, outlet: { id: "restaurant-1" } });
    mocks.findUser.mockResolvedValue(null);
    const response = await POST(request());
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ message: genericMessage });
    expect(mocks.deliver).not.toHaveBeenCalled();
  });

  it("returns the identical public response for an unknown or cross-property employee", async () => {
    const known = await POST(request());
    mocks.findUser.mockResolvedValueOnce(null);
    const unknown = await POST(request({ staffId: "OTHER-999" }));
    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(await known.json()).toEqual(await unknown.json());
    expect(mocks.deliver).toHaveBeenCalledTimes(1);
  });

  it("serializes throttling and applies the requester-wide limit without looking up or emailing a target", async () => {
    mocks.auditCount.mockResolvedValue(10);
    const response = await POST(request());
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ message: genericMessage });
    expect(mocks.findUser).not.toHaveBeenCalled();
    expect(mocks.deliver).not.toHaveBeenCalled();
    expect(mocks.lock).toHaveBeenCalledOnce();
    expect(mocks.auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ status: "Rate Limited" }) });
  });

  it("applies employee throttling with the same generic response", async () => {
    mocks.auditCount.mockResolvedValueOnce(0).mockResolvedValueOnce(1).mockResolvedValueOnce(1).mockResolvedValueOnce(1);
    const response = await POST(request());
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ message: genericMessage });
    expect(mocks.deliver).not.toHaveBeenCalled();
    expect(mocks.auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ status: "Rate Limited", entityId: "staff-1" }) });
  });

  it("allows only one delivery when concurrent requests target the same employee", async () => {
    const audits: Array<{ status: string; entityId?: string }> = [];
    let queue = Promise.resolve();
    mocks.transaction.mockImplementation(async (callback: TransactionCallback) => {
      const previous = queue;
      let release: () => void = () => {};
      queue = new Promise<void>(resolve => { release = resolve; });
      await previous;
      try {
        const client: TransactionClient = {
          $executeRaw: mocks.lock,
          user: { findFirst: mocks.findUser },
          auditLog: {
            count: vi.fn().mockImplementation(async ({ where }: { where: { entityId?: string } }) => where.entityId
              ? audits.filter(audit => audit.entityId === where.entityId && audit.status === "Accepted").length
              : audits.length),
            create: vi.fn().mockImplementation(async ({ data }: { data: { status: string; entityId?: string } }) => { audits.push(data); return data; }),
          },
        };
        return await callback(client);
      } finally {
        release();
      }
    });
    const responses = await Promise.all([POST(request()), POST(request())]);
    expect(responses.map(response => response.status)).toEqual([202, 202]);
    expect(mocks.deliver).toHaveBeenCalledTimes(1);
    expect(audits.filter(audit => audit.status === "Accepted")).toHaveLength(1);
    expect(audits.filter(audit => audit.status === "Rate Limited")).toHaveLength(1);
  });

  it("returns the same accepted response when email delivery fails", async () => {
    mocks.deliver.mockRejectedValue(new Error("SMTP rejected"));
    const response = await POST(request());
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ message: genericMessage });
  });

  it("does not place the staff ID, email, PIN, or reset token in the response or audit description", async () => {
    const response = await POST(request({ staffId: "ST-024" }));
    const body = JSON.stringify(await response.json());
    const audit = JSON.stringify(mocks.auditCreate.mock.calls);
    expect(body).not.toContain("ST-024");
    expect(body).not.toContain("staff@example.test");
    expect(audit).not.toContain("ST-024");
    expect(audit).not.toContain("staff@example.test");
    expect(audit).not.toContain("1234");
  });
});
