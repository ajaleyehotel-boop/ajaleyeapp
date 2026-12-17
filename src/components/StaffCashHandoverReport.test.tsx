// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { StaffCashHandoverReport } from "./StaffCashHandoverReport";

it("offers one date or a range with an independent staff selection", () => {
  render(<StaffCashHandoverReport report={{
    filter: { period: "today" }, invalid: false, selectedStaff: "",
    staffOptions: [{ id: "staff-1", name: "Test Employee", staffId: "EMP" }],
    start: "2026-12-16T23:00:00.000Z", end: "2026-12-17T22:59:59.999Z", daily: [], receipts: [], total: 0,
  }}/>);
  const staff = screen.getByRole<HTMLSelectElement>("combobox", { name: "Staff member" });
  const period = screen.getByRole("combobox", { name: "Period" });
  fireEvent.change(staff, { target: { value: "staff-1" } });
  expect(screen.getByRole("option", { name: "Custom date" })).toBeTruthy();
  fireEvent.change(period, { target: { value: "day" } });
  expect(screen.getByLabelText("Date")).toBeTruthy();
  expect(screen.queryByLabelText("To")).toBeNull();
  fireEvent.change(period, { target: { value: "custom" } });
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-16" } });
  expect(screen.getByLabelText<HTMLInputElement>("To").min).toBe("2026-12-16");
  expect(staff.value).toBe("staff-1");
});
