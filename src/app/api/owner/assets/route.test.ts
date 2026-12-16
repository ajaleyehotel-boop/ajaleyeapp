import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  tx: {
    $executeRaw: vi.fn(),
    assetMovement: { findFirst: vi.fn(), create: vi.fn() },
    assetBalance: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn(), aggregate: vi.fn() },
    propertyAsset: { create: vi.fn() },
  },
}));
vi.mock("@/lib/authorization", () => ({
  requireOwnerFinancialAccess: mocks.access,
  authorizationStatus: (error: Error) => error.message === "FORBIDDEN" ? 403 : null,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { $transaction: (run: (tx: typeof mocks.tx) => unknown) => run(mocks.tx) },
}));

import { POST } from "./route";

function move(overrides: Record<string, unknown> = {}) {
  return POST(new Request("https://hotel.test/api/owner/assets", {
    method: "POST",
    body: JSON.stringify({
      action: "MOVE", requestId: crypto.randomUUID(), entryId: "source", version: 2,
      quantity: 3, location: "Hall", condition: "Usable", reason: "Set up a reception", ...overrides,
    }),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue({ id: "owner", name: "Ajaleye Owner", propertyId: "hotel" });
  mocks.tx.assetBalance.findFirst.mockResolvedValueOnce({
    id: "source", assetId: "chair", version: 2, location: "Reception", condition: "Usable", quantity: 5, asset: { tag: null },
  }).mockResolvedValue(null);
});

it("moves counts between locations and records the owner and reason", async () => {
  expect((await move()).status).toBe(200);
  expect(mocks.tx.assetBalance.findFirst).toHaveBeenNthCalledWith(1, expect.objectContaining({
    where: { id: "source", asset: { propertyId: "hotel" } },
  }));
  expect(mocks.tx.assetBalance.update).toHaveBeenCalledWith({
    where: { id: "source" }, data: { quantity: 2, version: { increment: 1 } },
  });
  expect(mocks.tx.assetBalance.create).toHaveBeenCalledWith({
    data: { assetId: "chair", location: "Hall", condition: "Usable", quantity: 3 },
  });
  expect(mocks.tx.assetMovement.create).toHaveBeenCalledWith({ data: expect.objectContaining({
    actorId: "owner", fromLocation: "Reception", toLocation: "Hall", reason: "Set up a reception",
  }) });
});

it.each([{ quantity: 6 }, { version: 1 }])("rejects an invalid or stale transfer without writing counts", async overrides => {
  expect((await move(overrides)).status).toBe(400);
  expect(mocks.tx.assetBalance.update).not.toHaveBeenCalled();
  expect(mocks.tx.assetBalance.create).not.toHaveBeenCalled();
});

it("rejects a user without owner access", async () => {
  mocks.access.mockRejectedValue(new Error("FORBIDDEN"));
  expect((await move()).status).toBe(403);
  expect(mocks.tx.$executeRaw).not.toHaveBeenCalled();
});

it("does not apply the same operation twice", async () => {
  mocks.tx.assetMovement.findFirst.mockResolvedValue({ id: "previous" });
  expect((await move()).status).toBe(200);
  expect(mocks.tx.assetBalance.update).not.toHaveBeenCalled();
});

it("prevents a tagged asset from being counted in two locations", async () => {
  mocks.tx.assetBalance.findFirst.mockReset().mockResolvedValue({
    id: "source", assetId: "tv", version: 2, location: "Reception", condition: "Usable", quantity: 0, asset: { tag: "TV-01" },
  });
  mocks.tx.assetBalance.aggregate.mockResolvedValue({ _sum: { quantity: 1 } });
  expect((await move({ action: "COUNT", quantity: 1 })).status).toBe(400);
  expect(mocks.tx.assetBalance.update).not.toHaveBeenCalled();
});
