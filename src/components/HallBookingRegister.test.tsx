// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { HallBookingRecord } from "@/lib/hall";
import { HallBookingRegister } from "./HallBookingRegister";

vi.mock("./HallBookingActions", () => ({ HallBookingActions: () => null }));

it("paginates search results and totals dated receipts independently of event dates", () => {
  const bookings: HallBookingRecord[] = Array.from({ length: 7 }, (_, index) => ({
    id: String(index), reference: `EV-${index + 1}`, eventName: `Event ${index + 1}`,
    clientName: index === 6 ? "Jumoke" : "Client", hallId: "hall", hall: "Hotel Hall",
    startsAt: "2026-12-13T15:00:00Z", endsAt: "2026-12-13T17:00:00Z", bookingMinor: 100_000,
    receivedMinor: index === 6 ? 50_000 : 0, balanceMinor: index === 6 ? 50_000 : 100_000,
    version: 0, status: "CONFIRMED", payments: index === 6 ? [{
      reference: "RCP-1", amountMinor: 50_000, receivedAt: "2026-12-06T16:35:00Z", paymentTimeRecorded: true,
    }] : [],
  }));

  render(<HallBookingRegister bookings={bookings} halls={[]} now={Date.parse("2026-12-06T18:00:00Z")}/>);
  const upcoming = screen.getByRole("table", { name: "Upcoming bookings" });
  const pager = screen.getByRole("navigation", { name: "Upcoming bookings pages" });
  expect(within(upcoming).getAllByRole("row")).toHaveLength(6);
  fireEvent.touchStart(pager, { touches: [{ clientX: 250, clientY: 40 }] });
  fireEvent.touchEnd(pager, { changedTouches: [{ clientX: 80, clientY: 42 }] });
  expect(within(upcoming).getAllByRole("row")).toHaveLength(3);
  fireEvent.click(within(pager).getByRole("button", { name: "Previous" }));
  expect(within(upcoming).getByText("Event 1")).toBeTruthy();

  fireEvent.change(screen.getByRole("searchbox", { name: "Search bookings" }), { target: { value: "jumoke" } });
  expect(within(upcoming).getAllByRole("row")).toHaveLength(2);
  expect(within(upcoming).getByText("Event 7")).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox", { name: "Period" }), { target: { value: "today" } });
  expect(screen.queryByRole("table", { name: "Booking history" })).toBeNull();
  expect(screen.getAllByText(/₦500/).some(node => node.tagName === "DD")).toBe(true);
});
