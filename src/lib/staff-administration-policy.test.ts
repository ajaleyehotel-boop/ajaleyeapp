import { describe, expect, it } from "vitest";
import { dutyMatchesOutlet, dutyTemplate, terminalForDuty } from "./staff-administration-policy";

describe("staff administration duty controls", () => {
  it("uses fixed terminals for payment duties", () => {
    expect(terminalForDuty("RECEPTION_POS", "ST-1")).toBe("RCP-01");
    expect(terminalForDuty("INDOOR_BAR_POS", "ST-2")).toBe("IBR-01");
    expect(terminalForDuty("LOUNGE_POS", "ST-3")).toBe("LNG-01");
  });

  it("does not assign a payment duty to the wrong outlet type", () => {
    expect(dutyMatchesOutlet("RECEPTION_POS", "HOTEL")).toBe(true);
    expect(dutyMatchesOutlet("RECEPTION_POS", "BAR")).toBe(false);
    expect(dutyMatchesOutlet("INDOOR_BAR_POS", "LOUNGE")).toBe(false);
  });

  it("provides operational permissions without owner or manager authority", () => {
    const permissions = dutyTemplate("ORDER_TAKING")?.permissions ?? [];
    expect(permissions).toContain("order.create");
    expect(permissions).not.toContain("shift.open");
    expect(permissions).not.toContain("*");
    expect(permissions.some(permission => permission.includes("owner") || permission.includes("manager"))).toBe(false);
  });
});
