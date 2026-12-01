import { describe, expect, it } from "vitest";
import { getGreetingForHour, getShiftForHour } from "./time";

describe("getShiftForHour", () => {
  it("uses the configured shift boundaries", () => {
    expect(getShiftForHour(5)).toBe("Night Shift");
    expect(getShiftForHour(6)).toBe("Day Shift");
    expect(getShiftForHour(13)).toBe("Day Shift");
    expect(getShiftForHour(14)).toBe("Evening Shift");
    expect(getShiftForHour(21)).toBe("Evening Shift");
    expect(getShiftForHour(22)).toBe("Night Shift");
  });

  it("selects a greeting for the property hour", () => {
    expect(getGreetingForHour(4)).toBe("Good Night");
    expect(getGreetingForHour(5)).toBe("Good Morning");
    expect(getGreetingForHour(12)).toBe("Good Afternoon");
    expect(getGreetingForHour(17)).toBe("Good Evening");
    expect(getGreetingForHour(23)).toBe("Good Evening");
  });
});
