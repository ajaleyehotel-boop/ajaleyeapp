import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), findUnique: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("react", () => ({ cache: (fn: unknown) => fn }));
vi.mock("../../auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: mocks.findUnique } } }));

import { getKitchenContext } from "@/lib/kitchen-access";

const station = {
  id: "station-1",
  name: "Kitchen Station",
  staffId: "KIT-01",
  propertyId: "hotel-1",
  role: "STAFF",
  active: true,
  permissions: ["kitchen.station"],
  outlets: [{ outlet: { id: "restaurant-1", name: "Restaurant", type: "RESTAURANT", propertyId: "hotel-1" } }],
};

describe("Kitchen Station access boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "station-1" } });
    mocks.findUnique.mockResolvedValue(station);
  });

  it("accepts only the dedicated, non-POS Kitchen Station with a same-property restaurant", async () => {
    await expect(getKitchenContext()).resolves.toEqual({
      station: { id: "station-1", name: "Kitchen Station", staffId: "KIT-01", propertyId: "hotel-1", permissions: ["kitchen.station"] },
      outlet: { id: "restaurant-1", name: "Restaurant" },
    });
    expect(mocks.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({ outlets: expect.objectContaining({ take: 2 }) }),
    }));
  });

  it.each([
    ["inactive", { active: false }],
    ["wrong role", { role: "MANAGER" }],
    ["POS permission", { permissions: ["kitchen.station", "pos.login"] }],
    ["wrong station ID", { staffId: "RCP-01" }],
    ["no restaurant", { outlets: [] }],
    ["multiple restaurant assignments", { outlets: [
      { outlet: { id: "restaurant-1", name: "Restaurant", type: "RESTAURANT", propertyId: "hotel-1" } },
      { outlet: { id: "restaurant-2", name: "Second Restaurant", type: "RESTAURANT", propertyId: "hotel-1" } },
    ] }],
    ["cross-property outlet", { outlets: [{ outlet: { id: "restaurant-2", name: "Other", type: "RESTAURANT", propertyId: "hotel-2" } }] }],
  ])("rejects %s", async (_label, change) => {
    mocks.findUnique.mockResolvedValue({ ...station, ...change });
    await expect(getKitchenContext()).resolves.toBeNull();
  });

  it("does not treat an owner or POS session as a Kitchen session", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "local-owner" } });
    await expect(getKitchenContext()).resolves.toBeNull();
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });
});
