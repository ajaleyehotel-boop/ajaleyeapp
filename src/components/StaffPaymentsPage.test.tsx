// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { StaffPaymentsPage } from "./StaffPaymentsPage";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("./StaffRemainingShared", () => ({
  useStaffService: () => ({ send, setMessage: vi.fn(), busy: false, message: "" }),
  Modal: ({ children }: { children: React.ReactNode }) => <div role="dialog">{children}</div>,
}));
vi.mock("./StaffServiceVerification", () => ({
  StaffServiceVerification: ({ onVerified }: { onVerified: (proof: unknown) => void }) =>
    <button onClick={() => onVerified({ staff: { id: "assigned-employee" } })}>Verify and save</button>,
}));

it("submits a verified employee's payment for a station-created order to the server", async () => {
  send.mockResolvedValue({ orderCompleted: true });
  render(<StaffPaymentsPage inline orderId="order" data={{
    laundry: [], laundryCatalogue: [], history: [], debts: [],
    orders: [{
      id: "order", reference: "ORD-1", staffUserId: "station-account", staff: "Reception Station", staffId: "RCP-01",
      location: "Walk-in", balance: 50000, total: 50000, paid: 0, at: "2026-12-17T12:00:00.000Z",
      debtorName: null, items: [], payments: [],
    }],
  }}/>);
  fireEvent.click(screen.getByRole("button", { name: "Record Payment" }));
  fireEvent.click(screen.getByRole("button", { name: "Verify and save" }));
  await waitFor(() => expect(send).toHaveBeenCalledWith(
    expect.objectContaining({ action: "PAY", id: "order", amount: 50000 }), false, false,
    { staff: { id: "assigned-employee" } },
  ));
});
