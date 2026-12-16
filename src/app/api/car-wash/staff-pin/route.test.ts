import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  access: vi.fn(), find: vi.fn(), hash: vi.fn(), transaction: vi.fn(),
  update: vi.fn(), revoke: vi.fn(), audit: vi.fn(), create: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/car-wash-access", () => ({ carWashAccess: mocks.access }));
vi.mock("@/lib/authorization", () => ({ authorizationStatus: () => undefined }));
vi.mock("@/lib/staff-pin", () => ({ fourDigitPin: /^\d{4}$/, hashStaffTransactionPin: mocks.hash }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findFirst: mocks.find }, $transaction: mocks.transaction } }));

import { DELETE, POST, PUT } from "./route";

function staffRequest(method: string, body: object) {
  return new Request("https://hotel.test/api/car-wash/staff-pin?portal=manager", {
    method, headers: { "Content-Type": "application/json", Origin: "https://hotel.test" },
    body: JSON.stringify(body),
  });
}

function reset(portal: string, confirmPin = "0123") {
  return POST(new Request(`https://hotel.test/api/car-wash/staff-pin?portal=${portal}`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: "https://hotel.test" },
    body: JSON.stringify({ staffId: " aka ", pin: "0123", confirmPin }),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue({ propertyId: "hotel", managerId: "operator" });
  mocks.find.mockResolvedValue({ id: "employee", name: "Employee", transactionPinVersion: 2 });
  mocks.hash.mockResolvedValue("pin-hash");
  mocks.update.mockResolvedValue({ count: 1 });
  mocks.transaction.mockImplementation(async run => run({
    $executeRaw: vi.fn(),
    user: { updateMany: mocks.update, findMany: vi.fn().mockResolvedValue([]), create: mocks.create },
    staffPinResetToken: { updateMany: mocks.revoke }, accountPasswordResetToken: { updateMany: mocks.revoke },
    auditLog: { create: mocks.audit },
  }));
});

it("registers staff using a generated Staff ID and an internal email placeholder", async () => {
  mocks.create.mockResolvedValue({ id: "employee", name: "Akin Ajayi", staffId: "AKIAJ" });
  expect((await PUT(staffRequest("PUT", { name: "Akin Ajayi" }))).status).toBe(201);
  expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
    staffId: "AKIAJ", role: "STAFF", propertyId: "hotel", email: expect.stringMatching(/@staff\.ajaleye\.invalid$/),
  }) }));
});

it("removes staff access and revokes credentials within the current property", async () => {
  expect((await DELETE(staffRequest("DELETE", { userId: "employee" }))).status).toBe(200);
  expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ id: "employee", propertyId: "hotel", role: "STAFF", active: true }),
    data: expect.objectContaining({ active: false, transactionPinHash: null, passwordVersion: { increment: 1 } }),
  }));
  expect(mocks.revoke).toHaveBeenCalledTimes(2);
});

it.each(["owner", "manager"])("lets %s reset a scoped employee PIN without email", async portal => {
  const response = await reset(portal);
  expect(response.status).toBe(200);
  expect(mocks.access).toHaveBeenCalledWith(portal);
  expect(mocks.find).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ staffId: "AKA", propertyId: "hotel", role: "STAFF", active: true }),
  }));
  expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ id: "employee", transactionPinVersion: 2 }),
    data: expect.objectContaining({ transactionPinHash: "pin-hash", transactionPinVersion: { increment: 1 }, pinLockedUntil: null }),
  }));
  expect(mocks.revoke).toHaveBeenCalledOnce();
  expect(mocks.audit).toHaveBeenCalledOnce();
  expect(await response.text()).not.toContain("0123");
});

it("rejects staff portal requests, mismatched PINs, and missing eligible employees", async () => {
  expect((await reset("staff")).status).toBe(400);
  expect((await reset("manager", "0124")).status).toBe(400);
  mocks.find.mockResolvedValue(null);
  expect((await reset("manager")).status).toBe(404);
  expect(mocks.transaction).not.toHaveBeenCalled();
});
