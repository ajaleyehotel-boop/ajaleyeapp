// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OrderCorrectionsReview } from "./OrderCorrectionsReview";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

function displayRequest() {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ rows: [{
      id: "request-1", at: "2026-12-17T20:29:32Z", by: "Reception employee",
      reason: "Customer cancelled the drink", outcome: "Pending",
      correction: {
        reference: "ORD-1", protectedRecord: false,
        before: { item: "Juice", quantity: 2, totalMinor: "100000" },
        after: { item: "Juice", quantity: 1, totalMinor: "50000" },
      },
    }] }),
  }));
  render(<OrderCorrectionsReview portal="manager"/>);
}

it("shows Reviewing and focuses the decision when the manager selects Review", async () => {
  displayRequest();
  fireEvent.click(await screen.findByRole("button", { name: "Review" }));
  expect(screen.getByRole("button", { name: "Reviewing…" }).getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Reviewing ORD-1" }));
  expect((screen.getByRole("combobox", { name: "Decision" }) as HTMLSelectElement).value).toBe("");
});

it("opens the exact correction from a manager review link", async () => {
  window.history.replaceState(null, "", "/manager/orders#correction-request-1");
  displayRequest();
  expect(await screen.findByRole("heading", { name: "Reviewing ORD-1" })).toBeTruthy();
});
