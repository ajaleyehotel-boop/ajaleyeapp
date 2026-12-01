import { describe, expect, it } from "vitest";
import { businessRangeBounds } from "./date-range";

const now = new Date("2026-10-19T18:30:00Z");

describe("businessRangeBounds", () => {
  it("wires yesterday to the complete previous Lagos business day", () => {
    const range = businessRangeBounds("yesterday", undefined, undefined, now);
    expect(range.start.toISOString()).toBe("2026-10-17T23:00:00.000Z");
    expect(range.end.toISOString()).toBe("2026-10-18T23:00:00.000Z");
  });

  it("wires this week from Monday through the next Lagos midnight", () => {
    const range = businessRangeBounds("week", undefined, undefined, now);
    expect(range.start.toISOString()).toBe("2026-10-18T23:00:00.000Z");
    expect(range.end.toISOString()).toBe("2026-10-19T23:00:00.000Z");
  });

  it("wires this month from the first day through the next Lagos midnight", () => {
    const range = businessRangeBounds("month", undefined, undefined, now);
    expect(range.start.toISOString()).toBe("2026-09-30T23:00:00.000Z");
    expect(range.end.toISOString()).toBe("2026-10-19T23:00:00.000Z");
  });
});
