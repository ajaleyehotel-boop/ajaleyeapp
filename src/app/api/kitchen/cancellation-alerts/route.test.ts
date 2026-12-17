import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  context: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), upsert: vi.fn(),
}));
vi.mock("@/lib/kitchen-access", () => ({ getKitchenContext: mocks.context }));
vi.mock("@/lib/prisma", () => ({ prisma: { auditLog: {
  findMany: mocks.findMany, findFirst: mocks.findFirst, upsert: mocks.upsert,
} } }));

import { GET, POST } from "./route";

const request = (id: string) => new Request("http://localhost/api/kitchen/cancellation-alerts", {
  method: "POST", body: JSON.stringify({ id }),
});

describe("Kitchen cancellation alerts", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.context.mockResolvedValue({ station: { id: "kitchen", propertyId: "hotel" } });
  });

  it("lists outstanding cancellations for the signed-in property and station", async () => {
    mocks.findMany.mockResolvedValueOnce([{ entityId: "already-attended" }]).mockResolvedValueOnce([
      { id: "cancel-1", action: "CANCEL_ORDER", after: { orderReference: "ORD-01", reason: "Private" } },
    ]);
    expect(await (await GET()).json()).toEqual({
      alerts: [{ id: "cancel-1", reference: "ORD-01", wholeOrder: true }],
    });
    expect(mocks.findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: expect.objectContaining({ propertyId: "hotel", userId: "kitchen" }),
    }));
    expect(mocks.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({
        propertyId: "hotel", after: { path: ["notifyKitchen"], equals: true },
        id: { notIn: ["already-attended"] },
      }),
    }));
  });

  it("persists an acknowledgement against the same station and alert on retries", async () => {
    mocks.findFirst.mockResolvedValue({ id: "cancel-1" });
    for (let attempt = 0; attempt < 2; attempt++) expect((await POST(request("cancel-1"))).status).toBe(200);
    expect(mocks.upsert).toHaveBeenCalledTimes(2);
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "kitchen-cancellation:kitchen:cancel-1" },
      create: expect.objectContaining({ propertyId: "hotel", userId: "kitchen", entityId: "cancel-1" }),
    }));
  });

  it("rejects acknowledgement of an alert outside the signed-in property", async () => {
    mocks.findFirst.mockResolvedValue(null);
    expect((await POST(request("other-hotel-alert"))).status).toBe(404);
    expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ propertyId: "hotel", id: "other-hotel-alert" }),
    }));
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});
