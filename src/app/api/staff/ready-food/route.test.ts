import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ context: vi.fn(), audits: vi.fn(), tickets: vi.fn() }));
vi.mock("@/lib/staff-access", () => ({ getStaffContext: m.context }));
vi.mock("@/lib/prisma", () => ({ prisma: { auditLog: { findMany: m.audits }, productionTicket: { findMany: m.tickets } } }));
import { GET } from "./route";

it("limits ready alerts to the signed-in station and stops for confirmed service", async () => {
  m.context.mockResolvedValue({ user: { id: "pos", propertyId: "hotel", staffId: "RCP-01", permissions: ["pos.login"] }, allowed: ["orders"] });
  m.audits.mockResolvedValueOnce([{ entityId: "created-here" }]).mockResolvedValueOnce([{ entityId: "served" }]);
  m.tickets.mockResolvedValue([{ orderId: "waiting" }, { orderId: "served" }]);
  const response = await GET();
  expect(await response.json()).toEqual({ ready: 1 });
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(m.tickets).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({
      propertyId: "hotel", department: "KITCHEN",
      OR: [{ status: "READY" }, { status: "COLLECTED", order: { is: { serviceType: { not: "ROOM_SERVICE" } } } }],
      order: { is: expect.objectContaining({ OR: [{ id: { in: ["created-here"] } }, { intendedPaymentPoint: "RECEPTION" }] }) },
    }),
  }));
});

it("denies ready alerts without a staff station session", async () => {
  m.context.mockResolvedValue(null);
  expect((await GET()).status).toBe(403);
});
