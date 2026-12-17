import { describe, expect, it } from "vitest";
import { dutyMatchesOutlet, dutyTemplate, staffIdBaseFromName, staffIdCandidatesFromName, terminalForDuty } from "./staff-administration-policy";

describe("staff administration duty controls", () => {
  it("uses fixed terminals for payment duties", () => {
    expect(terminalForDuty("RECEPTION_POS", "ST-1")).toBe("RCP-01");
    expect(terminalForDuty("INDOOR_BAR_POS", "ST-2")).toBe("IBR-01");
    expect(terminalForDuty("LOUNGE_POS", "ST-3")).toBe("LNG-01");
  });

  it("does not assign a payment duty to the wrong outlet type", () => {
    expect(dutyMatchesOutlet("RECEPTION_POS", "HOTEL")).toBe(true);
    expect(dutyMatchesOutlet("RECEPTION_POS", "BAR")).toBe(false);
    expect(dutyMatchesOutlet("INDOOR_BAR_POS", "LOUNGE")).toBe(true);
    expect(dutyMatchesOutlet("INDOOR_BAR_POS", "HOTEL")).toBe(false);
  });

  it("provides operational permissions without owner or manager authority", () => {
    const permissions = dutyTemplate("ORDER_TAKING")?.permissions ?? [];
    expect(permissions).toContain("order.create");
    expect(permissions).not.toContain("shift.open");
    expect(permissions).not.toContain("*");
    expect(permissions.some(permission => permission.includes("owner") || permission.includes("manager"))).toBe(false);
  });

  it("generates a name-based Staff ID with no more than five characters", () => {
    expect(staffIdBaseFromName("Tunde Adebayo")).toBe("TUNAD");
    expect(staffIdBaseFromName("Blessing")).toBe("BLESS");
    expect(staffIdBaseFromName("Éni Ọlá")).toBe("ENIOL");
    expect(staffIdCandidatesFromName("Tunde Adebayo").slice(0, 3)).toEqual(["TUNAD", "TUADE", "TADEB"]);
    expect(staffIdCandidatesFromName("Tunde Adebayo").every(id => id.length <= 5)).toBe(true);
    expect(staffIdCandidatesFromName("Tunde Adebayo").every(id => /^[A-Z]+$/.test(id))).toBe(true);
    expect(staffIdBaseFromName("Łukasz Ødegaard")).toBe("LUKOD");
  });
});
