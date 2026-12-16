// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ManagerHallControls } from "./ManagerHallControls";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

it("shows recorded payments and sends edits, payments, and cancellations through the manager route", async () => {
  const fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ booking: { status: "TENTATIVE" } }),
  });
  vi.stubGlobal("fetch", fetch);
  try {
    render(<ManagerHallControls canManage bookings={[{
      id: "hall-booking", reference: "EV-1", eventName: "Reception", clientName: "Client",
      clientPhone: "*******1234", hall: "Hotel Hall", capacity: null,
      startsAt: "2026-12-12T23:00:00Z", endsAt: "2026-12-13T23:00:00Z",
      status: "TENTATIVE", version: 3, clearance: "Payment recorded",
      bookingMinor: 500_000, paidMinor: 100_000, balanceMinor: 400_000,
      history: [], setupTasks: [], conflict: null,
    }]}/>);

    const record = within(screen.getByRole("article"));
    expect(record.getByText("Amount paid").nextElementSibling?.textContent).toMatch(/1,000/);
    fireEvent.click(record.getByText("Manage"));
    fireEvent.click(record.getByText("Edit booking"));
    fireEvent.change(record.getByLabelText("Event name"), { target: { value: "Wedding reception" } });
    fireEvent.submit(record.getByRole("button", { name: "Save changes" }).closest("form")!);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(fetch.mock.calls[0][0]).toBe("/api/manager/property-services");
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({
      action: "HALL_EDIT", bookingId: "hall-booking", eventName: "Wedding reception", expectedVersion: 3,
    });
    expect(JSON.parse(fetch.mock.calls[0][1].body)).not.toHaveProperty("clientPhone");

    const payment = record.getByText("Update payment details").closest("details")!;
    expect(payment.open).toBe(false);
    fireEvent.click(record.getByText("Update payment details"));
    expect(payment.open).toBe(true);
    expect(record.queryByLabelText("Date paid")).toBeNull();
    expect(record.queryByLabelText("Time paid")).toBeNull();
    expect(record.getByText("Edit booking").closest("details")?.open).toBe(true);
    fireEvent.change(record.getByLabelText("Amount received (₦)"), { target: { value: "2000" } });
    fireEvent.click(record.getByRole("checkbox", { name: /verified receipt/i }));
    fireEvent.submit(record.getByRole("button", { name: "Validate Payment" }).closest("form")!);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(fetch.mock.calls[1][0]).toBe("/api/manager/property-services");
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({
      action: "HALL_VALIDATE_PAYMENT", bookingId: "hall-booking", paymentMinor: 200_000,
      paymentMethod: "CASH", paymentVerified: true,
    });

    const validate = record.getByRole("button", { name: "Validate Payment" });
    const confirm = record.getByRole("button", { name: "Confirm Booking" }) as HTMLButtonElement;
    expect(confirm.parentElement).toBe(validate.parentElement);
    expect(confirm.formNoValidate).toBe(true);
    fireEvent(confirm.form!, new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: confirm }));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toMatchObject({
      action: "HALL_CONFIRM", bookingId: "hall-booking", expectedVersion: 3,
    });

    const cancel = record.getByText("Cancel booking");
    expect(cancel.closest("details")?.parentElement?.tagName).toBe("ARTICLE");
    fireEvent.click(cancel);
    fireEvent.change(record.getByLabelText("Cancellation reason"), { target: { value: "Client changed plans" } });
    fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ booking: { status: "CANCELLED" } }) });
    fireEvent.submit(record.getByRole("button", { name: "Confirm cancellation" }).closest("form")!);
    await waitFor(() => expect(record.getByText("Booking cancelled.")).toBeTruthy());
    expect(fetch.mock.calls[3][0]).toBe("/api/manager/property-services");
    expect(JSON.parse(fetch.mock.calls[3][1].body)).toMatchObject({
      action: "HALL_CANCEL", bookingId: "hall-booking", expectedVersion: 3, reason: "Client changed plans",
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
