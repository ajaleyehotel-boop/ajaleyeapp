// @vitest-environment jsdom
import {fireEvent, render, screen, within} from "@testing-library/react";
import {expect, it, vi} from "vitest";
import type {RedesignOrder} from "@/lib/staff-redesign";
import {StaffOrdersWorkspace} from "./StaffOrdersWorkspace";

vi.mock("@/components/StaffRedesignUI", () => ({
  Badge: () => null,
  Empty: () => null,
  Metric: () => null,
  OrderDetail: () => null,
  Panel: ({children}: {children: React.ReactNode}) => <section>{children}</section>,
  money: String,
  time: String,
  useLiveStaff: () => {},
}));
vi.mock("@/components/GuestOrderQueue", () => ({GuestOrderQueue: () => null}));
vi.mock("@/components/StaffPaymentsPage", () => ({StaffPaymentsPage: () => null}));
vi.mock("@/components/OrderServiceConfirmation", () => ({OrderServiceConfirmation: () => null}));

it("pages through staff orders by button and swipe and resets pagination when filtered", () => {
  const orders: RedesignOrder[] = Array.from({length: 11}, (_, index) => ({
    id: String(index), reference: `ORD-${index + 1}`, status: "OPEN", stage: "NEW",
    outlet: "Main Bar", outletType: "BAR", location: "Indoor Bar", staff: "Operator",
    staffId: "OPER", paymentPoint: null, device: null, notes: null,
    served: false, cancelRequested: false, awaitingForward: false,
    createdAt: "2026-12-05T11:00:00Z", paymentStatus: "Unpaid", totalMinor: 0, paidMinor: 0,
    items: [], history: [], payments: [],
  }));
  const {container} = render(<StaffOrdersWorkspace orders={orders}/>);
  const pager = screen.getByRole("navigation", {name: "Order pages"});
  const mobileList = container.querySelector(".orders-mobile")!;
  const references = () => within(screen.getByRole("table")).getAllByRole("button", {name: /^ORD-/}).map(button => button.textContent);
  const swipe = (start: number, end: number) => {
    fireEvent.touchStart(mobileList, {touches: [{clientX: start, clientY: 50}]});
    fireEvent.touchEnd(mobileList, {changedTouches: [{clientX: end, clientY: 55}]});
  };

  expect(references()).toEqual(["ORD-1", "ORD-2", "ORD-3", "ORD-4", "ORD-5"]);
  fireEvent.click(within(pager).getByRole("button", {name: "Next"}));
  expect(references()).toEqual(["ORD-6", "ORD-7", "ORD-8", "ORD-9", "ORD-10"]);
  swipe(250, 80);
  expect(references()).toEqual(["ORD-11"]);
  expect(within(pager).getByRole<HTMLButtonElement>("button", {name: "Next"}).disabled).toBe(true);
  swipe(80, 250);
  expect(references()[0]).toBe("ORD-6");

  fireEvent.change(screen.getByRole("textbox", {name: "Search orders"}), {target: {value: "ORD-1"}});
  expect(references()).toEqual(["ORD-1", "ORD-10", "ORD-11"]);
  fireEvent.change(screen.getByRole("textbox", {name: "Search orders"}), {target: {value: ""}});
  expect(references()[0]).toBe("ORD-1");
});
