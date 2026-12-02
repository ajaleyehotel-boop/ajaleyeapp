import { describe, expect, it } from "vitest";
import { formatLagosHallDate, formatLagosHallTime, lagosHallCalendar, lagosHallDateParts } from "@/lib/manager-hall-calendar";

describe("manager Hall Lagos calendar", () => {
  it("uses fixed UTC+1 calendar values across a UTC month boundary", () => {
    const instant = "2026-11-30T23:30:00.000Z";
    expect(lagosHallDateParts(instant)).toEqual({ year: 2026, month: 11, day: 1, weekday: 2, hour: 0, minute: 30 });
    expect(formatLagosHallDate(instant)).toBe("Tue, 01 Dec 2026");
    expect(formatLagosHallTime(instant)).toBe("00:30");
    expect(lagosHallCalendar(instant)).toMatchObject({ label: "December 2026", days: 31, leading: 2, day: 1 });
  });

  it("uses leap-year month lengths without host-local date constructors", () => {
    expect(lagosHallCalendar("2028-02-01T00:00:00.000Z")).toMatchObject({ label: "February 2028", days: 29, leading: 2 });
  });
});
