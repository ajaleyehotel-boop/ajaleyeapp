import { beforeEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  room: { updateMany: vi.fn() },
  auditLog: { create: vi.fn() },
}));
const auth = vi.hoisted(() => ({
  requireOwnerFinancialAccess: vi.fn(),
  requireManagerOperationalAccess: vi.fn(),
  authorizationStatus: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: (run: (tx: typeof db) => unknown) => run(db) } }));
vi.mock("@/lib/authorization", () => auth);

import { POST } from "./route";

const currentToken = "qr-22074e5e-7cbc-4f7f-b82d-13f749efbb32";
function replace(portal = "manager") {
  return POST(new Request("https://hotel.test/api/room-service-qr", {
    method: "POST",
    body: JSON.stringify({ portal, roomId: "room-101", currentToken }),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  auth.requireManagerOperationalAccess.mockResolvedValue({ id: "manager", propertyId: "hotel" });
  auth.requireOwnerFinancialAccess.mockResolvedValue({ id: "owner", propertyId: "hotel" });
  db.room.updateMany.mockResolvedValue({ count: 1 });
});

it.each(["owner", "manager"])("lets the %s replace a room token within their property and records the action", async portal => {
  const response = await replace(portal);
  expect(response.status).toBe(200);
  const { token } = await response.json();
  expect(token).toMatch(/^qr-[a-f0-9-]{36}$/);
  expect(token).not.toBe(currentToken);
  expect(db.room.updateMany).toHaveBeenCalledWith({
    where: { id: "room-101", roomServiceQrToken: currentToken, outlet: { propertyId: "hotel", type: "HOTEL" } },
    data: { roomServiceQrToken: token },
  });
  expect(db.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: portal, action: "ROOM_QR_REPLACED" }) });
});

it("does not replace a code from a stale screen or for another property", async () => {
  db.room.updateMany.mockResolvedValue({ count: 0 });
  expect((await replace()).status).toBe(409);
  expect(db.auditLog.create).not.toHaveBeenCalled();
});

it("rejects unauthorised QR replacement", async () => {
  auth.requireManagerOperationalAccess.mockRejectedValue(Error("FORBIDDEN"));
  auth.authorizationStatus.mockReturnValue(403);
  expect((await replace()).status).toBe(403);
  expect(db.room.updateMany).not.toHaveBeenCalled();
});
