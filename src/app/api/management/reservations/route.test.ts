import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const { authorize, transaction, tx } = vi.hoisted(() => ({
  authorize: vi.fn(),
  transaction: vi.fn(),
  tx: {
    room: { findMany: vi.fn() },
    reservation: { findFirst: vi.fn(), create: vi.fn() },
    guest: { create: vi.fn() },
    order:{findUnique:vi.fn(),create:vi.fn()},
    auditLog: { create: vi.fn() },
    operationalEvent: { createMany: vi.fn() },
  },
}));
vi.mock("@/lib/authorization", () => ({
  requireManagerOperationalAccess: authorize,
  authorizationStatus: (error: { status?: number }) => error.status,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: transaction } }));

function reserve(withPayment=true) {
  return POST(new Request("http://localhost/api/management/reservations", {
    method: "POST", body: JSON.stringify({
      name: "Test Guest", phone: "08001234567", roomIds: ["room-101", "room-102"], checkIn: "2090-02-11", checkOut: "2090-02-13",
      ...(withPayment?{deposits:{method:"CASH",confirmed:"on",rooms:["room-101","room-102"].map(roomId=>({
        roomId,lodgers:1,amountNaira:"5000.50",expectedTotalMinor:4000000,
      }))}}:{}),
    }),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  authorize.mockResolvedValue({ id: "manager", name: "Manager", propertyId: "hotel" });
  tx.room.findMany.mockResolvedValue(["101","102"].map(number=>({id:`room-${number}`,number,outletId:"hotel-outlet",roomType:{baseRateMinor:2000000n}})));
  tx.guest.create.mockResolvedValue({ id: "guest" });
  tx.reservation.findFirst.mockResolvedValue(null);
  tx.reservation.create.mockResolvedValue({ id: "reservation", version: 0 });
  tx.order.findUnique.mockResolvedValue(null);
  tx.order.create.mockResolvedValue({id:"bill",reference:"LOD-BILL"});
  transaction.mockImplementation(callback => callback(tx));
});

it("records confirmed reservations for multiple rooms in one serializable transaction", async () => {
  expect((await reserve()).status).toBe(201);
  expect(transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  expect(tx.reservation.create).toHaveBeenCalledTimes(2);
  expect(tx.order.create).toHaveBeenCalledTimes(2);
  expect(tx.order.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({
    totalMinor:4000000n,status:"OPEN",payments:{create:expect.objectContaining({amountMinor:500050n})},
  })}));
  expect(tx.reservation.create).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ roomId: "room-101", status: "CONFIRMED", guestId: "guest" }),
  }));
});

it("rejects overlapping bookings without creating a guest or any reservation", async () => {
  tx.reservation.findFirst.mockResolvedValue({ room: { number: "102" } });
  const response = await reserve();
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "Room 102 is already reserved for those dates." });
  expect(tx.guest.create).not.toHaveBeenCalled();
  expect(tx.reservation.create).not.toHaveBeenCalled();
});

it("rejects callers outside the management portal", async () => {
  authorize.mockRejectedValue({ status: 403 });
  expect((await reserve()).status).toBe(403);
  expect(transaction).not.toHaveBeenCalled();
});

it("rejects occupied rooms before creating a guest or reservation", async () => {
  tx.room.findMany.mockResolvedValue([
    { id: "room-101", number: "101", status: "AVAILABLE" },
    { id: "room-102", number: "102", status: "OCCUPIED" },
  ]);
  const response = await reserve();
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "Room 102 is occupied and cannot be reserved." });
  expect(tx.guest.create).not.toHaveBeenCalled();
});

it("rejects an unpaid reservation before writing any records",async()=>{
  expect((await reserve(false)).status).toBe(400);
  expect(transaction).not.toHaveBeenCalled();
});
