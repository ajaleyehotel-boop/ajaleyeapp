import { describe, expect, it } from "vitest";
import { hotelMetricSummary, roomNightsWithin } from "./hotel-metrics";

describe("hotel performance rules", () => {
  const start = new Date("2026-10-01T00:00:00Z"); const end = new Date("2026-10-08T00:00:00Z");
  it("counts only eligible occupied nights inside the selected period", () => {
    expect(roomNightsWithin({ checkInAt: new Date("2026-09-30T00:00:00Z"), checkOutAt: new Date("2026-10-03T00:00:00Z"), status: "CHECKED_OUT" }, start, end)).toBe(2);
    expect(roomNightsWithin({ checkInAt: start, checkOutAt: end, status: "CANCELLED" }, start, end)).toBe(0);
  });
  it("calculates occupancy, ADR and RevPAR without floating point money", () => {
    expect(hotelMetricSummary({ roomRevenueMinor: 1_650_000_00, soldRoomNights: 39, totalRooms: 50, outOfServiceRooms: 0, days: 1 })).toEqual({ availableRoomNights: 50, occupancyPercent: 78, adrMinor: 4_230_769, revParMinor: 3_300_000 });
  });
});
