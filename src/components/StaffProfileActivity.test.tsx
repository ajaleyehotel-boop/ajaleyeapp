// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { profileActivityRow } from "@/lib/staff-profile-activity";
import { StaffProfileActivity } from "./StaffProfileActivity";

it("shows five recent rows, supports swipe paging and filters confirmed service and payments", () => {
  const rows = Array.from({ length: 6 }, (_, index) => profileActivityRow({
    id: String(index), entityId: "order", entityType: "Order",
    createdAt: new Date("2026-12-16T23:37:00Z"), status: "Success",
    action: index === 5 ? "PAYMENT_PAY" : "SERVE", description: index === 5 ? "Cash receipt" : "SERVE",
    after: index === 5 ? { receipt: { reference: "RCP-318A737E" } } : null,
  }, "ORD-2026-52A23A"));

  render(<StaffProfileActivity rows={rows}/>);
  const table = screen.getByRole("table");
  expect(within(table).getAllByRole("row")).toHaveLength(6);
  expect(within(table).getAllByText("17/12/2026")).toHaveLength(5);
  const pager = screen.getByRole("navigation", { name: "Activity pages" });
  fireEvent.touchStart(pager, { touches: [{ clientX: 190, clientY: 10 }] });
  fireEvent.touchEnd(pager, { changedTouches: [{ clientX: 60, clientY: 11 }] });
  expect(within(table).getByText("RCP-318A737E")).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox", { name: "Activity type" }), { target: { value: "Service confirmations" } });
  expect(within(table).getAllByText("Confirmed order served")).toHaveLength(5);
  expect(within(table).queryByText("RCP-318A737E")).toBeNull();
});
