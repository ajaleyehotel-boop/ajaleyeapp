import { describe, expect, it } from "vitest";
import { businessRangeBounds } from "./date-range";
import { reportPeriodFilter } from "./report-period-filter";

describe("report period filters", () => {
  it("uses inclusive Lagos dates for a custom range", () => {
    const selected = reportPeriodFilter({ range: "custom", from: "2026-12-01", to: "2026-12-07" });
    const bounds = businessRangeBounds(selected.range, selected.from, selected.to);
    expect(bounds.start.toISOString()).toBe("2026-11-30T23:00:00.000Z");
    expect(bounds.end.toISOString()).toBe("2026-12-07T23:00:00.000Z");
  });

  it("uses the whole selected calendar year", () => {
    const selected = reportPeriodFilter({ range: "specific-year", year: "2024" });
    const bounds = businessRangeBounds(selected.range, selected.from, selected.to);
    expect(selected.period).toBe("specific-year");
    expect(bounds.start.toISOString()).toBe("2023-12-31T23:00:00.000Z");
    expect(bounds.end.toISOString()).toBe("2024-12-31T23:00:00.000Z");
  });

  it("falls back for invalid or reversed dates", () => {
    expect(reportPeriodFilter({ range: "custom", from: "2026-02-30", to: "2026-03-01" }).range).toBe("today");
    expect(reportPeriodFilter({ range: "custom", from: "2026-12-07", to: "2026-12-01" }).range).toBe("today");
  });
});
