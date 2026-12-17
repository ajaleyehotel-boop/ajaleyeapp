import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { lodgerRegisterCsv, lodgerRegisterWhere, printableLodgerRegister } from "./lodger-register";

it("filters by actual check-in in Lagos, with scheduled check-in as a fallback", () => {
  expect(lodgerRegisterWhere("hotel", { date: "2026-12-17" })).toMatchObject({
    guest: { propertyId: "hotel" },
    room: { outlet: { propertyId: "hotel" } },
    status: { in: ["CHECKED_IN", "CHECKED_OUT"] },
    AND: [{ OR: [
      { actualCheckInAt: { gte: new Date("2026-12-16T23:00:00Z"), lt: new Date("2026-12-17T23:00:00Z") } },
      { actualCheckInAt: null, checkInAt: expect.any(Object) },
    ] }],
  });
});

it("keeps one CSV row per stay and escapes spreadsheet formulas and print markup", () => {
  const sheets = [
    { columns: ["Reservation", "Name", "Phone"], rows: [["RES-1", "=1+2", "08001234567"]] },
    { columns: ["Reservation", "Room"], rows: [["RES-1", "<Suite>"]] },
  ];
  const csv = lodgerRegisterCsv(sheets);
  expect(csv.split("\r\n")[0]).toBe('\uFEFF"Reservation","Name","Phone","Room"');
  expect(csv.split("\r\n")[1]).toBe('"RES-1","\'=1+2","\'08001234567","<Suite>"');
  expect(printableLodgerRegister(sheets)).toContain("&lt;Suite&gt;");
});
