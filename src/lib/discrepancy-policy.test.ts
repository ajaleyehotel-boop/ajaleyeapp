import { describe, expect, it } from "vitest";
import {
  canManagerReview,
  completedQuantityMismatch,
  configuredSettlementGrace,
  issuedQuantityMismatch,
  readyWithoutProduction,
  servedWithoutProduction,
  settlementOverdue,
  visibleEmployeeResponses,
} from "@/lib/discrepancy-policy";

describe("operational discrepancy policy", () => {
  it("does not treat unfinished or legitimate partial production as final", () => {
    expect(completedQuantityMismatch({ status: "PREPARING", ordered: 4, prepared: 3, rejected: 0, waste: 0 })).toBe(false);
    expect(readyWithoutProduction({ status: "PREPARING", ordered: 4, prepared: 0, rejected: 0, waste: 0 })).toBe(false);
    expect(servedWithoutProduction("OPEN", { ordered: 4, prepared: 3, rejected: 0, waste: 0 })).toBe(false);
  });

  it("detects finalized unmatched or evidence-free production", () => {
    expect(completedQuantityMismatch({ status: "READY", ordered: 4, prepared: 5, rejected: 0, waste: 0 })).toBe(true);
    expect(readyWithoutProduction({ status: "COLLECTED", ordered: 2, prepared: 0, rejected: 0, waste: 0 })).toBe(true);
    expect(servedWithoutProduction("COMPLETED", { ordered: 2, prepared: 1, rejected: 0, waste: 0 })).toBe(true);
  });

  it("detects a Kitchen issue mismatch only after explicit issue evidence is collected", () => {
    expect(issuedQuantityMismatch({ status: "READY", ordered: 3, issued: 2, issueRecorded: true })).toBe(false);
    expect(issuedQuantityMismatch({ status: "COLLECTED", ordered: 3, issued: 0, issueRecorded: false })).toBe(false);
    expect(issuedQuantityMismatch({ status: "COLLECTED", ordered: 3, issued: 3, issueRecorded: true })).toBe(false);
    expect(issuedQuantityMismatch({ status: "COLLECTED", ordered: 3, issued: 2, issueRecorded: true })).toBe(true);
  });

  it("requires a configured settlement threshold", () => {
    const base = { orderStatus: "COMPLETED", completedAt: new Date(0), now: new Date(3_600_000), settled: false };
    expect(settlementOverdue({ ...base, graceMinutes: null })).toBe(false);
    expect(settlementOverdue({ ...base, graceMinutes: 30 })).toBe(true);
    expect(configuredSettlementGrace(undefined)).toBeNull();
    expect(configuredSettlementGrace("60")).toBe(60);
  });

  it("prevents self-review and decisions before responses", () => {
    expect(() => canManagerReview("manager", ["manager"], true)).toThrow("SELF_REVIEW_FORBIDDEN");
    expect(() => canManagerReview("other", ["staff"], false)).toThrow("RESPONSES_PENDING");
    expect(canManagerReview("other", ["staff"], true)).toBe(true);
  });

  it("hides peer explanations until the employee submits their own", () => {
    const rows = [
      { userId: "a", status: "PENDING", responses: [] as string[] },
      { userId: "b", status: "SUBMITTED", responses: ["private-b"] },
    ];
    expect(visibleEmployeeResponses(rows, "a")).toEqual([]);
    rows[0].status = "SUBMITTED";
    rows[0].responses = ["own-a"];
    expect(visibleEmployeeResponses(rows, "a").map(row => row.response)).toEqual(["own-a", "private-b"]);
  });
});
