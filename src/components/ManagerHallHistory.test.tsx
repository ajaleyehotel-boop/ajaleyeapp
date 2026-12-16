// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ManagerHallHistory } from "./ManagerHallHistory";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

it("filters event dates in Lagos, including dates inside a multi-day booking", () => {
  const bookings = [
    ["Last month event", "2026-11-13", "2026-11-14"],
    ["Last week event", "2026-12-05", "2026-12-06"],
    ["Yesterday event", "2026-12-07", "2026-12-08"],
    ["Today event", "2026-12-08", "2026-12-09"],
    ["Weekend event", "2026-12-12", "2026-12-15"],
  ].map(([eventName, start, end], index) => ({
    id: String(index), reference: `EV-${index}`, eventName,
    clientName: "Client", clientPhone: null, hall: "Hotel Hall", days: 1,
    startsAt: new Date(`${start}T00:00:00+01:00`).toISOString(),
    endsAt: new Date(`${end}T00:00:00+01:00`).toISOString(),
    status: "CONFIRMED", version: 0, dailyRateMinor: null, paidMinor: null, refunds: [],
  }));
  render(<ManagerHallHistory rows={bookings} connected showRate={false} now={Date.parse("2026-12-08T10:00Z")}/>);
  const filter = screen.getByLabelText("Event date");
  const visibleEvents = () => screen.getAllByRole("row").slice(1).map(row => row.children[1]?.textContent);
  for (const [period, expected] of [
    ["yesterday", ["Yesterday event"]],
    ["today", ["Today event"]],
    ["week", ["Yesterday event", "Today event", "Weekend event"]],
    ["lastWeek", ["Last week event"]],
    ["lastMonth", ["Last month event"]],
  ]) {
    fireEvent.change(filter, { target: { value: period } });
    expect(visibleEvents()).toEqual(expected);
  }
  fireEvent.change(filter, { target: { value: "custom" } });
  fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-12-08" } });
  expect(visibleEvents()).toEqual(["Today event"]);
  fireEvent.change(screen.getByLabelText("To date (optional)"), { target: { value: "2026-12-12" } });
  expect(visibleEvents()).toEqual(["Today event", "Weekend event"]);
  fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "weekend" } });
  expect(visibleEvents()).toEqual(["Weekend event"]);
});

it("shows dated refunds and only offers refunds for a cancelled booking with a refundable balance", async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ booking: { status: "CANCELLED" } }) });
  vi.stubGlobal("fetch", fetch);
  try {
    const row = {
      id: "partial", version: 4, reference: "EV-1", eventName: "Reception",
      clientName: "Client", clientPhone: null, hall: "Hotel Hall", days: 1,
      startsAt: "2026-12-12T23:00:00Z", endsAt: "2026-12-13T23:00:00Z",
      dailyRateMinor: 120_000, paidMinor: 100_000, status: "CANCELLED",
      refunds: [{ id: "refund", amountMinor: 25_000, date: "2026-12-05" }],
    };
    render(<ManagerHallHistory connected showRate now={Date.parse("2026-12-08T10:00Z")} rows={[
      row,
      { ...row, id: "unpaid", reference: "EV-2", paidMinor: 0, refunds: [] },
      { ...row, id: "full", reference: "EV-3", paidMinor: 25_000 },
      { ...row, id: "active", reference: "EV-4", status: "CONFIRMED", refunds: [] },
    ]}/>);
    const partial = within(screen.getByText("EV-1").closest("tr")!);
    expect(partial.getByText(/250\.00.*05\/12\/2026/)).toBeTruthy();
    expect(screen.getAllByText("Record refund")).toHaveLength(1);
    fireEvent.click(partial.getByText("Record refund"));
    const amount = partial.getByLabelText("Refund amount (₦)");
    expect(amount.getAttribute("max")).toBe("750");
    fireEvent.change(amount, { target: { value: "500" } });
    fireEvent.change(partial.getByLabelText("Date refunded"), { target: { value: "2026-12-05" } });
    fireEvent.change(partial.getByLabelText("Refund reason"), { target: { value: "Client cancellation" } });
    fireEvent.submit(partial.getByRole("button", { name: "Save refund" }).closest("form")!);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(fetch.mock.calls[0][0]).toBe("/api/manager/property-services");
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({
      action: "HALL_REFUND", bookingId: "partial", expectedVersion: 4, refundMinor: 50_000,
      refundDate: "2026-12-05", reason: "Client cancellation",
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
