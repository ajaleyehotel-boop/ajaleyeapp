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
      propertyId: "hotel", department: "KITCHEN", status: "READY",
      order: { is: expect.objectContaining({ OR: [{ id: { in: ["created-here"] } }, { intendedPaymentPoint: "RECEPTION" }] }) },
    }),
  }));
});

it("clears the ready alert after the last kitchen ticket is collected", async () => {
  m.audits.mockResolvedValue([]);
  const ticket = { orderId: "walk-in", status: "READY" };
  m.tickets.mockImplementation(async ({ where }) => where.status === ticket.status ? [ticket] : []);
  expect(await (await GET()).json()).toEqual({ ready: 1 });
  ticket.status = "COLLECTED";
  expect(await (await GET()).json()).toEqual({ ready: 0 });
});

it("denies ready alerts without a staff station session", async () => {
  m.context.mockResolvedValue(null);
  expect((await GET()).status).toBe(403);
});
