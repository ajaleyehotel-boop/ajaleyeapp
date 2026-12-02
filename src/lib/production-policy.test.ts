import { describe, expect, it } from "vitest";
import { assertProductionTransition, destinationForProduct, itemReady, productionTotals } from "./production-policy";

describe("authoritative production policy", () => {
  it("routes all configured food to Kitchen regardless of requested service destination", () => {
    expect(destinationForProduct({ productionClass: "FOOD", serviceLocation: "LOUNGE", requestedDestination: "LOUNGE" })).toBe("KITCHEN");
  });

  it("routes configured drinks to Indoor Bar and Lounge", () => {
    expect(destinationForProduct({ productionClass: "DRINK", serviceLocation: "INDOOR_BAR", requestedDestination: "LOUNGE" })).toBe("INDOOR_BAR");
    expect(destinationForProduct({ productionClass: "DRINK", serviceLocation: "LOUNGE", requestedDestination: "INDOOR_BAR" })).toBe("LOUNGE");
  });

  it("refuses ambiguous unconfigured products", () => {
    expect(() => destinationForProduct({ productionClass: null, serviceLocation: "WALK_IN", requestedDestination: "KITCHEN" })).toThrow("PRODUCTION_CLASS_REQUIRED");
  });

  it("enforces New to Accepted to Preparing to Ready to Collected", () => {
    expect(() => assertProductionTransition("NEW", "ACCEPTED")).not.toThrow();
    expect(() => assertProductionTransition("ACCEPTED", "PREPARING")).not.toThrow();
    expect(() => assertProductionTransition("PREPARING", "READY")).not.toThrow();
    expect(() => assertProductionTransition("READY", "COLLECTED")).not.toThrow();
    expect(() => assertProductionTransition("NEW", "READY")).toThrow("INVALID_PRODUCTION_TRANSITION");
  });

  it("aggregates production and Kitchen issue evidence independently", () => {
    const events = [
      { type: "RECEIVED", quantity: 3 },
      { type: "PREPARED", quantity: 2 },
      { type: "PREPARED", quantity: 1 },
      { type: "EXTRA", quantity: 2 },
      { type: "REMAKE", quantity: 1 },
      { type: "WASTE", quantity: 1 },
      { type: "ISSUED", quantity: 0 },
      { type: "ISSUED", quantity: 2 },
    ];
    expect(productionTotals(events)).toEqual({
      received: 3,
      prepared: 3,
      rejected: 0,
      extra: 2,
      remake: 1,
      waste: 1,
      issued: 2,
      issueRecorded: true,
    });
    expect(itemReady(3, events)).toBe(false);
  });

  it("distinguishes no issue evidence from an explicit zero issue", () => {
    expect(productionTotals([])).toMatchObject({ issued: 0, issueRecorded: false });
    expect(productionTotals([{ type: "ISSUED", quantity: 0 }])).toMatchObject({ issued: 0, issueRecorded: true });
  });

  it("supports partial production and rejection", () => {
    expect(itemReady(4, [{ type: "PREPARED", quantity: 2 }])).toBe(false);
    expect(itemReady(2, [{ type: "PREPARED", quantity: 3 }, { type: "REJECTED", quantity: 1 }])).toBe(true);
  });
});
