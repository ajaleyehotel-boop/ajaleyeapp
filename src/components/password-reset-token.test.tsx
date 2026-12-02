// @vitest-environment jsdom
import React, { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
vi.mock("@/components/StaffSidebar", () => ({ StaffBrand: () => <span>Hotel</span> }));
import { AccountPasswordForm } from "@/components/AccountPasswordForm";
import { StaffPinResetForm } from "@/components/StaffPinResetForm";
afterEach(cleanup);
describe("private reset-link token capture", () => {
  it("retains an account reset token across Strict Mode effect replay while removing it from the URL", async () => {
    window.history.replaceState(null, "", "/account-password-reset#token=private-account-reset-token");
    render(<StrictMode><AccountPasswordForm portal="owner" emailToken/></StrictMode>);
    await waitFor(() => expect(screen.getByLabelText("New password")).toBeTruthy());
    expect(window.location.hash).toBe("");
    expect(screen.queryByText(/This link is missing/)).toBeNull();
  });
  it("retains a staff PIN reset token across Strict Mode effect replay", async () => {
    window.history.replaceState(null, "", "/staff-pin-reset#token=private-staff-reset-token");
    render(<StrictMode><StaffPinResetForm/></StrictMode>);
    await waitFor(() => expect(screen.getByLabelText("New four-digit PIN")).toBeTruthy());
    expect(window.location.hash).toBe("");
    expect(screen.queryByText(/This reset link is missing/)).toBeNull();
  });
});
